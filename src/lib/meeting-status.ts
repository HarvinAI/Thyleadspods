// Post-meeting outcome statuses an org member can set on a meeting assigned to them.
// "closed" (in the dashboard) counts meetings marked done — i.e. the meeting happened.
export const MEETING_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "scheduled", label: "Scheduled" },
  { value: "done", label: "Meeting Done" },
  { value: "pipeline", label: "Pipeline" },
  { value: "noShow", label: "No Show" },
  { value: "notInterested", label: "Not Interested" },
  { value: "dealWon", label: "Won · Client" },
  { value: "signupCompleted", label: "Signed Up" },
  { value: "dealLost", label: "Lost" },
];

export const MEETING_STATUS_VALUES: string[] = MEETING_STATUS_OPTIONS.map((o) => o.value);

export const MEETING_STATUS_LABEL: Record<string, string> = Object.fromEntries(
  MEETING_STATUS_OPTIONS.map((o) => [o.value, o.label]),
);

// Org-level outcome the assigned team member sets after the meeting — did the
// company become this org's client or not. Separate from Thyleads' meetingStatus.
export const ORG_OUTCOME_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Pending" },
  { value: "onboarded", label: "Client onboarded" },
  { value: "lost", label: "Client lost" },
];
export const ORG_OUTCOME_VALUES: string[] = ["", "onboarded", "lost"];
export const ORG_OUTCOME_LABEL: Record<string, string> = { "": "Pending", onboarded: "Client onboarded", lost: "Client lost" };
export function outcomePillClass(outcome: string): string {
  if (outcome === "onboarded") return "bg-emerald-50 text-emerald-700";
  if (outcome === "lost") return "bg-rose-50 text-rose-700";
  return "bg-slate-100 text-slate-500";
}

export function statusPillClass(status: string): string {
  switch (status) {
    case "done": return "bg-emerald-50 text-emerald-700";
    case "dealWon":
    case "signupCompleted": return "bg-emerald-50 text-emerald-700";
    case "pipeline": return "bg-violet-50 text-violet-700";
    case "scheduled": return "bg-sky-50 text-sky-700";
    case "noShow":
    case "notInterested":
    case "dealLost": return "bg-rose-50 text-rose-700";
    default: return "bg-slate-100 text-slate-600";
  }
}
