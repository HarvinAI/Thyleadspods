import type { OppView } from "@/lib/enterprise/ae-opportunities";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";

export type Opp = OppView & { nextMeeting?: { at: number; title: string; key: string } | null };

export type OppListResponse = {
  opportunities: Opp[];
  stats: { total: number; totalDelta: number; pipeline: number; pipelineDelta: number; active: number; activeDelta: number; wonQuarter: number; wonDelta: number; closed: number };
  me: { email: string; name: string; title: string };
  stages: string[];
  labels: Record<string, string>;
};

export type OppDetailResponse = {
  opportunity: Opp;
  meetings: AeMeeting[];
  me: { email: string; name: string; title: string };
  stages: string[];
  labels: Record<string, string>;
};

export const CONTACT_ROLES = ["Champion", "Decision Maker", "Influencer", "Economic Buyer", "Technical Evaluator", "User", "Blocker"];

export const ROLE_TONE: Record<string, "green" | "amber" | "purple" | "blue" | "sky" | "slate" | "red"> = {
  Champion: "green", Influencer: "amber", "Decision Maker": "purple", "Economic Buyer": "blue",
  "Technical Evaluator": "sky", User: "slate", Blocker: "red",
};
