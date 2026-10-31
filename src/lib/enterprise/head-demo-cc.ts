export const GOAL_TREND = {
  labels: ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct (Forecast)"],
  target: [66, 72, 74, 79, 83, 81, 98],
  actual: [62, 68, 71, 76, 81, 78, 0],
  forecast: [62, 68, 71, 76, 81, 78, 91],
};

export const GOAL_INSIGHTS = {
  headline: "At current pace, the team is projected to finish at 91% of target.",
  items: [
    "Team is 13% behind target primarily due to lower meeting conversion.",
    "Marcus and Rohan are the biggest contributors to the gap.",
    "Cloud Enterprise campaign is underperforming vs target.",
  ],
};

export const GOAL_SDRS: Record<string, { forecast: number; pipelineL: number; health: "On Track" | "Watch" | "At Risk" }> = {
  "Priya Kapoor": { forecast: 125, pipelineL: 42, health: "On Track" },
  "Marcus Hale": { forecast: 74, pipelineL: 11, health: "At Risk" },
  "Ananya Sharma": { forecast: 118, pipelineL: 29, health: "On Track" },
  "Rohan Jain": { forecast: 94, pipelineL: 18, health: "Watch" },
  "Sneha Kulkarni": { forecast: 132, pipelineL: 46, health: "On Track" },
};

export const BEHIND_REASONS = [
  { label: "Activity Gap", pct: 35, color: "#EF4444" },
  { label: "Connection Gap", pct: 20, color: "#F472B6" },
  { label: "Meeting Conversion Gap", pct: 18, color: "#F59E0B" },
  { label: "Meeting Attendance Gap", pct: 12, color: "#FBBF24" },
  { label: "AE Acceptance Gap", pct: 10, color: "#93C5FD" },
  { label: "Other", pct: 5, color: "#CBD5E1" },
];

export const CAMPAIGN_TARGETS = [
  { name: "Cloud Enterprise", target: 20, achieved: 14 },
  { name: "Security Infra", target: 12, achieved: 11 },
  { name: "SMB Growth", target: 10, achieved: 9 },
  { name: "Platform Expansion", target: 8, achieved: 6 },
  { name: "Other", target: 4, achieved: 2 },
];

export const CAMPAIGN_CONVERSION: Record<string, number> = {
  "Cloud Enterprise": 7.2, "Security Infra": 5.1, "SMB Growth": 3.8, "Platform Expansion": 4.6, Other: 4.2,
};

export const AE_TREND = { labels: ["Apr", "May", "Jun", "Jul", "Aug", "Sep"], values: [81, 79, 76, 74, 76, 72] };

export const AE_INSIGHTS = {
  headline: "AE acceptance has declined 9% over the last 4 weeks.",
  items: [
    "Qualification is the primary reason for rejection (31%).",
    "5 SDRs have increased rejection rates.",
    "Issue is concentrated in the Cloud Enterprise campaign.",
    "Marcus has received the same feedback 4 times.",
  ],
};

export const AE_BY_SDR = [
  { name: "Priya Kapoor", meetings: 14, held: 12, accepted: 11, pct: 92 },
  { name: "Ananya Sharma", meetings: 11, held: 10, accepted: 9, pct: 90 },
  { name: "Sneha Kulkarni", meetings: 15, held: 13, accepted: 11, pct: 85 },
  { name: "Rohan Jain", meetings: 9, held: 8, accepted: 5, pct: 63 },
  { name: "Marcus Hale", meetings: 8, held: 6, accepted: 3, pct: 50 },
];

export const AE_REASONS = [
  { label: "Not enough business pain", count: 8, pct: 31, color: "#EF4444" },
  { label: "Wrong persona", count: 6, pct: 23, color: "#F87171" },
  { label: "No buying intent", count: 5, pct: 19, color: "#A78BFA" },
  { label: "Outside Target Profile", count: 3, pct: 12, color: "#C4B5FD" },
  { label: "AE no-show", count: 2, pct: 8, color: "#CBD5E1" },
  { label: "Duplicate / existing opp", count: 1, pct: 4, color: "#CBD5E1" },
  { label: "Other", count: 1, pct: 4, color: "#CBD5E1" },
];

export const SDR_X_AE = [
  { sdr: "Marcus Hale", ae: "Akash Singh", meetings: 5, held: 4, accepted: 2, pct: 50 },
  { sdr: "Marcus Hale", ae: "Neha Verma", meetings: 3, held: 2, accepted: 1, pct: 33 },
  { sdr: "Rohan Jain", ae: "Akash Singh", meetings: 6, held: 5, accepted: 4, pct: 80 },
  { sdr: "Priya Kapoor", ae: "Neha Verma", meetings: 8, held: 7, accepted: 6, pct: 86 },
  { sdr: "Ananya Sharma", ae: "Karan Mehta", meetings: 5, held: 5, accepted: 4, pct: 80 },
];

export const RECENT_REJECTED = [
  { account: "CloudCo", sdr: "Marcus Hale", date: "Sep 14", reason: "Not enough business pain" },
  { account: "Thyleads", sdr: "Rohan Jain", date: "Sep 12", reason: "Wrong persona" },
  { account: "Acme Corp", sdr: "Marcus Hale", date: "Sep 10", reason: "No buying intent" },
  { account: "InnovateTech", sdr: "Rohan Jain", date: "Sep 9", reason: "Outside Target Profile" },
  { account: "Nimbus Inc", sdr: "Marcus Hale", date: "Sep 6", reason: "Not enough business pain" },
];

export const MB_FALLBACK = {
  insights: [
    { tone: "up" as const, title: "Meetings booked are up 12% this week", detail: "Your team booked 42 meetings this week, up from 36 last week. The increase is driven by higher activity from EMEA SDRs and improved connection rates." },
    { tone: "up" as const, title: "EMEA bookings increased by 34%", detail: "Marcus and Eva drove 70% of the increase." },
    { tone: "down" as const, title: "US bookings down 18%", detail: "Lower connection rate on Cloud campaign." },
    { tone: "idea" as const, title: "Campaign: Cloud Enterprise is performing well", detail: "2.3x more meetings than average." },
  ],
};
