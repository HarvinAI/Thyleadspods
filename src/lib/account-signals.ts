import type { NewsItem, NewsCategory } from "./news-search";

// Buyer-intent signals derived from company news (SerpAPI). Each account gets a
// structured signal set + a single signalScore. Extraction (expensive, runs on
// news refresh) is separate from scoring (cheap), so changing a client's weights
// re-scores from stored signals with no API calls.

export type SignalKey = "funding" | "hiring" | "bulkHiring" | "expansion" | "firing";

export const SIGNAL_KEYS: SignalKey[] = ["funding", "hiring", "bulkHiring", "expansion", "firing"];

export const SIGNAL_LABELS: Record<SignalKey, string> = {
  funding: "Funding",
  hiring: "Hiring",
  bulkHiring: "Bulk Hiring",
  expansion: "Expansion",
  firing: "Layoffs",
};

export type SignalDetail = {
  detected: boolean;
  strength: number;        // 0..1 (recency + volume)
  recencyDays: number | null;
  count: number;
  evidence: string[];      // up to 3 headlines
};

export type AccountSignalSet = Record<SignalKey, SignalDetail>;

// Weights are per-client and editable any time. Positive = attractive; a
// negative weight (e.g. firing for some clients) pushes the account down.
export type SignalWeights = Record<SignalKey, number>;

export const DEFAULT_SIGNAL_WEIGHTS: SignalWeights = {
  funding: 30,
  hiring: 20,
  bulkHiring: 25,
  expansion: 15,
  firing: -10,
};

export function mergeWeights(partial: Partial<SignalWeights> | null | undefined): SignalWeights {
  const w = { ...DEFAULT_SIGNAL_WEIGHTS };
  if (partial) {
    for (const k of SIGNAL_KEYS) {
      const v = (partial as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) w[k] = v;
    }
  }
  return w;
}

function categoryToSignal(cat: NewsCategory): SignalKey | null {
  switch (cat) {
    case "funding": return "funding";
    case "hiring": return "hiring";
    case "scaling": return "expansion";
    case "acquisition": return "expansion";
    case "layoff": return "firing";
    default: return null;
  }
}

const BULK_HIRING_RE = /\b(\d{2,4}\+?\s*(?:new\s*)?(?:jobs|roles|positions|openings|hires|engineers|employees|people)|mass hiring|hiring spree|scaling\s+(?:its|their|the)?\s*team|doubl\w*\s+(?:its|their)?\s*(?:team|headcount|workforce|staff)|hundreds of (?:jobs|roles|hires)|aggressive(?:ly)? hiring)\b/i;

function daysAgo(iso: string): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 86_400_000));
}

// Half-life ~30 days: a fresh signal is worth ~2x one a month old.
function recencyFactor(days: number | null): number {
  if (days == null) return 0.5;
  return Math.pow(0.5, days / 30);
}

function emptyDetail(): SignalDetail {
  return { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] };
}

export function emptySignals(): AccountSignalSet {
  return {
    funding: emptyDetail(),
    hiring: emptyDetail(),
    bulkHiring: emptyDetail(),
    expansion: emptyDetail(),
    firing: emptyDetail(),
  };
}

export function extractSignalsFromNews(items: NewsItem[] | null | undefined): AccountSignalSet {
  const sig = emptySignals();
  for (const it of items || []) {
    const text = `${it.title || ""} ${it.snippet || ""}`;
    const targets: SignalKey[] = [];
    const primary = categoryToSignal(it.category);
    if (primary) targets.push(primary);
    if ((primary === "hiring" || /\bhir(e|ing)|recruit|job|role|position|talent\b/i.test(text)) && BULK_HIRING_RE.test(text)) {
      targets.push("bulkHiring");
      if (!targets.includes("hiring")) targets.push("hiring");
    }
    for (const k of targets) {
      const d = sig[k];
      d.detected = true;
      d.count += 1;
      const days = daysAgo(it.publishedAt);
      if (days != null && (d.recencyDays == null || days < d.recencyDays)) d.recencyDays = days;
      if (d.evidence.length < 3 && it.title) d.evidence.push(it.title);
    }
  }
  for (const k of SIGNAL_KEYS) {
    const d = sig[k];
    if (!d.detected) continue;
    const rf = recencyFactor(d.recencyDays);
    const volume = Math.min(1, d.count / 3); // 3+ articles saturates
    d.strength = Math.round(Math.max(0, Math.min(1, 0.4 + 0.6 * (0.5 * volume + 0.5 * rf))) * 100) / 100;
  }
  return sig;
}

