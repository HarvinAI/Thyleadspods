import { SIGNALS, SCORE_BANDS, INDEPENDENCE_DECAY, EVIDENCE_FLOOR, type TaxonomySignal } from "@/lib/accounts-finder-signals";

/**
 * The crawler's scoring model, over a single rendered page.
 *
 * Two scores that share the mechanics and no state: how much this looks like a consumer
 * company, and how much it looks like a company that needs engagement software. Keeping
 * them apart is what lets a meditation app be a poor D2C match and an excellent prospect
 * at the same time — a distinction counting carts cannot make.
 *
 * Simplified honestly where a single page cannot supply what the full pipeline has. The
 * crawler derives a context factor from page type and a source quality from where a page
 * came from, across a whole crawl; here there is one page, fetched from the live site, so
 * both are 1 — except a term in the title or description, which is the company describing
 * itself and counts for more.
 */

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

/**
 * Whether the page is describing somebody else.
 *
 * The crawler's entity-subject rule, which is the single most valuable thing in its
 * scoring: "Do not treat 'Our platform helps D2C brands…' as evidence that the company
 * itself is D2C." Without it a vendor selling TO consumer brands reads as a consumer
 * brand, which is the same mistake that had this finder recommending marketing agencies.
 *
 * Their version infers the grammatical subject properly. This one looks for the framings
 * that put a term in somebody else's mouth, close enough in front of it to govern it.
 */
const SOMEONE_ELSE = [
  // Kept to framings that only make sense about a third party. "Built for", "designed
  // for" and "enables" were in this list and are things a company says about its own
  // product — a streaming service "designed for binge-watching" lost real evidence to it.
  "helps?", "helping", "helped",
  "serves?", "serving", "powers?", "powering",
  "trusted by", "used by", "loved by", "chosen by",
  "platform for", "software for", "solution for", "tools? for", "saas for",
  "partners? with", "partnered with", "works? with", "working with",
  "our (?:customers|clients|users|partners|merchants|brands)",
  "(?:customers|clients|brands|merchants) include",
].join("|");

function describesSomeoneElse(body: string, term: string): boolean {
  // Up to forty characters of slack, and never across a sentence boundary — "we help D2C
  // brands" governs the term, "we sell skincare. D2C brands are growing" does not.
  // Word-bounded, or "powered by" matches "powers" and a company describing its own
  // product — "recommendations powered by behavioral targeting" — loses that evidence.
  const re = new RegExp(`\\b(?:${SOMEONE_ELSE})\\b[^.!?]{0,40}?(^|[^a-z0-9])${escape(term)}([^a-z0-9]|$)`, "i");
  return re.test(body);
}

/**
 * Find every taxonomy term the page uses about itself.
 *
 * Whole-phrase, whole-word: "tea" must not match "steam", and the same mistake with "art"
 * inside "cart" is what made an earlier fit score meaningless.
 */
function collect(prefix: string, body: string, prominent: string): Hit[] {
  const hits: Hit[] = [];
  for (const signal of SIGNALS) {
    if (!signal.family.startsWith(prefix)) continue;
    for (const term of signal.terms) {
      if (term.length < 3) continue;
      const re = new RegExp(`(^|[^a-z0-9])${escape(term)}([^a-z0-9]|$)`, "i");
      if (!re.test(body)) continue;
      // Positive evidence only counts for the company itself. Negative evidence is left
      // alone: "we do not sell wholesale" is still the company talking about itself.
      if (signal.weight > 0 && describesSomeoneElse(body, term)) continue;
      // A term in the title or meta description is the company's own summary of itself.
      const context = re.test(prominent) ? 1.2 : 1.0;
      hits.push({ signal, term, raw: signal.weight * context });
    }
  }
  return hits;
}

/**
 * Discount correlated evidence: within one group the strongest counts fully, the second
 * at half, the third at a third. Otherwise a taxonomy listing twelve words for the same
 * idea scores a page twelve times for saying one thing.
 */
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

  // Negative evidence subtracts, it never vetoes — a manufacturer selling its own brand
  // direct is still D2C, and the crawler's rules are explicit that this must not zero out.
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

/** How much this page looks like a consumer company selling direct. */
export const scoreD2C = (body: string, prominent = "") => score("S", body.toLowerCase(), prominent.toLowerCase());

/** How much this company looks like one that needs engagement software. */
export const scoreRelevance = (body: string, prominent = "") => score("C", body.toLowerCase(), prominent.toLowerCase());
