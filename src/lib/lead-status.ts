// Normalizes a Smartlead reply category into a compact status used on the Lead
// Building rows, plus a rank so an account can surface the "best" status across
// its leads (Meeting > Interested > Info > Follow-up > Replied > negative).

export type LeadReplyStatus = { key: string; label: string; tone: "emerald" | "violet" | "sky" | "amber" | "slate" | "rose"; repliedAt?: string | null };

export function normalizeCategory(category: string): { key: string; label: string; tone: LeadReplyStatus["tone"] } {
  const c = (category || "").toLowerCase().trim();
  if (!c) return { key: "replied", label: "Replied", tone: "sky" };
  if (/not\s*-?\s*interest|uninterest/.test(c)) return { key: "not_interested", label: "Not Interested", tone: "rose" };
  if (/do\s*-?\s*not\s*-?\s*contact|dnc|unsubscrib/.test(c)) return { key: "dnc", label: "Do Not Contact", tone: "rose" };
  if (/bounce/.test(c)) return { key: "bounced", label: "Bounced", tone: "slate" };
  if (/out\s*-?\s*of\s*-?\s*office|ooo|auto.?repl/.test(c)) return { key: "ooo", label: "Out of Office", tone: "slate" };
  if (/meeting/.test(c)) return { key: "meeting", label: "Meeting", tone: "emerald" };
  if (/interest/.test(c)) return { key: "interested", label: "Interested", tone: "violet" };
  if (/info/.test(c)) return { key: "information", label: "Info Request", tone: "amber" };
  if (/follow/.test(c)) return { key: "followup", label: "Follow-up", tone: "amber" };
  if (/already|in\s*touch/.test(c)) return { key: "in_touch", label: "Already in Touch", tone: "slate" };
  return { key: "replied", label: category, tone: "sky" };
}

const RANK: Record<string, number> = {
  meeting: 6, interested: 5, information: 4, followup: 3, replied: 2, in_touch: 1,
  ooo: 0, bounced: 0, not_interested: 0, dnc: 0,
};

export function statusRank(key: string): number {
  return RANK[key] ?? 2;
}

// Picks the highest-ranked status from a set of categories (for account rollup).
export function bestStatus(categories: string[]): LeadReplyStatus | null {
  let best: LeadReplyStatus | null = null;
  let bestRank = -1;
  for (const cat of categories) {
    const s = normalizeCategory(cat);
    const r = statusRank(s.key);
    if (r > bestRank) { bestRank = r; best = s; }
  }
  return best;
}