// 0..100. Normalized against the sum of POSITIVE weights so a perfect account
// (every positively-weighted signal at full strength) ≈ 100. Negative weights
// (e.g. layoffs) subtract, and the result is clamped to 0.
export function computeSignalScore(signals: AccountSignalSet | null | undefined, weights: SignalWeights): number {
  if (!signals) return 0;
  let raw = 0;
  let maxPos = 0;
  for (const k of SIGNAL_KEYS) {
    const w = weights[k] ?? 0;
    if (w > 0) maxPos += w;
    if (signals[k]?.detected) raw += w * (signals[k]?.strength || 0);
  }
  if (maxPos <= 0) return 0;
  return Math.round(Math.max(0, Math.min(100, (raw / maxPos) * 100)));
}

// Which signals are "present" (for badges/filtering).
export function activeSignals(signals: AccountSignalSet | null | undefined): SignalKey[] {
  if (!signals) return [];
  return SIGNAL_KEYS.filter((k) => signals[k]?.detected);
}

// Accurate extraction: hand the news to Claude Haiku, which reports signals ONLY
// for the target company (keyword rules can't tell that news about another firm
// in the same article isn't about this account). Returns null if Claude is
// unavailable/errors → caller falls back to extractSignalsFromNews. An empty (no
// news) set is returned as emptySignals() so the account is still marked scored.
export async function extractSignalsViaClaude(
  company: string,
  domain: string,
  items: NewsItem[] | null | undefined,
): Promise<AccountSignalSet | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const news = (items || [])
    .slice(0, 8)
    .map((it) => `- ${it.title || ""} :: ${(it.snippet || "").slice(0, 200)}`)
    .join("\n")
    .trim()
    .slice(0, 2500);
  if (!news) return emptySignals();
  const system = "You extract buyer-intent signals about ONE specific company from news snippets. CRITICAL: only report a signal as present if the news is clearly about THAT exact company — ignore signals that belong to other companies mentioned. Return ONLY minified JSON, no prose.";
  const user = `Company: "${company}" (${domain})\n\nNEWS:\n${news}\n\nFor each signal in the last ~90 days FOR THIS COMPANY ONLY return JSON:\n{"funding":{"present":bool,"strength":0..1,"evidence":"<=12 word quote"},"hiring":{"present":bool,"strength":0..1,"evidence":""},"bulkHiring":{"present":bool,"strength":0..1,"evidence":""},"expansion":{"present":bool,"strength":0..1,"evidence":""},"firing":{"present":bool,"strength":0..1,"evidence":""}}\nDefinitions: funding=raised money/investment; hiring=actively hiring/new roles; bulkHiring=hiring many (10+) roles at once; expansion=new market/office/product launch/M&A; firing=layoffs/workforce cuts. If the news does not specifically concern ${company}, set every present=false.`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "claude-haiku-4-5-20251001", max_tokens: 400, system, messages: [{ role: "user", content: user }] }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    const txt = (data.content?.[0]?.text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const j = JSON.parse(txt) as Record<string, { present?: boolean; strength?: number; evidence?: string }>;
    const sig = emptySignals();
    for (const k of SIGNAL_KEYS) {
      const s = j[k];
      if (s?.present) {
        sig[k] = {
          detected: true,
          strength: Math.max(0.3, Math.min(1, Number(s.strength) || 0.6)),
          recencyDays: null,
          count: 1,
          evidence: s.evidence ? [String(s.evidence).slice(0, 120)] : [],
        };
      }
    }
    return sig;
  } catch {
    return null;
  }
}
