import crypto from "crypto";
import { lateRevealNotes, type LateReveal } from "@/lib/enterprise/task-note";
import { connectDB } from "@/lib/mongodb";
import ContactDirectory from "@/lib/models/contact-directory";
import { RevealRecord } from "@/lib/models/reveal-credits";
import Notification from "@/lib/models/notification";
import { DEFAULT_ALLOWANCE, refundCredits, refundParts, returnFreeReveal, shortMessage, spend, spendExactly, spendUpTo, takeFreeReveal, walletOf, type Parts } from "@/lib/enterprise/wallet";
import { normDomain } from "@/lib/enterprise/build-fields";
import { pipecornReady, pipecornResult, pipecornStart } from "@/lib/enterprise/pipecorn";
import { signalhireFind, signalhireReady } from "@/lib/enterprise/signalhire";
import { blitzMapPerson } from "@/lib/enterprise/blitz";
import { canUse } from "@/lib/enterprise/free-plan";
import { TRIAL_COMPANY } from "@/lib/extension-trial";

import { contactKeyOf, costOf, linkedinKey, nameKey, splitName, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";

export { contactKeyOf, costOf, linkedinKey, nameKey, splitName };
export { DEFAULT_ALLOWANCE, refundCredits, spendExactly, spendUpTo, walletOf };
export type { RevealInput, RevealKind };

export type RevealResult = {
  ok: boolean; kind: RevealKind; status: "revealed" | "not_found" | "pending" | "no_credits" | "locked" | "error";
  value: string; credits: number; balance: number; message: string; source?: string;
};

const NOT_FOUND_TTL = 30 * 86_400_000;
const PHONE_PENDING_TTL = 60 * 60_000;
const PHONE_INLINE_WAIT = 40_000;
const EMAIL_INLINE_WAIT = 30_000;

type Paid = { freeReveal?: boolean; parts?: Parts | null; fromAllowance?: number; fromTopup?: number };

async function giveBack(companyId: string, paid: Paid, actor = "") {
  if (paid.freeReveal) { await returnFreeReveal(companyId); return; }
  await refundParts(companyId, paid.parts, { fromAllowance: paid.fromAllowance || 0, fromTopup: paid.fromTopup || 0 }, actor);
}

type FlagRec = { _id: unknown; companyId: string; contactKey: string; kind: RevealKind; value: string; name?: string; company?: string; credits: number; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; actor?: string; flagStatus?: string; flaggedBy?: string };

const kindWord = (k: RevealKind) => (k === "email" ? "email" : "phone number");

async function tellFlagger(r: FlagRec, outcome: "refunded" | "kept", note: string) {
  const to = String(r.flaggedBy || r.actor || "").toLowerCase();
  if (!to) return;
  const who = [r.name, r.company].filter(Boolean).join(" at ");
  const what = `The ${kindWord(r.kind)} ${r.value}${who ? ` for ${who}` : ""}`;
  const credits = r.freeReveal ? "the free reveal" : `${r.credits.toLocaleString()} credit${r.credits === 1 ? "" : "s"}`;
  const message = outcome === "refunded"
    ? `${what} you flagged was wrong. Harvin refunded ${credits}.${note ? ` ${note}` : ""}`
    : `Harvin checked the ${kindWord(r.kind)} ${r.value}${who ? ` for ${who}` : ""} you flagged and it is correct, so no credits were refunded.${note ? ` ${note}` : ""}`;
  await Notification.create({ forRole: "pod", forUserEmail: to, kind: "contact-flag", message, meta: { companyId: r.companyId, contactKey: r.contactKey, kind: r.kind, outcome } }).catch(() => undefined);
}

const FLAG_WINDOW_DAYS = 30;
const FLAGS_PER_MONTH = 25;

export async function flagContact(companyId: string, actor: string, kind: RevealKind, input: RevealInput): Promise<{ ok: boolean; status: number; message: string }> {
  await connectDB();
  const key = contactKeyOf(input);
  const rec = key ? await RevealRecord.findOne({ companyId, contactKey: key, kind }).lean<FlagRec & { status: string; updatedAt: Date } | null>() : null;
  if (!rec || rec.status !== "revealed" || !rec.value) return { ok: false, status: 400, message: "Only a revealed email or phone can be flagged." };
  if (rec.flagStatus === "review") return { ok: true, status: 200, message: `This ${kindWord(kind)} is already under review. Harvin will let you know what it finds.` };
  if (rec.flagStatus === "kept") return { ok: false, status: 400, message: `Harvin already checked this ${kindWord(kind)} and found it correct.` };
  if (Date.now() - new Date(rec.updatedAt).getTime() > FLAG_WINDOW_DAYS * 86_400_000) return { ok: false, status: 400, message: `Contacts can be flagged within ${FLAG_WINDOW_DAYS} days of being revealed.` };
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const used = await RevealRecord.countDocuments({ companyId, flaggedAt: { $gte: monthStart } });
  if (used >= FLAGS_PER_MONTH) return { ok: false, status: 429, message: `You've flagged ${FLAGS_PER_MONTH} contacts this month. Raise a ticket from the help widget for more.` };
  const set = await RevealRecord.updateOne({ _id: rec._id, status: "revealed", flagStatus: { $in: ["", null] } }, { $set: { flagStatus: "review", flaggedBy: actor, flaggedAt: new Date() } });
  if (set.modifiedCount === 1) {
    const who = [rec.name, rec.company].filter(Boolean).join(" at ");
    await Notification.create({ forRole: "superadmin", kind: "contact-flag-review", important: true, message: `${actor} flagged the ${kindWord(kind)} ${rec.value}${who ? ` for ${who}` : ""} as wrong. Review it.`, actionLabel: "Review", actionUrl: "/contact-flags", meta: { companyId, contactKey: key, kind } }).catch(() => undefined);
  }
  return { ok: true, status: 200, message: `Under review. Harvin will check this ${kindWord(kind)} and let you know. If it's wrong, your credits are refunded.` };
}

export async function resolveFlag(id: string, decision: "refund" | "keep", by: string, note = ""): Promise<{ ok: boolean; message: string }> {
  await connectDB();
  const rec = await RevealRecord.findById(id).lean<FlagRec & { status: string } | null>().catch(() => null);
  if (!rec || rec.flagStatus !== "review") return { ok: false, message: "This flag was already settled." };
  if (decision === "refund") {
    const n = await refundInvalidContact({ kind: rec.kind, value: rec.value, companyId: rec.companyId, reason: `flag confirmed by ${by}`, resolvedBy: by, note });
    if (n === 0) await RevealRecord.updateOne({ _id: rec._id, flagStatus: "review" }, { $set: { flagStatus: "refunded", flagResolvedBy: by, flagResolvedAt: new Date(), flagNote: note } });
    return { ok: true, message: "Refunded and the user was told." };
  }
  const kept = await RevealRecord.updateOne({ _id: rec._id, flagStatus: "review" }, { $set: { flagStatus: "kept", flagResolvedBy: by, flagResolvedAt: new Date(), flagNote: note } });
  if (kept.modifiedCount === 1) await tellFlagger(rec, "kept", note);
  return { ok: true, message: "Kept as correct and the user was told." };
}

export async function refundInvalidContact(opts: { kind: RevealKind; value: string; companyId?: string; reason: string; resolvedBy?: string; note?: string }): Promise<number> {
  await connectDB();
  const value = opts.kind === "email" ? String(opts.value || "").toLowerCase().trim() : String(opts.value || "").trim();
  if (!value) return 0;
  const q: Record<string, unknown> = { kind: opts.kind, value, status: "revealed" };
  if (opts.companyId) q.companyId = opts.companyId;
  const recs = await RevealRecord.find(q).limit(50).lean<Array<FlagRec>>();
  let n = 0;
  for (const r of recs) {
    const reviewing = r.flagStatus === "review";
    const claimed = await RevealRecord.updateOne({ _id: r._id, status: "revealed" }, { $set: { status: "invalid", refundedAt: new Date(), token: "", ...(reviewing ? { flagStatus: "refunded", flagResolvedBy: opts.resolvedBy || "auto", flagResolvedAt: new Date(), flagNote: opts.note || "" } : {}) } });
    if (claimed.modifiedCount !== 1) continue;
    if (r.credits > 0 || r.freeReveal) await giveBack(r.companyId, r, r.actor || "");
    if (reviewing) await tellFlagger(r, "refunded", opts.note || "");
    n += 1;
  }
  if (opts.kind === "email") await ContactDirectory.updateMany({ email: value }, { $set: { emailStatus: "invalid", emailNotFoundAt: null } });
  else await ContactDirectory.updateMany({ phone: value }, { $set: { phone: "", phoneNotFoundAt: new Date() } });
  return n;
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const isTransient = (error: string) => /\b(429|5\d\d)\b|unreachable/i.test(String(error || ""));

async function blitzPost(path: string, key: string, profile: string): Promise<{ r: Response | null; error: string }> {
  let error = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15_000);
      const r = await fetch(`https://api.blitz-api.ai${path}`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key },
        body: JSON.stringify({ person_linkedin_url: profile }), signal: ctrl.signal,
      }).finally(() => clearTimeout(t));
      if (r.ok) return { r, error: "" };
      error = `blitz ${r.status}`;
      if (r.status !== 429 && r.status < 500) return { r: null, error };
      const wait = Number(r.headers.get("retry-after")) * 1000;
      await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 8000) : 1200 * 2 ** attempt + Math.random() * 400);
    } catch {
      error = "blitz unreachable";
      await sleep(800 * 2 ** attempt);
    }
  }
  return { r: null, error };
}

