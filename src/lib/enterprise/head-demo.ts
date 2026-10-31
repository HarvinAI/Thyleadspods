export type DemoSdr = {
  name: string; email: string; territory: string; tenureMonths: number;
  goalPct: number; activityPct: number; connectPct: number; meetings: number; target: number;
  acceptedPct: number; pipelineL: number; health: "Healthy" | "Watch" | "At Risk"; lastWeekDelta: number;
};

export const DEMO_HEAD = { name: "Deepa Krishnan", email: "deepa@harvin.ai", title: "SDR Head" };

export const DEMO_SDRS: DemoSdr[] = [
  { name: "Priya Kapoor", email: "priya@harvin.ai", territory: "India", tenureMonths: 8, goalPct: 117, activityPct: 104, connectPct: 31, meetings: 14, target: 12, acceptedPct: 92, pipelineL: 42, health: "Healthy", lastWeekDelta: 27 },
  { name: "Marcus Hale", email: "marcus.hale@harvin.ai", territory: "EMEA", tenureMonths: 4, goalPct: 67, activityPct: 72, connectPct: 29, meetings: 8, target: 12, acceptedPct: 50, pipelineL: 11, health: "At Risk", lastWeekDelta: -11 },
  { name: "Ananya Sharma", email: "ananya@harvin.ai", territory: "US", tenureMonths: 6, goalPct: 110, activityPct: 96, connectPct: 18, meetings: 11, target: 10, acceptedPct: 90, pipelineL: 29, health: "Healthy", lastWeekDelta: 22 },
  { name: "Rohan Jain", email: "rohan@harvin.ai", territory: "India", tenureMonths: 5, goalPct: 90, activityPct: 76, connectPct: 22, meetings: 9, target: 10, acceptedPct: 63, pipelineL: 18, health: "Watch", lastWeekDelta: -10 },
  { name: "Sneha Kulkarni", email: "sneha@harvin.ai", territory: "APAC", tenureMonths: 9, goalPct: 125, activityPct: 112, connectPct: 27, meetings: 15, target: 12, acceptedPct: 87, pipelineL: 46, health: "Healthy", lastWeekDelta: 36 },
  { name: "Varun Thakkar", email: "varun@harvin.ai", territory: "US", tenureMonths: 3, goalPct: 82, activityPct: 68, connectPct: 25, meetings: 7, target: 9, acceptedPct: 57, pipelineL: 13, health: "Watch", lastWeekDelta: -4 },
  { name: "Neha Patel", email: "neha@harvin.ai", territory: "EMEA", tenureMonths: 7, goalPct: 105, activityPct: 98, connectPct: 33, meetings: 12, target: 11, acceptedPct: 83, pipelineL: 31, health: "Healthy", lastWeekDelta: 9 },
  { name: "Aditya Rao", email: "aditya@harvin.ai", territory: "India", tenureMonths: 2, goalPct: 76, activityPct: 70, connectPct: 20, meetings: 6, target: 8, acceptedPct: 50, pipelineL: 9, health: "At Risk", lastWeekDelta: -6 },
];

export const DEMO_AES = ["Aakash Singh", "Karan Mehta", "Riya Malhotra", "Neha Verma"];

export const DEMO_CAMPAIGNS = [
  { name: "Cloud Enterprise", color: "#3B82F6" },
  { name: "Security Infra", color: "#8B5CF6" },
  { name: "SMB Growth", color: "#22C55E" },
  { name: "Platform Expansion", color: "#F59E0B" },
  { name: "Growth", color: "#14B8A6" },
];

export const REJECTION_REASONS = [
  { label: "Not enough business pain", count: 8, pct: 31 },
  { label: "Wrong persona", count: 6, pct: 23 },
  { label: "No buying intent", count: 5, pct: 19 },
  { label: "Outside Target Profile", count: 3, pct: 12 },
  { label: "AE no-show", count: 2, pct: 8 },
  { label: "Other", count: 2, pct: 8 },
];

export function sdrSlug(email: string): string {
  return encodeURIComponent(String(email || "").toLowerCase());
}
