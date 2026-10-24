import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ContactDirectory from "@/lib/models/contact-directory";
import { CreditWallet, RevealRecord } from "@/lib/models/reveal-credits";
import { normDomain } from "@/lib/enterprise/build-fields";

import { contactKeyOf, costOf, linkedinKey, nameKey, splitName, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";

export { contactKeyOf, costOf, linkedinKey, nameKey, splitName };
export type { RevealInput, RevealKind };

export type RevealResult = {
  ok: boolean; kind: RevealKind; status: "revealed" | "not_found" | "pending" | "no_credits" | "error";
  value: string; credits: number; balance: number; message: string; source?: string;
};

export const DEFAULT_ALLOWANCE = 500;
const NOT_FOUND_TTL = 30 * 86_400_000;
const PHONE_PENDING_TTL = 60 * 60_000;
const PHONE_INLINE_WAIT = 40_000;
const periodKey = () => new Date().toISOString().slice(0, 7);

export async function walletOf(companyId: string) {
  await connectDB();
  const key = periodKey();
  let w = await CreditWallet.findOne({ companyId }).lean<{ monthlyAllowance: number; periodKey: string; allowanceLeft: number; topupLeft: number } | null>();
  if (!w) {
    await CreditWallet.updateOne({ companyId }, { $setOnInsert: { companyId, monthlyAllowance: DEFAULT_ALLOWANCE, periodKey: key, allowanceLeft: DEFAULT_ALLOWANCE, topupLeft: 0 } }, { upsert: true });
    w = await CreditWallet.findOne({ companyId }).lean();
  } else if (w.periodKey !== key) {
    await CreditWallet.updateOne({ companyId, periodKey: w.periodKey }, { $set: { periodKey: key, allowanceLeft: w.monthlyAllowance } });
    w = await CreditWallet.findOne({ companyId }).lean();
  }
  const allowance = w?.monthlyAllowance ?? DEFAULT_ALLOWANCE;
  const allowanceLeft = w?.allowanceLeft ?? 0;
  const topupLeft = w?.topupLeft ?? 0;
  return { monthlyAllowance: allowance, allowanceLeft, topupLeft, balance: allowanceLeft + topupLeft, periodKey: key };
}

async function spend(companyId: string, amount: number): Promise<{ ok: boolean; fromAllowance: number; fromTopup: number }> {
  for (let i = 0; i < 4; i++) {
    const w = await walletOf(companyId);
    if (w.balance < amount) return { ok: false, fromAllowance: 0, fromTopup: 0 };
    const fromAllowance = Math.min(w.allowanceLeft, amount);
    const fromTopup = amount - fromAllowance;
    const r = await CreditWallet.updateOne(
      { companyId, periodKey: w.periodKey, allowanceLeft: w.allowanceLeft, topupLeft: w.topupLeft },
      { $inc: { allowanceLeft: -fromAllowance, topupLeft: -fromTopup } },
    );
    if (r.modifiedCount === 1) return { ok: true, fromAllowance, fromTopup };
  }
  return { ok: false, fromAllowance: 0, fromTopup: 0 };
}

export async function spendUpTo(companyId: string, amount: number): Promise<number> {
  if (amount <= 0) return 0;
  for (let i = 0; i < 4; i++) {
    const w = await walletOf(companyId);
    const n = Math.min(amount, w.balance);
    if (n <= 0) return 0;
    const s = await spend(companyId, n);
    if (s.ok) return n;
  }
  return 0;
}

async function refund(companyId: string, fromAllowance: number, fromTopup: number) {
  await CreditWallet.updateOne({ companyId }, { $inc: { allowanceLeft: fromAllowance, topupLeft: fromTopup } });
}

type DirDoc = { key: string; email?: string; emailStatus?: string; phone?: string; title?: string; employeeCount?: string; emailNotFoundAt?: Date | null; phoneNotFoundAt?: Date | null; company?: string };

async function findInDirectory(input: RevealInput): Promise<DirDoc[]> {
  const li = linkedinKey(input.linkedin);
  const { first, last, full } = splitName(input);
  const nk = nameKey(first, last, full);
  const d = normDomain(input.domain || "");
  const or: Array<Record<string, unknown>> = [];
  if (li) or.push({ linkedinKey: li });
  if (nk && d) or.push({ nameKey: nk, domain: d });
  if (or.length === 0) return [];
  return ContactDirectory.find({ $or: or }).limit(10).lean<DirDoc[]>();
}

export async function upsertContact(c: RevealInput & { email?: string; emailStatus?: string; phone?: string; source: string }) {
  const key = contactKeyOf(c);
  if (!key) return;
  const { first, last, full } = splitName(c);
  const set: Record<string, unknown> = { lastSeenAt: new Date() };
  const li = linkedinKey(c.linkedin);
  if (li) set.linkedinKey = li;
  const nk = nameKey(first, last, full);
  if (nk) set.nameKey = nk;
  const d = normDomain(c.domain || "");
  if (d) set.domain = d;
  if (first) set.firstName = first;
  if (last) set.lastName = last;
  if (full) set.fullName = full;
  if (c.title) set.title = c.title;
  if (c.company) set.company = c.company;
  if (c.employeeCount) set.employeeCount = String(c.employeeCount);
  if (c.email) { set.email = c.email.toLowerCase().trim(); set.emailStatus = c.emailStatus || "unknown"; set.emailNotFoundAt = null; }
  if (c.phone) { set.phone = c.phone; set.phoneNotFoundAt = null; }
  await ContactDirectory.updateOne({ key }, { $set: set, $addToSet: { sources: c.source } }, { upsert: true });
}

type ApolloPerson = {
  email?: string; email_status?: string; title?: string; name?: string; linkedin_url?: string;
  organization?: { estimated_num_employees?: number; name?: string; primary_domain?: string };
  phone_numbers?: Array<{ sanitized_number?: string; raw_number?: string }>;
};

async function apolloMatch(input: RevealInput, opts: { phone?: boolean; webhookUrl?: string } = {}): Promise<{ person: ApolloPerson | null; error: string; requestId?: string }> {
  const key = (process.env.APOLLO_API_KEY || "").trim();
  if (!key) return { person: null, error: "Apollo is not configured on this server." };
  const { first, last, full } = splitName(input);
  const body: Record<string, unknown> = { reveal_personal_emails: false, reveal_phone_number: !!opts.phone };
  if (opts.webhookUrl) body.webhook_url = opts.webhookUrl;
  if (input.linkedin) body.linkedin_url = input.linkedin;
  if (first) body.first_name = first;
  if (last) body.last_name = last;
  if (full) body.name = full;
  if (input.company) body.organization_name = input.company;
  const d = normDomain(input.domain || "");
  if (d) body.domain = d;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20_000);
    const r = await fetch("https://api.apollo.io/api/v1/people/match", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Api-Key": key, "Cache-Control": "no-cache" },
      body: JSON.stringify(body), signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (r.status === 401 || r.status === 403) return { person: null, error: "The contact lookup service isn't connected right now. No credits were used. Ask your admin to check the Apollo key." };
    if (r.status === 429) return { person: null, error: "The contact lookup service is busy. Try again in a minute. No credits were used." };
    if (!r.ok) return { person: null, error: `The contact lookup failed (${r.status}). No credits were used.` };
    const j = await r.json().catch(() => ({})) as { person?: ApolloPerson | null; request_id_str?: string; request_id?: number | string };
    return { person: j.person || null, error: "", requestId: String(j.request_id_str || j.request_id || "") };
  } catch (e) {
    return { person: null, error: e instanceof Error && e.name === "AbortError" ? "Apollo did not respond in time." : "Could not reach Apollo." };
  }
}