async function blitzEmail(linkedin: string): Promise<{ email: string; error: string }> {
  const key = (process.env.BLITZ_API_KEY || "").trim();
  const url = String(linkedin || "").trim();
  if (!key || !/linkedin\.com\/in\//i.test(url)) return { email: "", error: "skip" };
  const profile = /^https?:\/\//i.test(url) ? url : `https://${url.replace(/^\/+/, "")}`;
  try {
    const { r, error } = await blitzPost("/v2/enrichment/email", key, profile);
    if (!r) return { email: "", error };
    const j = await r.json().catch(() => ({})) as { found?: boolean; email?: string | null; all_emails?: Array<{ email?: string; job_order_in_profile?: number }> };
    const first = (j.all_emails || []).slice().sort((a, b) => (a.job_order_in_profile ?? 99) - (b.job_order_in_profile ?? 99)).find((e) => e.email && /@/.test(e.email));
    const email = String(j.email || first?.email || "").trim();
    return { email: j.found !== false && /@/.test(email) ? email : "", error: "" };
  } catch {
    return { email: "", error: "blitz unreachable" };
  }
}

const usableEmail = (e?: string, status?: string) => !!e && /@/.test(e) && !/^email_not_unlocked/i.test(e) && !/unavailable|invalid/i.test(String(status || ""));

export type RevealOrigin = "app" | "extension" | "list";

function baseRecord(companyId: string, key: string, kind: RevealKind, input: RevealInput, actor: string, projectId: string, origin: RevealOrigin = "app") {
  return {
    companyId, contactKey: key, kind, actor, projectId, origin,
    name: splitName(input).full, title: input.title || "", company: input.company || "", domain: normDomain(input.domain || ""), linkedin: input.linkedin || "",
  };
}

export async function revealedFor(companyId: string, keys: string[]) {
  await connectDB();
  const rows = await RevealRecord.find({ companyId, contactKey: { $in: keys } })
    .select("contactKey kind status value credits flagStatus source").lean<Array<{ contactKey: string; kind: RevealKind; status: string; value: string; credits?: number; flagStatus?: string; source?: string }>>();
  return rows.map((r) => ({ contactKey: r.contactKey, kind: r.kind, status: r.status, value: r.value, credits: r.credits, flag: r.flagStatus || "", source: r.source || "" }));
}

export async function reveal(opts: { companyId: string; actor: string; projectId?: string; kind: RevealKind; input: RevealInput; webhookBase?: string; wait?: number; retry?: boolean; via?: "pipecorn"; origin?: RevealOrigin }): Promise<RevealResult> {
  await connectDB();
  const { companyId, actor, kind, input } = opts;
  const projectId = opts.projectId || "";
  const key = contactKeyOf(input);
  const wallet = await walletOf(companyId, actor);
  const out = (status: RevealResult["status"], value: string, credits: number, message: string, balance: number, source?: string): RevealResult =>
    ({ ok: status === "revealed" || status === "pending", kind, status, value, credits, balance, message, source });
  if (!key) return out("error", "", 0, "Add a LinkedIn URL, or a name and company domain, to reveal this contact.", wallet.balance);

  const viaPipecorn = opts.via === "pipecorn";
  const stored = await RevealRecord.findOne({ companyId, contactKey: key, kind }).lean<{ status: string; value: string; createdAt: Date; source?: string } | null>();
  const prior = stored;
  if (prior?.status === "revealed") return out("revealed", prior.value, 0, "Already revealed.", wallet.balance, "history");
  if (prior?.status === "pending" && Date.now() - new Date(prior.createdAt).getTime() < PHONE_PENDING_TTL) return out("pending", "", 0, "Still looking for this phone number.", wallet.balance);
  if (companyId !== TRIAL_COMPANY && !(await canUse(companyId, "contactReveal"))) return out("locked", "", 0, "Emails and phone numbers aren't included on the free plan. Upgrade to Starter or above to reveal them.", wallet.balance);

  const dir = await findInDirectory(input);
  const hit = dir.find((d) => (kind === "email" ? usableEmail(d.email, d.emailStatus) : !!d.phone));
  const employees = input.employeeCount || hit?.employeeCount || dir.find((d) => d.employeeCount)?.employeeCount || "";

  const charge = async (value: string, source: string) => {
    const price = costOf(kind);
    if (prior?.status === "invalid" && String(prior.value || "").toLowerCase() === value.toLowerCase()) {
      return out("not_found", "", 0, kind === "email" ? "The only email found for this person bounced before. No credits used." : "The only phone number found for this person was invalid. No credits used.", (await walletOf(companyId, actor)).balance);
    }
    const free = await takeFreeReveal(companyId);
    const s = free ? null : await spend(companyId, price, actor, { feature: "Contacts", action: kind === "email" ? "Email reveal" : "Phone reveal", description: [splitName(input).full, input.company].filter(Boolean).join(" · ") });
    if (s && !s.ok) { const w = await walletOf(companyId, actor); return out("no_credits", "", price, shortMessage(w, price, "This"), w.balance); }
    const credits = free ? 0 : price;
    await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId, opts.origin), status: "revealed", value, credits, fromAllowance: s?.fromAllowance || 0, fromTopup: s?.fromTopup || 0, parts: s?.parts || null, freeReveal: free, source, token: "" } }, { upsert: true });
    return out("revealed", value, credits, free ? "Used one of your free reveals." : "", (await walletOf(companyId, actor)).balance, source);
  };

  if (hit) return charge(kind === "email" ? String(hit.email) : String(hit.phone), "database");

  if (viaPipecorn) {
    const shared = await RevealRecord.find({ contactKey: key, kind, status: { $in: ["revealed", "invalid"] } }).select("status value source updatedAt").sort({ updatedAt: -1 }).limit(50).lean<Array<{ status: string; value: string; source?: string }>>();
    const bad = new Set(shared.filter((r) => r.status === "invalid").map((r) => String(r.value || "").toLowerCase()));
    const found = shared.find((r) => r.status === "revealed" && (r.source === "pipecorn" || r.source === "signalhire") && r.value && !bad.has(String(r.value).toLowerCase()));
    if (found) return charge(found.value, "pipecorn");
  }

  const notFoundAt = dir.map((d) => (kind === "email" ? d.emailNotFoundAt : d.phoneNotFoundAt)).find(Boolean);
  if (!opts.retry && notFoundAt && Date.now() - new Date(notFoundAt).getTime() < NOT_FOUND_TTL) {
    return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found for this person. No credits used.", wallet.balance);
  }

  const estimate = costOf(kind);
  if (wallet.balance < estimate && wallet.freeReveals <= 0) return out("no_credits", "", estimate, shortMessage(wallet, estimate, "This"), wallet.balance);

  if (viaPipecorn && input.linkedin && (!input.domain || !splitName(input).first)) {
    const mapped = await blitzMapPerson(input.linkedin).catch(() => null);
    if (mapped) {
      input.name = input.name || mapped.name;
      input.firstName = input.firstName || mapped.first;
      input.lastName = input.lastName || mapped.last;
      input.company = input.company || mapped.company;
      input.domain = input.domain || mapped.domain;
      input.title = input.title || mapped.title;
    }
  }
  const blitz = kind === "email" ? await blitzEmail(input.linkedin || "") : { email: "", error: "skip" };
  if (blitz.email) {
    await upsertContact({ ...input, employeeCount: employees ? String(employees) : "", email: blitz.email, emailStatus: "verified", source: "blitz" });
    return charge(blitz.email, "blitz");
  }

  const sh = kind === "phone" && signalhireReady() ? await signalhireFind("phone", input.linkedin || "") : { value: "", error: "skip" };
  if (sh.value) {
    await upsertContact({ ...input, employeeCount: employees ? String(employees) : "", phone: sh.value, source: "signalhire" });
    return charge(sh.value, "signalhire");
  }

  const noneFound = async () => {
    if (prior?.status === "invalid") return;
    await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId, opts.origin), status: "not_found", value: "", credits: 0, fromAllowance: 0, fromTopup: 0, parts: null, freeReveal: false, source: "none", token: "", providerId: "" } }, { upsert: true });
  };
  const missing = async () => {
    await noneFound();
    await upsertContact({ ...input, source: "pipecorn" });
    await ContactDirectory.updateOne({ key }, { $set: kind === "email" ? { emailNotFoundAt: new Date(), emailCheckedAt: new Date() } : { phoneNotFoundAt: new Date(), phoneCheckedAt: new Date() } });
    return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found for this person. No credits used.", (await walletOf(companyId, actor)).balance);
  };
  const busy = async () => noneFound().then(async () => out("not_found", "", 0, kind === "email" ? "No email available for this person right now. No credits used." : "No phone number available for this person right now. No credits used.", (await walletOf(companyId, actor)).balance));
  const lastLayer = async () => {
    console.error(`[reveal] ${kind} ${key}: no result; ${kind === "email" ? `blitz ${blitz.error || "no match"}` : `signalhire ${sh.error || "no match"}`}`);
    if (!signalhireReady() && !pipecornReady()) return out("error", "", 0, "Contact lookups aren't set up on this server yet. No credits used.", (await walletOf(companyId, actor)).balance);
    return isTransient(blitz.error) || isTransient(sh.error) ? busy() : missing();
  };
  if (!pipecornReady()) return lastLayer();
  const heldFree = await takeFreeReveal(companyId);
  const held = heldFree ? { ok: true, fromAllowance: 0, fromTopup: 0, parts: null as Parts | null } : await spend(companyId, estimate, actor, { feature: "Contacts", action: kind === "email" ? "Email reveal" : "Phone reveal", description: [splitName(input).full, input.company].filter(Boolean).join(" · ") });
  if (!held.ok) { const w = await walletOf(companyId, actor); return out("no_credits", "", estimate, shortMessage(w, estimate, "This"), w.balance); }
  const { first, last } = splitName(input);
  const job = await pipecornStart(kind, { first, last, domain: normDomain(input.domain || ""), company: input.company || "", linkedin: input.linkedin || "" });
  if (!job.id) {
    console.error(`[reveal] ${kind} ${key}: pipecorn start failed (${job.error}); ${kind === "email" ? `blitz ${blitz.error || "no match"}` : `signalhire ${sh.error || "no match"}`}`);
    await giveBack(companyId, { freeReveal: heldFree, parts: held.parts, fromAllowance: held.fromAllowance, fromTopup: held.fromTopup }, actor);
    return job.error === "not enough to search" ? lastLayer() : busy();
  }
  const token = crypto.randomBytes(18).toString("hex");
  await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId, opts.origin), status: "pending", value: "", credits: heldFree ? 0 : estimate, fromAllowance: held.fromAllowance, fromTopup: held.fromTopup, parts: held.parts, freeReveal: heldFree, source: "pipecorn", token, providerId: job.id } }, { upsert: true });
  const settled = await awaitProvider(token, kind, job.id, opts.wait ?? (kind === "email" ? EMAIL_INLINE_WAIT : PHONE_INLINE_WAIT));
  if (settled === "found") {
    const rec = await RevealRecord.findOne({ companyId, contactKey: key, kind }).select("value").lean<{ value?: string } | null>();
    return out("revealed", rec?.value || "", heldFree ? 0 : estimate, heldFree ? "Used one of your free reveals." : "", (await walletOf(companyId, actor)).balance, "pipecorn");
  }
  if (settled === "not_found") return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found. No credits used.", (await walletOf(companyId, actor)).balance);
  return out("pending", "", estimate, "Still checking. It shows here if it's found, and you're only charged then.", (await walletOf(companyId, actor)).balance);
}

