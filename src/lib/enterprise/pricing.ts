export const CREDIT_RATES = {
  findCompanies: 0,
  findLeads: 0,
  leadExport: 1,
  accountExport: 1,
  premiumField: 1,
  premiumFieldHigh: 2,
  verifiedEmail: 3,
  phone: 20,
  signalMonitorMonth: 20,
  targetProfile: 0,
} as const;

export const FREE_PLAN = { credits: 180, runCredits: 150, previewAccounts: 25 } as const;

export type PlanTier = { key: "basic" | "growth" | "scale"; name: string; priceUsd: number; credits: number; emailSends: number; recommended?: boolean; audience: string };

export const PLAN_TIERS: PlanTier[] = [
  { key: "basic", name: "Basic", priceUsd: 99, credits: 250, emailSends: 10_000, audience: "Small teams starting with Harvin" },
  { key: "growth", name: "Growth", priceUsd: 249, credits: 750, emailSends: 50_000, recommended: true, audience: "Teams building larger sales pipelines" },
  { key: "scale", name: "Scale", priceUsd: 499, credits: 1_500, emailSends: 150_000, audience: "Higher-volume sales development" },
];

export const CREDIT_RULES_TEXT = [
  "Finding companies and leads is included.",
  `Credits are used only when Harvin returns paid data or monitoring: ${CREDIT_RATES.verifiedEmail} for a verified email, ${CREDIT_RATES.phone} for a direct/mobile phone, ${CREDIT_RATES.premiumField} per premium company field (${CREDIT_RATES.premiumFieldHigh} for store count and funding stage), ${CREDIT_RATES.accountExport} per exported company, ${CREDIT_RATES.leadExport} per exported lead without purchased contact data, and ${CREDIT_RATES.signalMonitorMonth} per company/month for signal monitoring.`,
  "Failed lookups and re-exports are not charged.",
];
