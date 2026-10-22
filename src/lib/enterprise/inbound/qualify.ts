import { FREE_MAIL, evalCondition, evalGroup, isGroup, validateGroup, type CondResult, type Group, type Lead } from "@/lib/enterprise/inbound/fields";

function requiredOnly(g: Group): Group | null {
  const items = g.items.map((x) => (isGroup(x) ? requiredOnly(x) : x.required ? x : null)).filter((x): x is NonNullable<typeof x> => !!x);
  return items.length ? { ...g, items } : null;
}

function allConditions(g: Group, lead: Lead, out: CondResult[] = []): CondResult[] {
  for (const x of g.items) { if (isGroup(x)) allConditions(x, lead, out); else out.push(evalCondition(x, lead)); }
  return out;
}

export type Checks = { businessEmail: boolean; companyIdentifiable: boolean; notDnc: boolean; notCustomer: boolean };

export const DEFAULT_CHECKS: Checks = { businessEmail: true, companyIdentifiable: true, notDnc: true, notCustomer: false };

export const CHECK_LABELS: Record<keyof Checks, { label: string; hint: string }> = {
  businessEmail: { label: "Business email", hint: "Rejects free mail like Gmail, Yahoo and Outlook" },
  companyIdentifiable: { label: "Company can be identified", hint: "Needs a company name or a company domain" },
  notDnc: { label: "Not on the Do Not Contact list", hint: "Checked against your DNC and junk lists" },
  notCustomer: { label: "Not an existing customer", hint: "Checked against accounts already marked as customers" },
};

export type Thresholds = { qualify: number; review: number };

export type ProfileLike = { id?: string; name?: string; checks?: Partial<Checks>; criteria?: Group; thresholds?: Partial<Thresholds> };

export type Lookup = { dnc: (lead: Lead) => boolean | Promise<boolean>; customer: (lead: Lead) => boolean | Promise<boolean> };

export type Verdict = "qualified" | "review" | "disqualified" | "error";

export type Evaluation = {
  verdict: Verdict;
  score: number;
  reason: string;
  checks: Array<{ key: keyof Checks; label: string; passed: boolean; detail: string }>;
  conditions: CondResult[];
  groupPassed: boolean;
  missing: string[];
  thresholds: Thresholds;
};

export function validateProfile(p: ProfileLike): string[] {
  const errs: string[] = [];
  if (!String(p.name || "").trim()) errs.push("Give the profile a name.");
  const t = { qualify: 80, review: 55, ...(p.thresholds || {}) };
  if (!(t.qualify > 0 && t.qualify <= 100)) errs.push("The qualify threshold must be between 1 and 100.");
  if (!(t.review >= 0 && t.review < t.qualify)) errs.push("The review threshold must be lower than the qualify threshold.");
  if (!p.criteria) errs.push("Add at least one condition.");
  else errs.push(...validateGroup(p.criteria));
  return Array.from(new Set(errs));
}

export async function evaluate(p: ProfileLike, lead: Lead, lookup: Lookup): Promise<Evaluation> {
  const checks = { ...DEFAULT_CHECKS, ...(p.checks || {}) };
  const thresholds = { qualify: 80, review: 55, ...(p.thresholds || {}) };
  const out: Evaluation["checks"] = [];
  const email = String(lead.email || "").trim().toLowerCase();
  if (checks.businessEmail) {
    const ok = !!email && /@/.test(email) && !FREE_MAIL.test(email);
    out.push({ key: "businessEmail", label: CHECK_LABELS.businessEmail.label, passed: ok, detail: !email ? "No email on the lead" : ok ? email : `${email.split("@")[1]} is a free mail provider` });
  }
  if (checks.companyIdentifiable) {
    const ok = !!(String(lead.company || "").trim() || String(lead.domain || "").trim());
    out.push({ key: "companyIdentifiable", label: CHECK_LABELS.companyIdentifiable.label, passed: ok, detail: ok ? (lead.company || lead.domain) : "No company name or domain" });
  }
  if (checks.notDnc) {
    const hit = await lookup.dnc(lead);
    out.push({ key: "notDnc", label: CHECK_LABELS.notDnc.label, passed: !hit, detail: hit ? `${lead.domain || lead.email} is on the Do Not Contact list` : "Not on the list" });
  }
  if (checks.notCustomer) {
    const hit = await lookup.customer(lead);
    out.push({ key: "notCustomer", label: CHECK_LABELS.notCustomer.label, passed: !hit, detail: hit ? `${lead.domain} is already a customer` : "Not a customer" });
  }

  const group = p.criteria && p.criteria.items?.length ? p.criteria : null;
  const results = group ? allConditions(group, lead) : [];
  const req = group ? requiredOnly(group) : null;
  const groupPassed = req ? evalGroup(req, lead).passed : true;
  const required = results.filter((r) => r.required);
  const scoring = results.filter((r) => !r.required);
  const missingRequired = required.filter((r) => r.missing);
  const missing = Array.from(new Set(results.filter((r) => r.missing).map((r) => r.label)));

  const totalW = scoring.reduce((s, r) => s + (r.weight || 1), 0);
  const gotW = scoring.reduce((s, r) => s + (r.passed ? r.weight || 1 : 0), 0);
  const score = totalW ? Math.round((gotW / totalW) * 100) : groupPassed ? 100 : 0;
  const base = { checks: out, conditions: results, groupPassed, missing, thresholds };

  if (missingRequired.length && !groupPassed) {
    return { ...base, verdict: "error", score, reason: `Can't evaluate: the lead has no value for ${missingRequired.map((r) => r.label).join("; ")}` };
  }
  const failedCheck = out.find((c) => !c.passed);
  if (failedCheck) return { ...base, verdict: "disqualified", score: 0, reason: `${failedCheck.label} failed: ${failedCheck.detail}` };
  if (!groupPassed) {
    const failed = required.filter((r) => !r.passed).map((r) => r.label);
    return { ...base, verdict: "disqualified", score, reason: `Required conditions not met: ${failed.join("; ") || "the AND/OR rules"}` };
  }
  if (score >= thresholds.qualify) return { ...base, verdict: "qualified", score, reason: `Score ${score} meets the qualify threshold of ${thresholds.qualify}` };
  if (score >= thresholds.review) return { ...base, verdict: "review", score, reason: `Score ${score} is between ${thresholds.review} and ${thresholds.qualify}, so it needs a review` };
  return { ...base, verdict: "disqualified", score, reason: `Score ${score} is below the review threshold of ${thresholds.review}` };
}