async function awaitProvider(token: string, kind: RevealKind, id: string, ms: number): Promise<"found" | "not_found" | "pending"> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const res = await settleProvider(token, kind, id);
    if (res.handled) return res.value ? "found" : "not_found";
  }
  return "pending";
}

export type RevealCompletion = { handled: boolean; companyId: string; projectId: string; kind: RevealKind; value: string; input: RevealInput; actor?: string; late?: boolean };

async function settleProvider(token: string, kind: RevealKind, id: string): Promise<RevealCompletion> {
  const none: RevealCompletion = { handled: false, companyId: "", projectId: "", kind, value: "", input: {} };
  const res = await pipecornResult(id, kind);
  if (res.status === "pending" || res.status === "error") return none;
  const rec = await RevealRecord.findOne({ token, kind, status: "pending" }).lean<{ companyId: string; projectId: string; contactKey: string; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; name: string; title: string; company: string; domain: string; linkedin: string; actor?: string; createdAt?: Date } | null>();
  if (!rec) return none;
  const who = { actor: rec.actor || "", late: !!rec.createdAt && Date.now() - new Date(rec.createdAt).getTime() > PHONE_INLINE_WAIT + 10_000 };
  const input: RevealInput = { name: rec.name, title: rec.title, company: rec.company, domain: rec.domain, linkedin: rec.linkedin };
  if (res.status === "found") {
    const via = res.detail === "signalhire" ? "signalhire" : "pipecorn";
    const claimed = await RevealRecord.updateOne({ token, status: "pending" }, { $set: { status: "revealed", value: res.value, token: "", source: via } });
    if (claimed.modifiedCount !== 1) return none;
    await upsertContact({ ...input, ...(kind === "email" ? { email: res.value, emailStatus: via === "signalhire" ? "unknown" : res.detail || "unknown" } : { phone: res.value }), source: via });
    return { handled: true, companyId: rec.companyId, projectId: rec.projectId, kind, value: res.value, input, ...who };
  }
  const claimed = await RevealRecord.updateOne({ token, status: "pending" }, { $set: { status: "not_found", credits: 0, token: "" } });
  if (claimed.modifiedCount !== 1) return none;
  await giveBack(rec.companyId, rec, rec.actor || "");
  await ContactDirectory.updateOne({ key: rec.contactKey }, { $set: kind === "email" ? { emailNotFoundAt: new Date(), emailCheckedAt: new Date() } : { phoneNotFoundAt: new Date(), phoneCheckedAt: new Date() } });
  return { handled: true, companyId: rec.companyId, projectId: rec.projectId, kind, value: "", input, ...who };
}

