export const CREDIT_RATES = {
  findCompanies: 0,
  findLeads: 0,
  leadExport: 1,
  premiumField: 1,
  verifiedEmail: 3,
  phone: 20,
  signalMonitorMonth: 20,
  targetProfile: 0,
} as const;

export type PlanTier = { key: "basic" | "growth" | "scale"; name: string; priceUsd: number; credits: number; emailSends: number; recommended?: boolean; audience: string };

export const PLAN_TIERS: PlanTier[] = [
  { key: "basic", name: "Basic", priceUsd: 99, credits: 250, emailSends: 10_000, audience: "Small teams starting with Harvin" },
  { key: "growth", name: "Growth", priceUsd: 249, credits: 750, emailSends: 50_000, recommended: true, audience: "Teams building larger sales pipelines" },
  { key: "scale", name: "Scale", priceUsd: 499, credits: 1_500, emailSends: 150_000, audience: "Higher-volume sales development" },
];

export const CREDIT_RULES_TEXT = [
  "Finding companies and leads is free.",
  `A verified email costs ${CREDIT_RATES.verifiedEmail} credits and a direct or mobile phone ${CREDIT_RATES.phone}, only when one is found.`,
  `Premium company data costs ${CREDIT_RATES.premiumField} credit per field per company, only for fields that come back.`,
  `Exporting a lead with no purchased email or phone costs ${CREDIT_RATES.leadExport} credit, once per lead. Re-exports and company-only exports are free.`,
  `Signal monitoring costs ${CREDIT_RATES.signalMonitorMonth} credits per company per month while it is on.`,
];