async function blitzEmail(linkedin: string): Promise<{ email: string; error: string }> {
  const key = (process.env.BLITZ_API_KEY || "").trim();
  const url = String(linkedin || "").trim();
  if (!key || !/linkedin\.com\/in\//i.test(url)) return { email: "", error: "skip" };
  const profile = /^https?:\/\//i.test(url) ? url : `https://${url.replace(/^\/+/, "")}`;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15_000);
    const r = await fetch("https://api.blitz-api.ai/v2/enrichment/email", {
      method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({ person_linkedin_url: profile }), signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (!r.ok) return { email: "", error: `blitz ${r.status}` };
    const j = await r.json().catch(() => ({})) as { found?: boolean; email?: string | null; all_emails?: Array<{ email?: string; job_order_in_profile?: number }> };
    const first = (j.all_emails || []).slice().sort((a, b) => (a.job_order_in_profile ?? 99) - (b.job_order_in_profile ?? 99)).find((e) => e.email && /@/.test(e.email));
    const email = String(j.email || first?.email || "").trim();
    return { email: j.found !== false && /@/.test(email) ? email : "", error: "" };
  } catch {
    return { email: "", error: "blitz unreachable" };
  }
}

const usableEmail = (e?: string, status?: string) => !!e && /@/.test(e) && !/^email_not_unlocked/i.test(e) && !/unavailable|invalid/i.test(String(status || ""));

function baseRecord(companyId: string, key: string, kind: RevealKind, input: RevealInput, actor: string, projectId: string) {
  return {
    companyId, contactKey: key, kind, actor, projectId,
    name: splitName(input).full, title: input.title || "", company: input.company || "", domain: normDomain(input.domain || ""), linkedin: input.linkedin || "",
  };
}

export async function revealedFor(companyId: string, keys: string[]) {
  await connectDB();
  const rows = await RevealRecord.find({ companyId, contactKey: { $in: keys } })
    .select("contactKey kind status value").lean<Array<{ contactKey: string; kind: RevealKind; status: string; value: string }>>();
  return rows;
}

export async function reveal(opts: { companyId: string; actor: string; projectId?: string; kind: RevealKind; input: RevealInput; webhookBase?: string }): Promise<RevealResult> {
  await connectDB();
  const { companyId, actor, kind, input } = opts;
  const projectId = opts.projectId || "";
  const key = contactKeyOf(input);
  const wallet = await walletOf(companyId);
  const out = (status: RevealResult["status"], value: string, credits: number, message: string, balance: number, source?: string): RevealResult =>
    ({ ok: status === "revealed" || status === "pending", kind, status, value, credits, balance, message, source });
  if (!key) return out("error", "", 0, "Add a LinkedIn URL, or a name and company domain, to reveal this contact.", wallet.balance);

  const prior = await RevealRecord.findOne({ companyId, contactKey: key, kind }).lean<{ status: string; value: string; createdAt: Date } | null>();
  if (prior?.status === "revealed") return out("revealed", prior.value, 0, "Already revealed.", wallet.balance, "history");
  if (prior?.status === "pending" && Date.now() - new Date(prior.createdAt).getTime() < PHONE_PENDING_TTL) return out("pending", "", 0, "Still looking for this phone number.", wallet.balance);

  const dir = await findInDirectory(input);
  const hit = dir.find((d) => (kind === "email" ? usableEmail(d.email, d.emailStatus) : !!d.phone));
  const employees = input.employeeCount || hit?.employeeCount || dir.find((d) => d.employeeCount)?.employeeCount || "";
  const title = input.title || hit?.title || "";

  const charge = async (value: string, source: string, emp: string | number) => {
    const credits = costOf(kind, title, emp);
    const s = await spend(companyId, credits);
    if (!s.ok) return out("no_credits", "", credits, `This needs ${credits} credits and your team has ${(await walletOf(companyId)).balance} left this month.`, (await walletOf(companyId)).balance);
    await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId), status: "revealed", value, credits, fromAllowance: s.fromAllowance, fromTopup: s.fromTopup, source, token: "" } }, { upsert: true });
    return out("revealed", value, credits, "", (await walletOf(companyId)).balance, source);
  };

  if (hit) return charge(kind === "email" ? String(hit.email) : String(hit.phone), "database", employees);

  const notFoundAt = dir.map((d) => (kind === "email" ? d.emailNotFoundAt : d.phoneNotFoundAt)).find(Boolean);
  if (notFoundAt && Date.now() - new Date(notFoundAt).getTime() < NOT_FOUND_TTL) {
    return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found for this person. No credits used.", wallet.balance);
  }

  const estimate = costOf(kind, title, employees);
  if (wallet.balance < estimate) return out("no_credits", "", estimate, `This needs ${estimate} credits and your team has ${wallet.balance} left this month.`, wallet.balance);

  if (kind === "email") {
    const blitz = await blitzEmail(input.linkedin || "");
    if (blitz.email) {
      await upsertContact({ ...input, employeeCount: employees ? String(employees) : "", email: blitz.email, emailStatus: "verified", source: "blitz" });
      return charge(blitz.email, "blitz", employees);
    }
    const { person, error } = await apolloMatch(input);
    if (error) return out("error", "", 0, error, wallet.balance);
    const emp = person?.organization?.estimated_num_employees || employees;
    if (person && usableEmail(person.email, person.email_status)) {
      await upsertContact({ ...input, title: input.title || person.title || "", employeeCount: emp ? String(emp) : "", email: person.email, emailStatus: person.email_status || "", source: "apollo" });
      return charge(String(person.email), "apollo", emp);
    }
    await upsertContact({ ...input, source: "apollo" });
    await ContactDirectory.updateOne({ key }, { $set: { emailNotFoundAt: new Date(), emailCheckedAt: new Date() } });
    return out("not_found", "", 0, "No email found for this person. No credits used.", wallet.balance);
  }

  const held = await spend(companyId, estimate);
  if (!held.ok) return out("no_credits", "", estimate, `This needs ${estimate} credits and your team has ${(await walletOf(companyId)).balance} left this month.`, (await walletOf(companyId)).balance);
  const token = crypto.randomBytes(18).toString("hex");
  await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId), status: "pending", value: "", credits: estimate, fromAllowance: held.fromAllowance, fromTopup: held.fromTopup, source: "apollo", token } }, { upsert: true });
  const hook = `${(opts.webhookBase || process.env.APP_URL || "https://portal-thyleads.com").replace(/\/+$/, "")}/api/enterprise/reveal/phone-callback?t=${token}`;
  const { person, error, requestId } = await apolloMatch(input, { phone: true, webhookUrl: hook });
  if (requestId) await RevealRecord.updateOne({ token }, { $set: { apolloRequestId: requestId } });
  if (error) {
    await refund(companyId, held.fromAllowance, held.fromTopup);
    await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { status: "refunded" } });
    return out("error", "", 0, error, (await walletOf(companyId)).balance);
  }
  if (person) await upsertContact({ ...input, title: input.title || person.title || "", employeeCount: person.organization?.estimated_num_employees ? String(person.organization.estimated_num_employees) : "", email: usableEmail(person.email, person.email_status) ? person.email : "", emailStatus: person.email_status || "", source: "apollo" });
  const settled = await awaitPhone(token, requestId || "", PHONE_INLINE_WAIT);
  if (settled === "found") {
    const rec = await RevealRecord.findOne({ companyId, contactKey: key, kind }).select("value").lean<{ value?: string } | null>();
    return out("revealed", rec?.value || "", estimate, "", (await walletOf(companyId)).balance);
  }
  if (settled === "not_found") return out("not_found", "", 0, "No phone number found. No credits used.", (await walletOf(companyId)).balance);
  return out("pending", "", estimate, "Still checking. It shows here if it's found, and you're only charged then.", (await walletOf(companyId)).balance);
}

