export const CREDIT_RATES = {
  findCompanies: 0,
  peoplePerCompany: 1,
  targetProfile: 0,
  fitScorePerCompany: 0,
  standardField: 0,
  deepField: 3,
  verifiedEmail: 1,
  phone: 8,
  leadExport: 0,
  accountExport: 1,
  signalMonitorMonth: 5,
  lookalikePerCompany: 0.005,
} as const;

const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const creditsLabel = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 3 })} credit${n === 1 ? "" : "s"}`;

export const scoringCredits = (companies: number) => (companies > 0 ? round3(companies * CREDIT_RATES.fitScorePerCompany) : 0);
export const SCORING_RATE_TEXT = "Free";
export const lookalikeCredits = (companies: number) => (companies > 0 ? round3(companies * CREDIT_RATES.lookalikePerCompany) : 0);
export const LOOKALIKE_RATE_TEXT = `${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per look-alike company found`;
export const EXPORT_RATE_TEXT = `${creditsLabel(CREDIT_RATES.accountExport)} per company`;
export const companyCredits = (companies: number) => (companies > 0 ? round3(companies * CREDIT_RATES.findCompanies) : 0);
export const MAX_FIND_COMPANIES = 10_000_000;
export const peopleCredits = (companies: number) => (companies > 0 ? companies * CREDIT_RATES.peoplePerCompany : 0);
export const PEOPLE_RATE_TEXT = `${creditsLabel(CREDIT_RATES.peoplePerCompany)} per company`;
export const HIDDEN_RANK_COMPANIES = 100;

export const PREVIEW_COMPANIES = 25;
export const FREE_LEADS_PER_COMPANY = 3;
export const MAX_LEADS_PER_COMPANY = 10;

export const FREE_PLAN = { credits: 250, previewAccounts: PREVIEW_COMPANIES, freeReveals: 0, seats: 1, discoverAccounts: 150 } as const;

export const CREDIT_PACK = { id: "pack_2500", name: "2,500 credits", credits: 2_500, priceUsd: 59, months: 12 } as const;

export const CREDIT_PACKS = [
  CREDIT_PACK,
  { id: "pack_5000", name: "5,000 credits", credits: 5_000, priceUsd: 109, months: 12 },
  { id: "pack_10000", name: "10,000 credits", credits: 10_000, priceUsd: 199, months: 12 },
  { id: "pack_25000", name: "25,000 credits", credits: 25_000, priceUsd: 449, months: 12 },
] as const;

export type TierKey = "free" | "starter" | "growth" | "enterprise";

export type Feature =
  | "researchFields"
  | "enrichColumn"
  | "dataEnrichment"
  | "csvExport"
  | "signals"
  | "crmSync"
  | "clientWorkspaces"
  | "perPersonLimits"
  | "sso"
  | "creditPacks"
  | "contactReveal";

export type PlanTier = {
  key: TierKey; name: string; monthlyUsd: number | null; annualUsd: number | null; credits: number | null;
  profiles: number | null; seats: number | null; features: Feature[]; highlight?: boolean; blurb: string; bestFor: string; inclusions: string[];
};

const STARTER: Feature[] = ["contactReveal", "researchFields", "dataEnrichment", "csvExport", "perPersonLimits", "creditPacks"];
const GROWTH: Feature[] = [...STARTER, "enrichColumn", "signals", "crmSync"];
const ENTERPRISE: Feature[] = [...GROWTH, "clientWorkspaces", "sso"];

export const PLAN_TIERS: PlanTier[] = [
  {
    key: "free", name: "Free", monthlyUsd: 0, annualUsd: 0, credits: FREE_PLAN.credits, profiles: 1, seats: FREE_PLAN.seats, features: [],
    blurb: `See ${PREVIEW_COMPANIES} companies your database misses, with the reasons each one fits.`, bestFor: "Seeing what Harvin AI finds",
    inclusions: ["Company Profile", `Discovery previews (${PREVIEW_COMPANIES} companies per search)`, "No email or phone reveals", "No CSV export"],
  },
  {
    key: "starter", name: "Starter", monthlyUsd: 99, annualUsd: 79, credits: 5_000, profiles: 1, seats: null, features: STARTER,
    blurb: "Everything one person needs to build and work a list each month.", bestFor: "One SDR or founder, or a small team working one market",
    inclusions: ["1 Company Profile", "Unlimited seats", "Full research and Company Fit", "People Search & Contacts", "Data Enrichment (upload lists)", "CSV export"],
  },
  {
    key: "growth", name: "Growth", monthlyUsd: 349, annualUsd: 279, credits: 20_000, profiles: 3, seats: null, features: GROWTH, highlight: true,
    blurb: "Shared lists, CRM and sequencer sync, and room to research more.", bestFor: "A sales team with a CRM and sequencer",
    inclusions: ["Everything in Starter", "3 Company Profiles", "Enrich Column", "Signals", "CRM and sequencer sync"],
  },
  {
    key: "enterprise", name: "Enterprise", monthlyUsd: null, annualUsd: null, credits: null, profiles: null, seats: null, features: ENTERPRISE,
    blurb: "Custom credits, unlimited Company Profiles, SSO, onboarding and your first list built with you.", bestFor: "Larger teams, agencies and annual commitments",
    inclusions: ["Everything in Growth", "Custom credits", "Unlimited Company Profiles", "Client workspaces", "SSO", "Guided onboarding", "First list built with you"],
  },
];

export const PAID_TIERS = PLAN_TIERS.filter((t) => t.monthlyUsd);

export const tierOfKey = (k: string | undefined | null): PlanTier => PLAN_TIERS.find((t) => t.key === k) || PLAN_TIERS[PLAN_TIERS.length - 1];

export const hasFeature = (tier: TierKey, f: Feature) => tierOfKey(tier).features.includes(f);

export const minTierFor = (f: Feature): PlanTier => PLAN_TIERS.find((t) => t.features.includes(f)) || PLAN_TIERS[PLAN_TIERS.length - 1];

export const FEATURE_LABEL: Record<Feature, string> = {
  researchFields: "Premium filters",
  enrichColumn: "Enrich Column",
  dataEnrichment: "Data Enrichment (upload lists)",
  csvExport: "CSV export",
  signals: "Signals",
  crmSync: "CRM and sequencer sync",
  clientWorkspaces: "Client workspaces",
  perPersonLimits: "Per-person credit limits",
  sso: "SSO",
  creditPacks: "Credit packs",
  contactReveal: "Email and phone reveals",
};

export const CREDIT_RULES_TEXT = [
  "Searching, previewing and building company lists is free, however many companies a list has.",
  `Finding people uses ${creditsLabel(CREDIT_RATES.peoplePerCompany)} per company where Harvin finds people, however many it finds there (up to ${FREE_LEADS_PER_COMPANY} per company on the Free plan and ${MAX_LEADS_PER_COMPANY} on paid plans). Nothing is charged for a company with no one found.`,
  "Company Fit scoring is free and runs on every list.",
  `A look-alike list (companies like one you pick) uses ${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per company found and needs a paid plan. Previewing look-alikes before you start the list is free.`,
  `Premium filters: annual revenue, website traffic, store count and funding stage use ${creditsLabel(CREDIT_RATES.deepField)} per company, charged only when a value is found. Category, business model, technologies, industry, employee size, headquarters and country are free.`,
  `A work email found uses ${creditsLabel(CREDIT_RATES.verifiedEmail)} and a phone number ${creditsLabel(CREDIT_RATES.phone)}, only when found. Invalid contacts are refunded automatically. Emails and phone numbers are locked on the Free plan; upgrade to Starter or above to reveal them.`,
  `Exporting a company Harvin found uses ${creditsLabel(CREDIT_RATES.accountExport)}, charged once; exporting it again is free, and so are companies you uploaded. Exporting people adds no credits. Signal monitoring uses ${CREDIT_RATES.signalMonitorMonth} credits per account per month.`,
  "Monthly plan credits roll over for one month, then expire. Annual plans receive all credits up front. Credit packs last 12 months.",
];
