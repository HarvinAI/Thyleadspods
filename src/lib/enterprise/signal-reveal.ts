import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { isSerpApiConfigured, searchCompanyNews, searchCompanyNewsSerp, type NewsItem } from "@/lib/news-search";
import { normDomain } from "@/lib/enterprise/build-fields";
import { cleanCompanyName } from "@/lib/enterprise/normalize";
import { CREDIT_RATES, minTierFor } from "@/lib/enterprise/pricing";
import { canUse } from "@/lib/enterprise/free-plan";
import { refundCredits, spendExactly, walletOf } from "@/lib/enterprise/reveal";
import { shortMessage } from "@/lib/enterprise/wallet";

export const SIGNAL_CREDIT = CREDIT_RATES.signalMonitorMonth;
export const SIGNAL_TYPES = [
  { key: "hiring", label: "Hiring" },
  { key: "layoff", label: "Layoffs" },
  { key: "acquisition", label: "M&A" },
  { key: "funding", label: "Funding" },
  { key: "scaling", label: "Scaling & Expansion" },
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number]["key"];
export type CompanySignal = { type: SignalType; title: string; url: string; source: string; snippet: string; publishedAt: string };

const KEEP = new Set<string>(SIGNAL_TYPES.map((t) => t.key));
const TERMS = "funding OR raises OR investment OR acquires OR acquisition OR merger OR layoffs OR \"job cuts\" OR hiring OR appoints OR expansion OR expands OR launches";
const REFRESH_MS = 24 * 3_600_000;
const KEEP_SIGNALS = 40;
const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

const SignalRevealSchema = new Schema({
  companyId: { type: String, required: true },
  domain: { type: String, required: true },
  name: { type: String, default: "" },
  status: { type: String, enum: ["revealed", "none"], default: "revealed" },
  signals: { type: [Schema.Types.Mixed], default: [] },
  credits: { type: Number, default: 0 },
  actor: { type: String, default: "", lowercase: true },
  revealedAt: { type: Date, default: Date.now },
}, { timestamps: true });
SignalRevealSchema.index({ companyId: 1, domain: 1 }, { unique: true });

export const SignalReveal = (mongoose.models.SignalReveal as mongoose.Model<mongoose.InferSchemaType<typeof SignalRevealSchema>>)
  || mongoose.model("SignalReveal", SignalRevealSchema);

const SignalMonitorSchema = new Schema({
  companyId: { type: String, required: true },
  domain: { type: String, required: true },
  name: { type: String, default: "" },
  active: { type: Boolean, default: true },
  paidPeriod: { type: String, default: "" },
  credits: { type: Number, default: 0 },
  startedBy: { type: String, default: "", lowercase: true },
  startedAt: { type: Date, default: Date.now },
  stoppedAt: { type: Date, default: null },
  stopReason: { type: String, default: "" },
  checkedAt: { type: Date, default: null },
}, { timestamps: true });
SignalMonitorSchema.index({ companyId: 1, domain: 1 }, { unique: true });
SignalMonitorSchema.index({ active: 1, paidPeriod: 1 });
SignalMonitorSchema.index({ active: 1, checkedAt: 1 });

export const SignalMonitor = (mongoose.models.SignalMonitor as mongoose.Model<mongoose.InferSchemaType<typeof SignalMonitorSchema>>)
  || mongoose.model("SignalMonitor", SignalMonitorSchema);

type Doc = { domain: string; name: string; status: "revealed" | "none"; signals: CompanySignal[]; credits: number; revealedAt: Date };
type MonitorDoc = { companyId: string; domain: string; name: string; active: boolean; paidPeriod: string; stopReason?: string; checkedAt?: Date | null; startedBy?: string };
export type Monitoring = { active: boolean; renewsOn: string; stopReason: string };

function nextRenewal(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}

function monitoringOf(m: MonitorDoc | null | undefined): Monitoring {
  return { active: !!m?.active, renewsOn: m?.active ? nextRenewal() : "", stopReason: m?.stopReason || "" };
}

export function signalOut(d: Doc | null, m?: MonitorDoc | null, domain = "") {
  return {
    domain: d?.domain || m?.domain || domain, name: d?.name || m?.name || "",
    status: d ? d.status : "none" as const, signals: d?.signals || [],
    revealedAt: d ? new Date(d.revealedAt).toISOString() : "",
    monitoring: monitoringOf(m),
  };
}