async function awaitPhone(token: string, requestId: string, ms: number): Promise<"found" | "not_found" | "pending"> {
  const key = (process.env.APOLLO_API_KEY || "").trim();
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3500));
    const rec = await RevealRecord.findOne({ $or: [{ token }, { apolloRequestId: requestId || "__none__" }], kind: "phone" }).select("status").lean<{ status: string } | null>();
    if (rec && rec.status === "revealed") return "found";
    if (rec && rec.status !== "pending") return "not_found";
    if (!key || !requestId) continue;
    try {
      const r = await fetch(`https://api.apollo.io/api/v1/webhook_result/${encodeURIComponent(requestId)}`, { headers: { "X-Api-Key": key }, cache: "no-store" });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null) as { webhook_status?: string; webhook_result?: { status?: string } } | null;
      const status = String(j?.webhook_result?.status || j?.webhook_status || "").toLowerCase();
      if (!j || !/success|failed|error|complete/.test(status)) continue;
      const res = await completePhone(token, j.webhook_result || j);
      if (res.handled) return res.phone ? "found" : "not_found";
    } catch {}
  }
  return "pending";
}

export type PhoneCompletion = { handled: boolean; companyId: string; projectId: string; phone: string; input: RevealInput };

export async function completePhone(token: string, payload: unknown): Promise<PhoneCompletion> {
  await connectDB();
  const rec = await RevealRecord.findOne({ token, kind: "phone", status: "pending" }).lean<{ companyId: string; projectId: string; contactKey: string; fromAllowance: number; fromTopup: number; name: string; title: string; company: string; domain: string; linkedin: string } | null>();
  if (!rec) return { handled: false, companyId: "", projectId: "", phone: "", input: {} };
  const input: RevealInput = { name: rec.name, title: rec.title, company: rec.company, domain: rec.domain, linkedin: rec.linkedin };
  const text = JSON.stringify(payload || {});
  const nums = Array.from(text.matchAll(/"(?:sanitized_number|raw_number|sanitized_phone|phone_number|number)"\s*:\s*"([^"]{6,})"/g)).map((m) => m[1]);
  const phone = nums.find((n) => /\d{6,}/.test(n.replace(/\D/g, ""))) || "";
  if (phone) {
    await RevealRecord.updateOne({ token }, { $set: { status: "revealed", value: phone, token: "" } });
    await upsertContact({ ...input, phone, source: "apollo" });
    return { handled: true, companyId: rec.companyId, projectId: rec.projectId, phone, input };
  }
  await refund(rec.companyId, rec.fromAllowance, rec.fromTopup);
  await RevealRecord.updateOne({ token }, { $set: { status: "not_found", credits: 0, token: "" } });
  await ContactDirectory.updateOne({ key: rec.contactKey }, { $set: { phoneNotFoundAt: new Date(), phoneCheckedAt: new Date() } });
  return { handled: true, companyId: rec.companyId, projectId: rec.projectId, phone: "", input };
}

