import type { Meeting } from "@/lib/subtrack/types";

export const HAPPENED = new Set(["done", "dealWon", "opportunity", "firstTransactionDone", "signupCompleted", "signupInitiated", "demoLinkShared"]);
export const RATE = { outbound: 1000, inbound: 500 } as const;
export type Kind = keyof typeof RATE;

export type IncentiveRule = { name: string; minMeetings: number };
export const INCENTIVE_RULES: Record<string, IncentiveRule> = {
  krishna: { name: "Krishna", minMeetings: 0 },
  sandeep: { name: "Sandeep", minMeetings: 0 },
  pranesh: { name: "Pranesh", minMeetings: 12 },
};

export const repKey = (rep: string) => String(rep || "").trim().split(/\s+/)[0].toLowerCase();
export const ruleFor = (rep: string): IncentiveRule | null => INCENTIVE_RULES[repKey(rep)] || null;
export const kindOf = (m: Pick<Meeting, "source">): Kind => (m.source === "coldCall" ? "outbound" : "inbound");
export const happened = (m: Pick<Meeting, "status">) => HAPPENED.has(m.status);

export type RepMonth = { rep: string; happened: number; eligible: boolean; rule: IncentiveRule | null; reason: string };

export function repMonth(rep: string, monthMeetings: Meeting[]): RepMonth {
  const rule = ruleFor(rep);
  const n = monthMeetings.filter((m) => m.rep === rep && happened(m)).length;
  if (!rule) return { rep, happened: n, eligible: false, rule, reason: "Not on the incentive plan" };
  if (n < rule.minMeetings) return { rep, happened: n, eligible: false, rule, reason: `Needs ${rule.minMeetings} meetings in the month (${n} so far)` };
  return { rep, happened: n, eligible: true, rule, reason: rule.minMeetings ? `Target of ${rule.minMeetings} meetings reached` : "On the incentive plan" };
}

export function payoutsFor(monthMeetings: Meeting[]): Map<string, number> {
  const reps = new Map<string, RepMonth>();
  const out = new Map<string, number>();
  for (const m of monthMeetings) {
    if (!reps.has(m.rep)) reps.set(m.rep, repMonth(m.rep, monthMeetings));
    out.set(m.id, reps.get(m.rep)!.eligible && happened(m) ? RATE[kindOf(m)] : 0);
  }
  return out;
}