export async function revealedSignals(companyId: string, domains: string[]) {
  await connectDB();
  const list = Array.from(new Set(domains.map((d) => normDomain(d)).filter(Boolean))).slice(0, 500);
  if (!list.length) return [];
  const [rows, mons] = await Promise.all([
    SignalReveal.find({ companyId, domain: { $in: list } }).lean<Doc[]>(),
    SignalMonitor.find({ companyId, domain: { $in: list } }).lean<MonitorDoc[]>(),
  ]);
  const byDomain = new Map(rows.map((r) => [r.domain, r]));
  const monBy = new Map(mons.map((m) => [m.domain, m]));
  return list.filter((d) => byDomain.has(d) || monBy.has(d)).map((d) => signalOut(byDomain.get(d) || null, monBy.get(d) || null, d));
}

function toSignal(n: NewsItem): CompanySignal | null {
  if (!KEEP.has(n.category)) return null;
  return { type: n.category as SignalType, title: n.title, url: n.url, source: n.source, snippet: n.snippet, publishedAt: n.publishedAt };
}

export type SignalResult = {
  ok: boolean; status: "revealed" | "none" | "no_credits" | "error"; signals: CompanySignal[]; credits: number; balance: number; message: string;
  revealedAt?: string; monitoring: Monitoring;
};

async function fetchSignals(name: string, domain: string): Promise<CompanySignal[] | null> {
  try {
    const [targeted, general] = await Promise.all([
      searchCompanyNewsSerp(name, domain, { days: 60, maxResults: 20, terms: TERMS }),
      searchCompanyNews(name, domain, { days: 60, maxResults: 20 }),
    ]);
    const seen = new Set<string>();
    return [...targeted, ...general].filter((n) => (seen.has(n.url) ? false : (seen.add(n.url), true)))
      .map(toSignal).filter((x): x is CompanySignal => !!x);
  } catch {
    return null;
  }
}

const byDate = (a: CompanySignal, b: CompanySignal) => (Date.parse(b.publishedAt || "") || 0) - (Date.parse(a.publishedAt || "") || 0);

async function refreshOne(companyId: string, domain: string, name: string): Promise<Doc | null> {
  const found = await fetchSignals(name, domain);
  const now = new Date();
  await SignalMonitor.updateOne({ companyId, domain }, { $set: { checkedAt: now } });
  if (!found) return SignalReveal.findOne({ companyId, domain }).lean<Doc | null>();
  const prior = await SignalReveal.findOne({ companyId, domain }).lean<Doc | null>();
  const seen = new Set<string>();
  const merged = [...found, ...(prior?.signals || [])].filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true))).sort(byDate).slice(0, KEEP_SIGNALS);
  await SignalReveal.updateOne({ companyId, domain }, { $set: { name, status: merged.length ? "revealed" : "none", signals: merged, revealedAt: now } }, { upsert: true });
  return SignalReveal.findOne({ companyId, domain }).lean<Doc | null>();
}

export async function startMonitoring(opts: { companyId: string; actor: string; domain: string; name: string }): Promise<SignalResult> {
  await connectDB();
  const domain = normDomain(opts.domain || "");
  const name = cleanCompanyName(opts.name || "") || domain;
  const wallet = await walletOf(opts.companyId, opts.actor);
  const fail = (status: "no_credits" | "error", message: string, balance: number, credits = 0): SignalResult =>
    ({ ok: false, status, signals: [], credits, balance, message, monitoring: { active: false, renewsOn: "", stopReason: "" } });
  if (!domain) return fail("error", "Signal monitoring needs the company's website domain.", wallet.balance);
  if (!(await canUse(opts.companyId, "signals"))) return fail("error", `Signals are included from the ${minTierFor("signals").name} plan. Upgrade your plan to monitor companies.`, wallet.balance);
  if (!isSerpApiConfigured()) return fail("error", "Signals aren't available on this server right now. No credits used.", wallet.balance);
  const period = monthKey();
  const prior = await SignalMonitor.findOne({ companyId: opts.companyId, domain }).lean<MonitorDoc | null>();
  let credits = 0;
  if (prior?.paidPeriod === period) {
    if (!prior.active) await SignalMonitor.updateOne({ companyId: opts.companyId, domain }, { $set: { active: true, stoppedAt: null, stopReason: "", startedBy: opts.actor } });
  } else {
    if (wallet.balance < SIGNAL_CREDIT) return fail("no_credits", shortMessage(wallet, SIGNAL_CREDIT, "Monitoring a company each month"), wallet.balance, SIGNAL_CREDIT);
    const paid = await spendExactly(opts.companyId, SIGNAL_CREDIT, opts.actor, { feature: "Signals", action: "Company monitoring", description: domain });
    if (!paid.ok) return fail("no_credits", `Monitoring a company costs ${SIGNAL_CREDIT} credits per month and you don't have enough left.`, (await walletOf(opts.companyId, opts.actor)).balance, SIGNAL_CREDIT);
    const res = await SignalMonitor.updateOne(
      { companyId: opts.companyId, domain, paidPeriod: { $ne: period } },
      { $set: { name, active: true, paidPeriod: period, startedBy: opts.actor, startedAt: new Date(), stoppedAt: null, stopReason: "" }, $inc: { credits: SIGNAL_CREDIT } },
      { upsert: true },
    ).catch(() => ({ modifiedCount: 0, upsertedCount: 0 }));
    if ((res.modifiedCount || 0) + (res.upsertedCount || 0) === 0) {
      await refundCredits(opts.companyId, paid.fromAllowance, paid.fromTopup, opts.actor, paid.parts);
      await SignalMonitor.updateOne({ companyId: opts.companyId, domain }, { $set: { active: true, stoppedAt: null, stopReason: "" } });
    } else credits = SIGNAL_CREDIT;
  }
  const doc = await refreshOne(opts.companyId, domain, name);
  const mon = await SignalMonitor.findOne({ companyId: opts.companyId, domain }).lean<MonitorDoc | null>();
  const out = signalOut(doc, mon, domain);
  return {
    ok: true, status: out.status, signals: out.signals, credits, balance: (await walletOf(opts.companyId, opts.actor)).balance,
    message: out.signals.length ? "" : "No hiring, layoff, M&A, funding or expansion news yet. Harvin checks this company every day while monitoring is on.",
    revealedAt: out.revealedAt || undefined, monitoring: out.monitoring,
  };
}