export async function pollPendingPhones(): Promise<number> {
  await connectDB();
  const key = (process.env.APOLLO_API_KEY || "").trim();
  if (!key) return 0;
  const pending = await RevealRecord.find({ kind: "phone", status: "pending", apolloRequestId: { $ne: "" }, token: { $ne: "" } })
    .limit(20).select("token apolloRequestId").lean<Array<{ token: string; apolloRequestId: string }>>();
  let done = 0;
  for (const p of pending) {
    try {
      const r = await fetch(`https://api.apollo.io/api/v1/webhook_result/${encodeURIComponent(p.apolloRequestId)}`, { headers: { "X-Api-Key": key }, cache: "no-store" });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null) as { webhook_status?: string; webhook_result?: { status?: string } } | null;
      const status = String(j?.webhook_result?.status || j?.webhook_status || "").toLowerCase();
      if (!j || !/success|failed|error|complete/.test(status)) continue;
      const res = await completePhone(p.token, j.webhook_result || j);
      if (res.handled) {
        done += 1;
        if (res.phone && res.projectId) {
          const { saveRevealToWorkspace } = await import("@/lib/enterprise/reveal-store");
          await saveRevealToWorkspace(res.companyId, res.projectId, "phone", res.input, res.phone).catch(() => undefined);
        }
      }
    } catch {}
  }
  return done;
}

export async function expirePendingPhones(): Promise<number> {
  await connectDB();
  const stale = await RevealRecord.find({ kind: "phone", status: "pending", updatedAt: { $lt: new Date(Date.now() - PHONE_PENDING_TTL) } })
    .limit(50).lean<Array<{ _id: unknown; companyId: string; contactKey: string; fromAllowance: number; fromTopup: number }>>();
  for (const r of stale) {
    const res = await RevealRecord.updateOne({ _id: r._id, status: "pending" }, { $set: { status: "refunded", credits: 0, token: "" } });
    if (res.modifiedCount === 1) await refund(r.companyId, r.fromAllowance, r.fromTopup);
  }
  return stale.length;
}
