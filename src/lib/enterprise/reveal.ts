import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ContactDirectory from "@/lib/models/contact-directory";
import { RevealRecord } from "@/lib/models/reveal-credits";
import { DEFAULT_ALLOWANCE, refundCredits, refundParts, returnFreeReveal, spend, spendExactly, spendUpTo, takeFreeReveal, walletOf, type Parts } from "@/lib/enterprise/wallet";
import { normDomain } from "@/lib/enterprise/build-fields";
import { pipecornReady, pipecornResult, pipecornStart } from "@/lib/enterprise/pipecorn";
import { signalhireFind, signalhireReady } from "@/lib/enterprise/signalhire";

import { contactKeyOf, costOf, linkedinKey, nameKey, splitName, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal-rules";

export { contactKeyOf, costOf, linkedinKey, nameKey, splitName };
export { DEFAULT_ALLOWANCE, refundCredits, spendExactly, spendUpTo, walletOf };
export type { RevealInput, RevealKind };

export type RevealResult = {
  ok: boolean; kind: RevealKind; status: "revealed" | "not_found" | "pending" | "no_credits" | "error";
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

export async function refundInvalidContact(opts: { kind: RevealKind; value: string; companyId?: string; reason: string }): Promise<number> {
  await connectDB();
  const value = opts.kind === "email" ? String(opts.value || "").toLowerCase().trim() : String(opts.value || "").trim();
  if (!value) return 0;
  const q: Record<string, unknown> = { kind: opts.kind, value, status: "revealed" };
  if (opts.companyId) q.companyId = opts.companyId;
  const recs = await RevealRecord.find(q).limit(50).lean<Array<{ _id: unknown; companyId: string; contactKey: string; credits: number; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; actor?: string }>>();
  let n = 0;
  for (const r of recs) {
    const claimed = await RevealRecord.updateOne({ _id: r._id, status: "revealed" }, { $set: { status: "invalid", refundedAt: new Date(), token: "" } });
    if (claimed.modifiedCount !== 1) continue;
    if (r.credits > 0 || r.freeReveal) await giveBack(r.companyId, r, r.actor || "");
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

async function blitzPhone(linkedin: string): Promise<{ phone: string; error: string }> {
  const key = (process.env.BLITZ_API_KEY || "").trim();
  const url = String(linkedin || "").trim();
  if (!key || !/linkedin\.com\/in\//i.test(url)) return { phone: "", error: "skip" };
  const profile = /^https?:\/\//i.test(url) ? url : `https://${url.replace(/^\/+/, "")}`;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15_000);
    const r = await fetch("https://api.blitz-api.ai/v2/enrichment/phone", {
      method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({ person_linkedin_url: profile }), signal: ctrl.signal,
    }).finally(() => clearTimeout(t));
    if (!r.ok) return { phone: "", error: `blitz ${r.status}` };
    const j = await r.json().catch(() => ({})) as { found?: boolean; phone?: string | null; phones?: Array<string | { number?: string; phone?: string }> };
    const list = [j.phone, ...(j.phones || []).map((x) => (typeof x === "string" ? x : x?.number || x?.phone))].map((x) => String(x || "").trim());
    const phone = list.find((x) => /\d{6,}/.test(x.replace(/\D/g, ""))) || "";
    return { phone: j.found !== false ? phone : "", error: "" };
  } catch {
    return { phone: "", error: "blitz unreachable" };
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
    .select("contactKey kind status value credits").lean<Array<{ contactKey: string; kind: RevealKind; status: string; value: string; credits?: number }>>();
  return rows;
}

export async function reveal(opts: { companyId: string; actor: string; projectId?: string; kind: RevealKind; input: RevealInput; webhookBase?: string; wait?: number; retry?: boolean }): Promise<RevealResult> {
  await connectDB();
  const { companyId, actor, kind, input } = opts;
  const projectId = opts.projectId || "";
  const key = contactKeyOf(input);
  const wallet = await walletOf(companyId, actor);
  const out = (status: RevealResult["status"], value: string, credits: number, message: string, balance: number, source?: string): RevealResult =>
    ({ ok: status === "revealed" || status === "pending", kind, status, value, credits, balance, message, source });
  if (!key) return out("error", "", 0, "Add a LinkedIn URL, or a name and company domain, to reveal this contact.", wallet.balance);

  const prior = await RevealRecord.findOne({ companyId, contactKey: key, kind }).lean<{ status: string; value: string; createdAt: Date } | null>();
  if (prior?.status === "revealed") return out("revealed", prior.value, 0, "Already revealed.", wallet.balance, "history");
  if (prior?.status === "pending" && Date.now() - new Date(prior.createdAt).getTime() < PHONE_PENDING_TTL) return out("pending", "", 0, "Still looking for this phone number.", wallet.balance);

  const dir = await findInDirectory(input);
  const hit = dir.find((d) => (kind === "email" ? usableEmail(d.email, d.emailStatus) : !!d.phone));
  const employees = input.employeeCount || hit?.employeeCount || dir.find((d) => d.employeeCount)?.employeeCount || "";

  const charge = async (value: string, source: string) => {
    const price = costOf(kind);
    if (prior?.status === "invalid" && String(prior.value || "").toLowerCase() === value.toLowerCase()) {
      return out("not_found", "", 0, kind === "email" ? "The only email found for this person bounced before. No credits used." : "The only phone number found for this person was invalid. No credits used.", (await walletOf(companyId, actor)).balance);
    }
    const free = await takeFreeReveal(companyId);
    const s = free ? null : await spend(companyId, price, actor);
    if (s && !s.ok) return out("no_credits", "", price, `This needs ${price} credits and you have ${(await walletOf(companyId, actor)).balance} left.`, (await walletOf(companyId, actor)).balance);
    const credits = free ? 0 : price;
    await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId), status: "revealed", value, credits, fromAllowance: s?.fromAllowance || 0, fromTopup: s?.fromTopup || 0, parts: s?.parts || null, freeReveal: free, source, token: "" } }, { upsert: true });
    return out("revealed", value, credits, free ? "Used one of your free reveals." : "", (await walletOf(companyId, actor)).balance, source);
  };

  if (hit) return charge(kind === "email" ? String(hit.email) : String(hit.phone), "database");

  const notFoundAt = dir.map((d) => (kind === "email" ? d.emailNotFoundAt : d.phoneNotFoundAt)).find(Boolean);
  if (!opts.retry && notFoundAt && Date.now() - new Date(notFoundAt).getTime() < NOT_FOUND_TTL) {
    return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found for this person. No credits used.", wallet.balance);
  }

  const estimate = costOf(kind);
  if (wallet.balance < estimate && wallet.freeReveals <= 0) return out("no_credits", "", estimate, `This needs ${estimate} credits and you have ${wallet.balance} left.`, wallet.balance);

  const blitz = kind === "email" ? await blitzEmail(input.linkedin || "") : await blitzPhone(input.linkedin || "");
  const blitzValue = "email" in blitz ? blitz.email : blitz.phone;
  if (blitzValue) {
    await upsertContact({ ...input, employeeCount: employees ? String(employees) : "", ...(kind === "email" ? { email: blitzValue, emailStatus: "verified" } : { phone: blitzValue }), source: "blitz" });
    return charge(blitzValue, "blitz");
  }

  const missing = async () => {
    await upsertContact({ ...input, source: "pipecorn" });
    await ContactDirectory.updateOne({ key }, { $set: kind === "email" ? { emailNotFoundAt: new Date(), emailCheckedAt: new Date() } : { phoneNotFoundAt: new Date(), phoneCheckedAt: new Date() } });
    return out("not_found", "", 0, kind === "email" ? "No email found for this person. No credits used." : "No phone number found for this person. No credits used.", (await walletOf(companyId, actor)).balance);
  };
  const lastLayer = async () => {
    const sh = await signalhireFind(kind, input.linkedin || "");
    if (!sh.value) return missing();
    await upsertContact({ ...input, ...(kind === "email" ? { email: sh.value, emailStatus: "unknown" } : { phone: sh.value }), source: "signalhire" });
    return charge(sh.value, "signalhire");
  };
  if (!pipecornReady()) return lastLayer();
  const heldFree = await takeFreeReveal(companyId);
  const held = heldFree ? { ok: true, fromAllowance: 0, fromTopup: 0, parts: null as Parts | null } : await spend(companyId, estimate, actor);
  if (!held.ok) return out("no_credits", "", estimate, `This needs ${estimate} credits and you have ${(await walletOf(companyId, actor)).balance} left.`, (await walletOf(companyId, actor)).balance);
  const { first, last } = splitName(input);
  const job = await pipecornStart(kind, { first, last, domain: normDomain(input.domain || ""), company: input.company || "", linkedin: input.linkedin || "" });
  if (!job.id) {
    await giveBack(companyId, { freeReveal: heldFree, parts: held.parts, fromAllowance: held.fromAllowance, fromTopup: held.fromTopup }, actor);
    return job.error === "not enough to search" || signalhireReady() ? lastLayer() : out("error", "", 0, "The lookup service didn't respond. Try again in a minute; no credits used.", (await walletOf(companyId, actor)).balance);
  }
  const token = crypto.randomBytes(18).toString("hex");
  await RevealRecord.updateOne({ companyId, contactKey: key, kind }, { $set: { ...baseRecord(companyId, key, kind, input, actor, projectId), status: "pending", value: "", credits: heldFree ? 0 : estimate, fromAllowance: held.fromAllowance, fromTopup: held.fromTopup, parts: held.parts, freeReveal: heldFree, source: "pipecorn", token, providerId: job.id } }, { upsert: true });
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

export type RevealCompletion = { handled: boolean; companyId: string; projectId: string; kind: RevealKind; value: string; input: RevealInput };

async function settleProvider(token: string, kind: RevealKind, id: string): Promise<RevealCompletion> {
  const none: RevealCompletion = { handled: false, companyId: "", projectId: "", kind, value: "", input: {} };
  const res = await pipecornResult(id, kind);
  if (res.status === "pending" || res.status === "error") return none;
  const rec = await RevealRecord.findOne({ token, kind, status: "pending" }).lean<{ companyId: string; projectId: string; contactKey: string; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; name: string; title: string; company: string; domain: string; linkedin: string; actor?: string } | null>();
  if (!rec) return none;
  const input: RevealInput = { name: rec.name, title: rec.title, company: rec.company, domain: rec.domain, linkedin: rec.linkedin };
  if (res.status === "not_found") {
    const sh = await signalhireFind(kind, rec.linkedin);
    if (sh.value) { res.status = "found"; res.value = sh.value; res.detail = "signalhire"; }
  }
  if (res.status === "found") {
    const via = res.detail === "signalhire" ? "signalhire" : "pipecorn";
    const claimed = await RevealRecord.updateOne({ token, status: "pending" }, { $set: { status: "revealed", value: res.value, token: "", source: via } });
    if (claimed.modifiedCount !== 1) return none;
    await upsertContact({ ...input, ...(kind === "email" ? { email: res.value, emailStatus: via === "signalhire" ? "unknown" : res.detail || "unknown" } : { phone: res.value }), source: via });
    return { handled: true, companyId: rec.companyId, projectId: rec.projectId, kind, value: res.value, input };
  }
  const claimed = await RevealRecord.updateOne({ token, status: "pending" }, { $set: { status: "not_found", credits: 0, token: "" } });
  if (claimed.modifiedCount !== 1) return none;
  await giveBack(rec.companyId, rec, rec.actor || "");
  await ContactDirectory.updateOne({ key: rec.contactKey }, { $set: kind === "email" ? { emailNotFoundAt: new Date(), emailCheckedAt: new Date() } : { phoneNotFoundAt: new Date(), phoneCheckedAt: new Date() } });
  return { handled: true, companyId: rec.companyId, projectId: rec.projectId, kind, value: "", input };
}

export async function pollPendingPhones(): Promise<number> {
  await connectDB();
  if (!pipecornReady()) return 0;
  const pending = await RevealRecord.find({ status: "pending", source: "pipecorn", providerId: { $ne: "" }, token: { $ne: "" } })
    .sort({ updatedAt: 1 }).limit(120).select("token providerId kind").lean<Array<{ token: string; providerId: string; kind: RevealKind }>>();
  let done = 0;
  const one = async (p: { token: string; providerId: string; kind: RevealKind }) => {
    try {
      const res = await settleProvider(p.token, p.kind, p.providerId);
      if (!res.handled) return;
      done += 1;
      if (res.value && res.projectId) {
        const { saveRevealToWorkspace } = await import("@/lib/enterprise/reveal-store");
        await saveRevealToWorkspace(res.companyId, res.projectId, res.kind, res.input, res.value).catch(() => undefined);
      }
    } catch {}
  };
  for (let i = 0; i < pending.length; i += 12) await Promise.all(pending.slice(i, i + 12).map(one));
  return done;
}

export async function expirePendingPhones(): Promise<number> {
  await connectDB();
  const stale = await RevealRecord.find({ status: "pending", updatedAt: { $lt: new Date(Date.now() - PHONE_PENDING_TTL) } })
    .limit(50).lean<Array<{ _id: unknown; companyId: string; contactKey: string; fromAllowance: number; fromTopup: number; parts?: Parts | null; freeReveal?: boolean; actor?: string }>>();
  for (const r of stale) {
    const res = await RevealRecord.updateOne({ _id: r._id, status: "pending" }, { $set: { status: "refunded", credits: 0, token: "" } });
    if (res.modifiedCount === 1) await giveBack(r.companyId, r, r.actor || "");
  }
  return stale.length;
}
