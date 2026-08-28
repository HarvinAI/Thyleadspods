/**
 * Who is on which board, and what they are measured on.
 *
 * Two squads doing different jobs, so one ranking would be meaningless: the people
 * converting a positive reply into a meeting that happened, and the people keeping each
 * client's pipeline and data current. Ranking a data updater against a closer would say
 * nothing about either.
 *
 * Kept as data in one file rather than spread through the query, because the membership
 * changes when somebody joins or moves and nothing else should have to.
 *
 * `aliases` exist because meeting rows carry a typed display name, not an email —
 * "Manshi Kaverappa" in one place and "Manshi" in another — and a name that does not match
 * silently scores zero rather than erroring, which is the worst way for this to be wrong.
 */

export type SquadKey = "meetings" | "pipeline";

export type SquadMember = {
  email: string;
  name: string;
  /** Every spelling this person's work is filed under. Matched case-insensitively. */
  aliases: string[];
};

export type Squad = {
  key: SquadKey;
  label: string;
  /** What this squad is actually judged on, in their own terms. */
  blurb: string;
  /** The column the ranking is built on. */
  metric: string;
  metricLabel: string;
  members: SquadMember[];
};

export const SQUADS: Squad[] = [
  {
    key: "meetings",
    label: "Meetings",
    blurb: "Turning a positive reply into a meeting that actually happened.",
    metric: "happened",
    metricLabel: "Meetings happened",
    members: [
      { email: "kunal@thyleads.com", name: "Kunal", aliases: ["Kunal"] },
      { email: "manshi@thyleads.com", name: "Manshi Kaverappa", aliases: ["Manshi Kaverappa", "Manshi"] },
      { email: "krishna@thyleads.com", name: "Krishna", aliases: ["Krishna"] },
      { email: "sandeep@thyleads.com", name: "Sandeep", aliases: ["Sandeep"] },
      { email: "pranesh@thyleads.com", name: "Pranesh", aliases: ["Pranesh"] },
      { email: "viswas@thyleads.com", name: "Viswas Reddy", aliases: ["Viswas Reddy", "Viswas"] },
    ],
  },
  {
    key: "pipeline",
    label: "Pipeline & Data",
    blurb: "Keeping every client's pipeline and records up to date.",
    metric: "changes",
    metricLabel: "Records touched",
    members: [
      { email: "naman@thyleads.com", name: "Naman", aliases: ["Naman"] },
      { email: "mridul@thyleads.com", name: "Mridul", aliases: ["Mridul"] },
    ],
  },
];

export function squadFor(key: string): Squad | undefined {
  return SQUADS.find((s) => s.key === key);
}

/** Every alias on a squad, lowercased, pointing back at the member's email. */
export function aliasIndex(squad: Squad): Map<string, string> {
  const m = new Map<string, string>();
  for (const member of squad.members) {
    for (const a of [member.name, ...member.aliases]) {
      const k = a.trim().toLowerCase();
      if (k) m.set(k, member.email);
    }
  }
  return m;
}
