import mongoose, { Schema } from "mongoose";
import { connectDB } from "@/lib/mongodb";
import { isSerpApiConfigured, searchCompanyNews, searchCompanyNewsSerp, type NewsItem } from "@/lib/news-search";
import { normDomain } from "@/lib/enterprise/build-fields";
import { cleanCompanyName } from "@/lib/enterprise/normalize";
import { spendUpTo, walletOf } from "@/lib/enterprise/reveal";

export const SIGNAL_CREDIT = 1;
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
const FRESH_MS = 30 * 86_400_000;
const NONE_FRESH_MS = 3 * 86_400_000;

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

type Doc = { domain: string; name: string; status: "revealed" | "none"; signals: CompanySignal[]; credits: number; revealedAt: Date };

export function signalOut(d: Doc) {
  return { domain: d.domain, name: d.name, status: d.status, signals: d.signals || [], revealedAt: new Date(d.revealedAt).toISOString() };
}

export async function revealedSignals(companyId: string, domains: string[]) {
  await connectDB();
  const list = Array.from(new Set(domains.map((d) => normDomain(d)).filter(Boolean))).slice(0, 500);
  if (!list.length) return [];
  const rows = await SignalReveal.find({ companyId, domain: { $in: list } }).lean<Doc[]>();
  return rows.map(signalOut);
}

function toSignal(n: NewsItem): CompanySignal | null {
  if (!KEEP.has(n.category)) return null;
  return { type: n.category as SignalType, title: n.title, url: n.url, source: n.source, snippet: n.snippet, publishedAt: n.publishedAt };
}

export type SignalRevealResult = {
  ok: boolean; status: "revealed" | "none" | "no_credits" | "error"; signals: CompanySignal[]; credits: number; balance: number; message: string; revealedAt?: string;
};

export async function revealSignals(opts: { companyId: string; actor: string; domain: string; name: string }): Promise<SignalRevealResult> {
  await connectDB();
  const domain = normDomain(opts.domain || "");
  const name = cleanCompanyName(opts.name || "") || domain;
  const wallet = await walletOf(opts.companyId);
  const out = (status: SignalRevealResult["status"], signals: CompanySignal[], credits: number, message: string, balance: number, at?: Date): SignalRevealResult =>
    ({ ok: status === "revealed" || status === "none", status, signals, credits, balance, message, revealedAt: at ? at.toISOString() : undefined });
  if (!domain && !name) return out("error", [], 0, "This company needs a name or a domain.", wallet.balance);

  const prior = domain ? await SignalReveal.findOne({ companyId: opts.companyId, domain }).lean<Doc | null>() : null;
  if (prior && Date.now() - new Date(prior.revealedAt).getTime() < (prior.status === "none" ? NONE_FRESH_MS : FRESH_MS)) return out(prior.status, prior.signals || [], 0, "Revealed recently.", wallet.balance, prior.revealedAt);
  if (!isSerpApiConfigured()) return out("error", [], 0, "Signals aren't available on this server right now.", wallet.balance);
  if (wallet.balance < SIGNAL_CREDIT) return out("no_credits", [], SIGNAL_CREDIT, `This needs ${SIGNAL_CREDIT} credit and your team has ${wallet.balance} left.`, wallet.balance);

  let news: NewsItem[] = [];
  try {
    const [targeted, general] = await Promise.all([
      searchCompanyNewsSerp(name, domain, { days: 60, maxResults: 20, terms: TERMS }),
      searchCompanyNews(name, domain, { days: 60, maxResults: 20 }),
    ]);
    const seen = new Set<string>();
    news = [...targeted, ...general].filter((n) => (seen.has(n.url) ? false : (seen.add(n.url), true)));
  } catch {
    return out("error", [], 0, "Couldn't reach the news service. Try again in a minute; no credits used.", wallet.balance);
  }
  const signals = news.map(toSignal).filter((s): s is CompanySignal => !!s)
    .sort((a, b) => (Date.parse(b.publishedAt || "") || 0) - (Date.parse(a.publishedAt || "") || 0)).slice(0, 12);
  const now = new Date();
  if (signals.length === 0) {
    if (domain) await SignalReveal.updateOne({ companyId: opts.companyId, domain }, { $set: { name, status: "none", signals: [], credits: 0, actor: opts.actor, revealedAt: now } }, { upsert: true });
    return out("none", [], 0, "No hiring, layoff, M&A, funding or expansion news in the last 60 days. No credits used.", wallet.balance, now);
  }
  const paid = await spendUpTo(opts.companyId, SIGNAL_CREDIT);
  if (domain) await SignalReveal.updateOne({ companyId: opts.companyId, domain }, { $set: { name, status: "revealed", signals, credits: paid, actor: opts.actor, revealedAt: now } }, { upsert: true });
  return out("revealed", signals, paid, "", (await walletOf(opts.companyId)).balance, now);
}