export async function stopMonitoring(opts: { companyId: string; domain: string; actor?: string }): Promise<SignalResult> {
  await connectDB();
  const domain = normDomain(opts.domain || "");
  await SignalMonitor.updateOne({ companyId: opts.companyId, domain, active: true }, { $set: { active: false, stoppedAt: new Date(), stopReason: "stopped" } });
  const [doc, mon] = await Promise.all([
    SignalReveal.findOne({ companyId: opts.companyId, domain }).lean<Doc | null>(),
    SignalMonitor.findOne({ companyId: opts.companyId, domain }).lean<MonitorDoc | null>(),
  ]);
  const out = signalOut(doc, mon, domain);
  return { ok: true, status: out.status, signals: out.signals, credits: 0, balance: (await walletOf(opts.companyId, opts.actor || "")).balance, message: "Monitoring stopped. No more monthly charges; the signals found so far stay here.", revealedAt: out.revealedAt || undefined, monitoring: out.monitoring };
}

export async function renewMonitors(limit = 200): Promise<number> {
  await connectDB();
  const period = monthKey();
  const due = await SignalMonitor.find({ active: true, paidPeriod: { $ne: period } }).limit(limit).lean<MonitorDoc[]>();
  let renewed = 0;
  for (const m of due) {
    if (!(await canUse(m.companyId, "signals"))) {
      await SignalMonitor.updateOne({ companyId: m.companyId, domain: m.domain, active: true }, { $set: { active: false, stoppedAt: new Date(), stopReason: "plan" } });
      continue;
    }
    const paid = await spendExactly(m.companyId, SIGNAL_CREDIT, m.startedBy || "", { feature: "Signals", action: "Monthly monitoring", description: m.domain });
    if (!paid.ok) {
      await SignalMonitor.updateOne({ companyId: m.companyId, domain: m.domain, active: true, paidPeriod: m.paidPeriod }, { $set: { active: false, stoppedAt: new Date(), stopReason: "no_credits" } });
      continue;
    }
    const res = await SignalMonitor.updateOne({ companyId: m.companyId, domain: m.domain, active: true, paidPeriod: m.paidPeriod }, { $set: { paidPeriod: period }, $inc: { credits: SIGNAL_CREDIT } });
    if (res.modifiedCount === 1) renewed += 1;
    else await refundCredits(m.companyId, paid.fromAllowance, paid.fromTopup, m.startedBy || "", paid.parts);
  }
  return renewed;
}

export async function refreshMonitors(limit = 25): Promise<number> {
  await connectDB();
  if (!isSerpApiConfigured()) return 0;
  const period = monthKey();
  const due = await SignalMonitor.find({ active: true, paidPeriod: period, $or: [{ checkedAt: null }, { checkedAt: { $lt: new Date(Date.now() - REFRESH_MS) } }] })
    .sort({ checkedAt: 1 }).limit(limit).lean<MonitorDoc[]>();
  for (const m of due) await refreshOne(m.companyId, m.domain, m.name || m.domain).catch(() => null);
  return due.length;
}

let started = false;
export function startSignalMonitor() {
  if (started) return;
  started = true;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try { await renewMonitors(); await refreshMonitors(); } catch {} finally { busy = false; }
  };
  setTimeout(() => { void run(); }, 90_000);
  setInterval(() => { void run(); }, 10 * 60_000);
}
