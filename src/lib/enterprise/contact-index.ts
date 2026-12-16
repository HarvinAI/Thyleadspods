import { connectDB } from "@/lib/mongodb";
import mongoose from "mongoose";
import LeadsSheet from "@/lib/models/leads-sheet";
import ContactDirectory from "@/lib/models/contact-directory";
import { contactKeyOf, expirePendingPhones, linkedinKey, nameKey, pollPendingPhones, splitName } from "@/lib/enterprise/reveal";
import { normDomain } from "@/lib/enterprise/build-fields";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|live|icloud|aol|proton|rediffmail)\./i;
const STATE_KEY = "contact-index";
const INDEX_EVERY_MS = 6 * 60 * 60_000;

function pick(extras: Record<string, unknown>, patterns: RegExp[], exclude?: RegExp): string {
  const keys = Object.keys(extras || {});
  for (const p of patterns) {
    for (const k of keys) {
      if (exclude && exclude.test(k)) continue;
      if (!p.test(k)) continue;
      const v = String(extras[k] ?? "").trim();
      if (v) return v;
    }
  }
  return "";
}

function contactFromRow(ex: Record<string, unknown>) {
  let email = pick(ex, [/^email$/i, /email/i]).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    email = "";
    for (const v of Object.values(ex)) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) { email = s.toLowerCase(); break; } }
  }
  const first = pick(ex, [/^first.?name$/i]);
  const last = pick(ex, [/^last.?name$/i]);
  const name = pick(ex, [/^full.?name$/i, /^name$/i, /lead.?name/i, /contact.?name/i]) || `${first} ${last}`.trim();
  const linkedin = pick(ex, [/contact.?linkedin/i, /^linkedin/i, /linkedin/i], /company/i);
  const title = pick(ex, [/^job.?title$/i, /^title$/i, /designation/i, /position/i, /title/i]);
  const company = pick(ex, [/^company.?name$/i, /^company$/i, /organi[sz]ation/i, /account/i], /linkedin|domain/i);
  const rawDomain = pick(ex, [/^domain$/i, /^website$/i, /company.?domain/i, /website/i]);
  const domain = normDomain(rawDomain) || (email && !FREE_MAIL.test(email) ? normDomain(email) : "");
  const phone = pick(ex, [/phone/i, /mobile/i, /contact.?number/i, /^number$/i]);
  const employees = pick(ex, [/employee/i, /headcount/i, /company.?size/i]);
  return { email, first, last, name, linkedin, title, company, domain, phone: /\d{7,}/.test(phone.replace(/\D/g, "")) ? phone : "", employees };
}

async function stateOf(): Promise<Date | null> {
  const doc = await mongoose.connection.db!.collection("indexstates").findOne({ key: STATE_KEY });
  return doc?.lastRunAt ? new Date(doc.lastRunAt) : null;
}

export async function indexContacts(opts: { full?: boolean } = {}): Promise<{ sheets: number; contacts: number }> {
  await connectDB();
  const startedAt = new Date();
  const since = opts.full ? null : await stateOf();
  const list = await LeadsSheet.collection.find(since ? { updatedAt: { $gte: since } } : {}, { projection: { projectId: 1 } }).toArray();
  let sheets = 0, contacts = 0;
  for (const ref of list) {
    const sheet = await LeadsSheet.findOne({ projectId: String(ref.projectId || "") }).select("projectId rows").lean<{ projectId: string; rows?: Array<{ extras?: Record<string, unknown> }> } | null>().catch(() => null);
    if (!sheet) continue;
    sheets += 1;
    const ops: Array<Record<string, unknown>> = [];
    for (const r of sheet.rows || []) {
      const c = contactFromRow(r.extras || {});
      if (!c.email && !c.phone) continue;
      const input = { name: c.name, firstName: c.first, lastName: c.last, linkedin: c.linkedin, domain: c.domain };
      const key = contactKeyOf(input);
      if (!key) continue;
      const { first, last, full } = splitName(input);
      const set: Record<string, unknown> = { lastSeenAt: startedAt };
      const li = linkedinKey(c.linkedin);
      if (li) set.linkedinKey = li;
      const nk = nameKey(first, last, full);
      if (nk) set.nameKey = nk;
      if (c.domain) set.domain = c.domain;
      if (first) set.firstName = first;
      if (last) set.lastName = last;
      if (full) set.fullName = full;
      if (c.title) set.title = c.title;
      if (c.company) set.company = c.company;
      if (c.employees) set.employeeCount = c.employees;
      if (c.email) { set.email = c.email; set.emailStatus = "from_upload"; set.emailNotFoundAt = null; }
      if (c.phone) { set.phone = c.phone; set.phoneNotFoundAt = null; }
      ops.push({ updateOne: { filter: { key }, update: { $set: set, $addToSet: { sources: `leads:${sheet.projectId}` } }, upsert: true } });
    }
    for (let i = 0; i < ops.length; i += 500) {
      await ContactDirectory.bulkWrite(ops.slice(i, i + 500) as Parameters<typeof ContactDirectory.bulkWrite>[0], { ordered: false });
    }
    contacts += ops.length;
  }
  await mongoose.connection.db!.collection("indexstates").updateOne({ key: STATE_KEY }, { $set: { key: STATE_KEY, lastRunAt: startedAt, sheets, contacts } }, { upsert: true });
  return { sheets, contacts };
}

let started = false;

export function startContactIndexer() {
  if (started) return;
  started = true;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try { await indexContacts(); } catch {} finally { busy = false; }
  };
  setTimeout(() => { void run(); }, 60_000);
  setInterval(() => { void run(); }, INDEX_EVERY_MS);
  setInterval(() => { void expirePendingPhones().catch(() => 0); }, 5 * 60_000);
  let polling = false;
  setInterval(() => {
    if (polling) return;
    polling = true;
    void pollPendingPhones().catch(() => 0).finally(() => { polling = false; });
  }, 10_000);
}
