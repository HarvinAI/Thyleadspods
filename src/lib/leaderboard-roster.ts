
export type SquadKey = "meetings" | "pipeline";

export type SquadMember = {
  email: string;
  name: string;
  aliases: string[];
};

export type Squad = {
  key: SquadKey;
  label: string;
  blurb: string;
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