export async function pollPendingPhones(): Promise<number> {
  await connectDB();
  if (!pipecornReady()) return 0;
  const pending = await RevealRecord.find({ status: "pending", source: "pipecorn", providerId: { $ne: "" }, token: { $ne: "" } })
    .sort({ updatedAt: 1 }).limit(120).select("token providerId kind").lean<Array<{ token: string; providerId: string; kind: RevealKind }>>();
  let done = 0;
  const found: RevealCompletion[] = [];
  const late: LateReveal[] = [];
  const one = async (p: { token: string; providerId: string; kind: RevealKind }) => {
    try {
      const res = await settleProvider(p.token, p.kind, p.providerId);
      if (!res.handled) return;
      done += 1;
      if (res.late) late.push({ actor: res.actor || "", companyId: res.companyId, kind: res.kind, name: res.input.name || "", found: !!res.value });
      if (res.value && res.projectId) found.push(res);
    } catch {}
  };
  for (let i = 0; i < pending.length; i += 12) await Promise.all(pending.slice(i, i + 12).map(one));
  if (found.length) queueWorkspaceSaves(found);
  if (late.length) await lateRevealNotes(late).catch(() => undefined);
  return done;
}

let saving: Promise<void> = Promise.resolve();

function queueWorkspaceSaves(list: RevealCompletion[]) {
  saving = saving.then(async () => {
    const { saveRevealToWorkspace } = await import("@/lib/enterprise/reveal-store");
    const { relinkProjectAccounts } = await import("@/lib/enterprise/build-import");
    const relink = new Set<string>();
    for (const r of list) {
      await saveRevealToWorkspace(r.companyId, r.projectId, r.kind, r.input, r.value, { relink: false }).catch(() => undefined);
      if (r.kind === "email") relink.add(r.projectId);
    }
    for (const projectId of relink) await relinkProjectAccounts(projectId);
  }).catch(() => undefined);
}

export async function expirePendingPhones(): Promise<number> {
  await connectDB();
  const stale = await RevealRecord.find({ status: "pending", updatedAt: { $lt: new Date(Date.now() - PHONE_PENDING_TTL) } })
    .limit(50).lean<Array<{ _id: unknown; companyId: string; contactKey: string; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; actor?: string; kind: RevealKind; name?: string }>>();
  const late: LateReveal[] = [];
  for (const r of stale) {
    const res = await RevealRecord.updateOne({ _id: r._id, status: "pending" }, { $set: { status: "refunded", credits: 0, token: "" } });
    if (res.modifiedCount !== 1) continue;
    await giveBack(r.companyId, r, r.actor || "");
    late.push({ actor: r.actor || "", companyId: r.companyId, kind: r.kind, name: r.name || "", found: false });
  }
  if (late.length) await lateRevealNotes(late).catch(() => undefined);
  return stale.length;
}
