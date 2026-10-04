import { SIGNALS, SCORE_BANDS, INDEPENDENCE_DECAY, EVIDENCE_FLOOR, type TaxonomySignal } from "@/lib/accounts-finder-signals";

export type Scored = {
  score: number;
  band: string;
  matched: Array<{ signal: string; term: string; weight: number }>;
  groups: number;
  floorApplied: boolean;
};

type Hit = { signal: TaxonomySignal; term: string; raw: number };

const clamp = (n: number) => Math.max(0, Math.min(100, n));

function bandFor(score: number): string {
  for (const b of SCORE_BANDS) if (score >= b.min && score <= b.max) return b.label;
  return SCORE_BANDS[SCORE_BANDS.length - 1].label;
}

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SOMEONE_ELSE = [
  "helps?", "helping", "helped",
  "serves?", "serving", "powers?", "powering",
  "trusted by", "used by", "loved by", "chosen by",
  "platform for", "software for", "solution for", "tools? for", "saas for",
  "partners? with", "partnered with", "works? with", "working with",
  "our (?:customers|clients|users|partners|merchants|brands)",
  "(?:customers|clients|brands|merchants) include",
].join("|");

function describesSomeoneElse(body: string, term: string): boolean {
  const re = new RegExp(`\\b(?:${SOMEONE_ELSE})\\b[^.!?]{0,40}?(^|[^a-z0-9])${escape(term)}([^a-z0-9]|$)`, "i");
  return re.test(body);
}

function collect(prefix: string, body: string, prominent: string): Hit[] {
  const hits: Hit[] = [];
  for (const signal of SIGNALS) {
    if (!signal.family.startsWith(prefix)) continue;
    for (const term of signal.terms) {
      if (term.length < 3) continue;
      const re = new RegExp(`(^|[^a-z0-9])${escape(term)}([^a-z0-9]|$)`, "i");
      if (!re.test(body)) continue;
      if (signal.weight > 0 && describesSomeoneElse(body, term)) continue;
      const context = re.test(prominent) ? 1.2 : 1.0;
      hits.push({ signal, term, raw: signal.weight * context });
    }
  }
  return hits;
}

function discount(hits: Hit[]): Array<Hit & { weight: number }> {
  const groups = new Map<string, Hit[]>();
  for (const h of hits) {
    const key = h.signal.group || h.signal.canonical;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(h);
  }
  const out: Array<Hit & { weight: number }> = [];
  for (const items of groups.values()) {
    const ranked = items.slice().sort((a, b) => Math.abs(b.raw) - Math.abs(a.raw));
    ranked.forEach((h, i) => out.push({ ...h, weight: h.raw / (1 + INDEPENDENCE_DECAY * i) }));
  }
  return out;
}

function score(prefix: string, body: string, prominent: string): Scored {
  const weighted = discount(collect(prefix, body, prominent));
  const positive = weighted.filter((w) => w.weight > 0);
  const negative = weighted.filter((w) => w.weight < 0);

  const positiveTotal = positive.reduce((a, w) => a + w.weight, 0);
  const negativeTotal = negative.reduce((a, w) => a - w.weight, 0);
  let final = clamp(positiveTotal - negativeTotal);

  const groups = new Set(positive.map((w) => w.signal.group || w.signal.canonical));
  let floorApplied = false;
  if (final >= EVIDENCE_FLOOR.minBandScore) {
    const hasStrong = positive.some((w) => EVIDENCE_FLOOR.requiresStrength.includes(w.signal.strength));
    if (!hasStrong || groups.size < EVIDENCE_FLOOR.minIndependentGroups) {
      final = EVIDENCE_FLOOR.minBandScore - 1;
      floorApplied = true;
    }
  }

  return {
    score: Math.round(final * 10) / 10,
    band: bandFor(final),
    matched: positive
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 8)
      .map((w) => ({ signal: w.signal.canonical, term: w.term, weight: Math.round(w.weight * 10) / 10 })),
    groups: groups.size,
    floorApplied,
  };
}

export const scoreD2C = (body: string, prominent = "") => score("S", body.toLowerCase(), prominent.toLowerCase());

export const scoreRelevance = (body: string, prominent = "") => score("C", body.toLowerCase(), prominent.toLowerCase());
