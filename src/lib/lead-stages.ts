// Manual kanban-style pipeline stages a lead moves through in the Lead Building
// (Leads) tab. Stored per lead on AccountLeadLink.stage.
export const LEAD_STAGES = [
  { key: "icp_in_progress", label: "ICP Enrichment in progress", tone: "amber" },
  { key: "unverified_icp", label: "Unverified ICP", tone: "slate" },
  { key: "email_enrichment", label: "Email Enrichment", tone: "sky" },
  { key: "email_verified", label: "Email Verified", tone: "violet" },
  { key: "final", label: "Final Lead List", tone: "emerald" },
  { key: "junk", label: "Junk Leads", tone: "rose" },
] as const;

export const LEAD_STAGE_KEYS = LEAD_STAGES.map((s) => s.key) as string[];
export const DEFAULT_LEAD_STAGE = "icp_in_progress";

export function isValidStage(s: string): boolean {
  return LEAD_STAGE_KEYS.includes(s);
}

export function stageLabel(key: string): string {
  return LEAD_STAGES.find((s) => s.key === key)?.label || key;
}
