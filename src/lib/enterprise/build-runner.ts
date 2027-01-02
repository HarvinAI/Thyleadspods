import { gzipSync, gunzipSync } from "node:zlib";
import { listNote, taskNote } from "@/lib/enterprise/task-note";
import { connectDB } from "@/lib/mongodb";
import { expandIndustries } from "@/lib/enterprise/industries";
import { BuildAccount, BuildLead, BuildRun } from "@/lib/models/build-run";
import TalAccount from "@/lib/models/tal-account";
import ProjectAccount from "@/lib/models/project-account";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import { normalizeDomain } from "@/lib/accounts-domain";
import { startFlow, jobStatus, jobResults, type LeadgenCompany, type LeadgenContact } from "@/lib/enterprise/leadgen";
import { blitzFindLeads, blitzLeadsReady } from "@/lib/enterprise/blitz-leads";
import { mergeAccounts, mergeLeads, leadKeyOf } from "@/lib/enterprise/build-import";
import { isCrmList } from "@/lib/crm/context";
import { ACCOUNT_FIELDS, defaultAccountKeys, ENRICH_COLUMN_KEYS, ENRICH_COLUMN_MAX_ACCOUNTS, LEAD_FIELDS, PREMIUM_KEYS, premiumPrice } from "@/lib/enterprise/build-fields";
import { businessModels, buyerModelOf, fmtCompact, priorityFor, sellsToList, sellsToMismatch, sellsToSentence, splitLocations, staffMinPct, withoutAny, type BuyerModel } from "@/lib/enterprise/data-building-rules";
import { cleanCompanyName, splitPersonName } from "@/lib/enterprise/normalize";
import { contactKeyOf, refundCredits, reveal, revealedFor, spendUpTo, walletOf } from "@/lib/enterprise/reveal";
import { scopeFor } from "@/lib/enterprise/credit-allocation";
import { CREDIT_RATES, companyCredits, peopleCredits, FREE_LEADS_PER_COMPANY, FREE_PLAN, MAX_LEADS_PER_COMPANY, lookalikeCredits, scoringCredits } from "@/lib/enterprise/pricing";
import { isFreePlan } from "@/lib/enterprise/free-plan";
import { hasUnlimitedLookalikes } from "@/lib/enterprise/unlimited-lookalike";
import { isLlmLive, llm } from "@/lib/onboarding/llm";
import { gemini, geminiReady } from "@/lib/enterprise/gemini";
import { rangeOf, type NumKind } from "@/lib/enterprise/account-filters";
import { seniorLadder, titleSlot, type TitleSlot } from "@/lib/enterprise/title-match";
import { LIST_EXCLUDED, loadExclusions } from "@/lib/enterprise/exclusions";
import { detectTechnologies } from "@/lib/techscan";
import { blitzCompany, blitzPerson, blitzReady } from "@/lib/enterprise/blitz";
import { findLookalikes } from "@/lib/search/lookalike";
import type { FingerprintEdits } from "@/lib/search/lookalike-fingerprint";
import { countryCodesOf, criteriaFrom, geographyOf, type IcpLike } from "@/lib/search/harvest-criteria";
import { cityMatches } from "@/lib/enterprise/place-resolve";
import { searchSolr, solrConfigured, solrFactsByDomain, staffAvoided, staffMatches, type DomainFacts } from "@/lib/search/solr";
import { countryCode, countryName } from "@/lib/enterprise/countries";
import { fitScore, profileSimilarity } from "@/lib/enterprise/fit-score";

export type StageKey = "analyse" | "company" | "criteria" | "discover" | "enrich_accounts" | "extras" | "find_leads" | "enrich_leads" | "exclusions" | "fill" | "score" | "prepare";

export const ENRICH_STAGES: Array<{ key: StageKey; label: string }> = [
  { key: "analyse", label: "Analysing uploaded data" },
  { key: "enrich_accounts", label: "Enriching account information" },
  { key: "extras", label: "Researching the columns you added" },
  { key: "find_leads", label: "Finding relevant leads" },
  { key: "enrich_leads", label: "Enriching lead information" },
  { key: "fill", label: "Filling missing fields" },
  { key: "score", label: "Scoring accounts and leads" },
  { key: "prepare", label: "Preparing the final results" },
];

export const GENERATE_STAGES: Array<{ key: StageKey; label: string }> = [
  { key: "company", label: "Analysing your company profile" },
  { key: "criteria", label: "Applying the Target Profile criteria" },
  { key: "discover", label: "Discovering every matching account" },
  { key: "extras", label: "Filling the add-on columns" },
  { key: "find_leads", label: "Finding relevant leads for those accounts" },
  { key: "enrich_leads", label: "Enriching account and lead information" },
  { key: "exclusions", label: "Applying exclusions (active customers, DNC and Target Profile ranges)" },
  { key: "score", label: "Scoring the results" },
  { key: "prepare", label: "Preparing the final results" },
];

const CHUNK = 200;
const FIRST_CHUNK = 25;
const firstFast = (list: string[]) => (list.length > FIRST_CHUNK ? [list.slice(0, FIRST_CHUNK), ...chunks(list.slice(FIRST_CHUNK), CHUNK)] : [list]);
const RESEARCH_CHUNK = 5;
const EMAIL_CHUNK = 8;

function testLimits(): Record<string, number> {
  try { return JSON.parse(process.env.BUILD_TEST_LIMITS || "{}") as Record<string, number>; } catch { return {}; }
}
const MAX_LEAD_ACCOUNTS = 400;
export const DISCOVER_BATCH = 1000;
const MAX_DISCOVER_BATCHES = 20;
export const BACKGROUND_TARGET = 6000;
const MAX_GENERATE_LEAD_ACCOUNTS = 1000;
const MIN_SCORE = 60;
const BLOCKED = "api_error";
const LEAD_RETRY_MS = 60 * 60_000;
const MAX_LEAD_RETRIES = 36;
const PAUSED_DETAIL = "Paused: the lead provider's daily limit was reached. Harvin retries every hour and adds leads here automatically.";
const istClock = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
const LEADS_PER_ACCOUNT = FREE_LEADS_PER_COMPANY;
export const MAX_LEADS_PER_ACCOUNT = MAX_LEADS_PER_COMPANY;
export function leadsPerAccount(icp: { leadsPerAccount?: number } | undefined, cap = MAX_LEADS_PER_ACCOUNT): number {
  const n = Math.round(Number(icp?.leadsPerAccount) || LEADS_PER_ACCOUNT);
  return Math.max(1, Math.min(cap, MAX_LEADS_PER_ACCOUNT, n));
}

type Icp = {
  name?: string; description?: string; customerProfile?: string; industries?: string[]; locations?: string[]; staffLocations?: string[]; excludeStaffLocations?: string[]; staffMinPct?: number; excludeLocations?: string[]; locationMode?: string;
  sizeMin?: number | null; sizeMax?: number | null; revenueMin?: number | null; revenueMax?: number | null;
  technologies?: string[]; businessModel?: string; fundingStages?: string[]; titles?: string[]; mauMin?: number | null; mauMax?: number | null;
  storesMin?: number | null; storesMax?: number | null; categories?: string[]; leadLocations?: string[]; leadsPerAccount?: number; fallbacks?: Record<string, string[]>;
  lookalike?: { domain: string; name?: string; terms?: string[]; edits?: FingerprintEdits; removed?: string[] };
  maxCompanies?: number;
};

export function roleGroups(titles: string[] | undefined): string {
  const list = (titles?.length ? titles : ["CEO"]).map((t) => t.replace(/[:;,\n]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  return list.map((t, i) => `P${i + 1}_${t.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")}: ${t}`).join("\n");
}
const cleanTitle = (t: string) => t.replace(/[:;,\n]/g, " ").replace(/\s+/g, " ").trim();

async function fallbackTitles(titles: string[]): Promise<Record<string, string[]>> {
  if (!titles.length || !isLlmLive()) return {};
  const out = await llm({
    model: "haiku", maxTokens: 1500, jsonOnly: true, mockOutput: "{}",
    system: "You map B2B job titles to alternative titles in the SAME department that are the same level or MORE senior (e.g. VP of Finance -> Head of Finance, SVP Finance, CFO). Never return a junior title and never a title from another department or a general leadership title such as CEO or Founder unless the requested title is itself general leadership. Never return the same title. Return only JSON.",
    user: `Titles:\n${titles.map((t) => `- ${t}`).join("\n")}\n\nReturn {"<title>": ["alt 1", "alt 2", ...]} with up to 6 alternatives per title, most likely first.`,
  });
  if (out.error) return {};
  try {
    const j = JSON.parse(out.text.slice(out.text.indexOf("{"), out.text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const map: Record<string, string[]> = {};
    for (const t of titles) {
      const alts = Array.isArray(j[t]) ? (j[t] as unknown[]).map((x) => cleanTitle(String(x || ""))).filter((x) => x && x.toLowerCase() !== t.toLowerCase()) : [];
      if (alts.length) map[t] = Array.from(new Set(alts)).slice(0, 6);
    }
    return map;
  } catch {
    return {};
  }
}

async function personasFor(run: Run) {
  const titles = Array.from(new Set((run.icp.titles?.length ? run.icp.titles : ["CEO"]).map(cleanTitle).filter(Boolean))).slice(0, 20);
  let fb = run.icp.fallbacks;
  if (!fb) {
    fb = await fallbackTitles(titles);
    run.icp.fallbacks = fb;
    await BuildRun.updateOne({ id: run.id }, { $set: { "icp.fallbacks": fb } });
  }
  const personas = titles.map((t, i) => ({
    name: personaName(t, i),
    titles: [t],
    fallback: fallbackLadder(t, fb?.[t] || []).map((x) => `[${x}]`),
    fallback_relaxed: false,
  }));
  return personas;
}

const personaName = (t: string, i: number) => `P${i + 1}_${t.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;

function fallbackLadder(title: string, extra: string[]): string[] {
  const seen = new Set<string>([title.toLowerCase()]);
  const ranked: Array<{ t: string; gap: number; at: number }> = [];
  [...seniorLadder(title), ...extra].forEach((t, at) => {
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    const fit = titleSlot(t, [title]);
    if (!fit) return;
    seen.add(k);
    ranked.push({ t, gap: fit.gap, at });
  });
  return ranked.sort((a, b) => a.gap - b.gap || a.at - b.at).map((r) => r.t).slice(0, 12);
}

function relaxedPersonas(run: Run) {
  const titles = Array.from(new Set((run.icp.titles?.length ? run.icp.titles : ["CEO"]).map(cleanTitle).filter(Boolean))).slice(0, 20);
  return titles.map((t, i) => ({ name: `${personaName(t, i)}_UP`, titles: fallbackLadder(t, run.icp.fallbacks?.[t] || []), fallback: [], fallback_relaxed: true })).filter((p) => p.titles.length > 0);
}

type TitlePick = { p: LeadgenContact; fit: TitleSlot };

function pickLeads(run: Run, contacts: LeadgenContact[], titles: string[], cap: number, filled: Set<number>, extras: boolean): { picked: LeadgenContact[]; missing: number[] } {
  const fits: TitlePick[] = [];
  for (const p of contacts) {
    const fit = titleSlot(String(p.title || ""), titles);
    if (!fit) { run.counts.titleFiltered = (run.counts.titleFiltered || 0) + 1; continue; }
    fits.push({ p, fit });
  }
  const better = (a: TitlePick, b: TitlePick) => (a.fit.kind === b.fit.kind ? 0 : a.fit.kind === "exact" ? -1 : 1) || a.fit.gap - b.fit.gap || a.fit.index - b.fit.index;
  const used = new Set<TitlePick>();
  const picked: LeadgenContact[] = [];
  const have = new Set(filled);
  if (!titles.length) return { picked: fits.slice(0, cap).map((f) => f.p), missing: [] };
  for (let i = 0; i < titles.length && picked.length < cap; i++) {
    if (have.has(i)) continue;
    const best = fits.filter((f) => !used.has(f) && f.fit.index === i).sort(better)[0];
    if (!best) continue;
    used.add(best); picked.push(best.p); have.add(i);
  }
  if (extras) for (const f of fits.filter((x) => !used.has(x) && x.fit.kind === "exact").sort(better)) {
    if (picked.length >= cap) break;
    used.add(f); picked.push(f.p);
  }
  const missing = titles.map((_, i) => i).filter((i) => !have.has(i));
  return { picked, missing };
}

type Ctx = { overview?: string; products?: string; won?: string; lost?: string; clients?: string; dnc?: string; leadTargets?: string; topTitles?: string; seniority?: string; leadRegions?: string; leadAvoid?: string; pitch?: string; sellsTo?: string; companyName?: string; domain?: string };
type Task = { id: string; kind: "score" | "leads" | "fresh" | "linkedin" | "extras" | "lead_extras" | "emails" | "phones" | "profiles" | "company_profiles" | "mau"; domains: string[]; jobId: string; status: "pending" | "running" | "done" | "error"; attempts: number; progress: string; error: string; startedAt: Date | null; endedAt: Date | null; relaxed?: boolean; via?: "blitz"; movedAt?: Date | null; columns?: string[] };
type Stage = { key: StageKey; label: string; status: "pending" | "running" | "done" | "skipped" | "error" | "paused"; detail: string; startedAt: Date | null; endedAt: Date | null };
type Run = {
  id: string; companyId: string; projectId: string; actor: string; actorName: string; journey: "enrich" | "generate"; name: string; profileId: string;
  icp: Icp; context: Ctx; scoring: boolean; status: string; stages: Stage[]; tasks: Task[]; counts: Record<string, number>; errors: string[];
  startedAt: Date | null; uploads: Record<string, unknown>; leadsBlocked?: boolean; leadRetries?: number; leadMode?: "" | "all" | "selected" | "none";
  fields?: { accounts?: string[]; leads?: string[] }; customFields?: Array<{ key: string; label: string }>; leadCustomFields?: Array<{ key: string; label: string }>;
  profileFields?: { leads?: string[]; accounts?: string[] };
  batches?: number; batchesRequested?: number; discoverState?: Record<string, unknown> | null; discoverExhausted?: boolean; discoverTotal?: number; lookalikeAll?: boolean; revenuePaid?: boolean;
};

const PREMIUM = new Set<string>(PREMIUM_KEYS);
const wantAcct = (run: Run, k: string) => (PREMIUM.has(k) ? !!run.fields?.accounts?.includes(k) : !run.fields?.accounts?.length || run.fields.accounts.includes(k));
const wantLead = (run: Run, k: string) => !run.fields?.leads?.length || run.fields.leads.includes(k);
export const RESEARCH_FIELDS: Array<{ key: string; label: string; hint: string }> = [
  { key: "annual_revenue", label: "Annual Revenue", hint: "Annual revenue in USD, e.g. $12M" },
  { key: "store_count", label: "Store Count", hint: "Number of the brand's own or franchised stores, i.e. outlets carrying only this brand's name, e.g. 120. Do not count shops, supermarkets, pharmacies, cafes or marketplaces that merely stock the brand, retail touchpoints, points of sale or distribution reach. Use the most recent figure from the company, a filing or credible press. 0 if they have no stores of their own" },
  { key: "technologies", label: "Technologies", hint: "Main tools and platforms they use, comma separated" },
  { key: "funding_stage", label: "Funding Stage", hint: "Latest funding stage and total funding raised to date, e.g. Series B · $45M raised in total; 'Bootstrapped' if they never raised" },
  { key: "category", label: "Category", hint: "The specific product category or segment the company is in, e.g. Skincare brand, Quick commerce, Payroll software" },
  { key: "business_type", label: "Business Model", hint: "Who they sell to: B2B, B2C or B2B2C" },
];
function leadResearchFields(run: Run) {
  return (run.leadCustomFields || []).filter((f) => run.fields?.leads?.includes(f.key));
}

const leadExtraFields = (run: Run) => leadResearchFields(run).map((f) => ({ key: f.key, label: f.label, enrichable: true, aliases: [f.label.toLowerCase()] }));

function researchFields(run: Run) {
  const base = RESEARCH_FIELDS.filter((f) => run.fields?.accounts?.includes(f.key));
  const custom = (run.customFields || []).filter((f) => run.fields?.accounts?.includes(f.key)).map((f) => ({ ...f, hint: f.label }));
  return [...base, ...custom];
}

const onlyPassed = (run: Run) => run.leadMode !== "all" && run.scoring;
type AcctDoc = { domain: string; name: string; input: Record<string, string>; enriched: Record<string, string>; estimated: Record<string, string>; score: number | null; rank?: number | null; passed: boolean | null; contactStatus: string; leadSearched: boolean; excluded: string; source: string; confidence: string; reason: string; premiumCharged?: string[]; buyer?: string };
type LeadDoc = { key: string; accountDomain: string; source: string; input: Record<string, string>; enriched: Record<string, string> };

const JUNK_DOMAINS = new Set(["google.com", "linkedin.com", "facebook.com", "instagram.com", "youtube.com", "twitter.com", "x.com", "linktr.ee", "bit.ly", "wikipedia.org", "amazon.com", "amazon.in", "flipkart.com", "myntra.com", "shopify.com", "myshopify.com", "wordpress.com", "blogspot.com", "wixsite.com", "medium.com", "crunchbase.com", "tracxn.com", "zaubacorp.com", "justdial.com", "indiamart.com"]);
const isJunkDomain = (d: string) => !d || JUNK_DOMAINS.has(d) || /\.(myshopify|wixsite|wordpress|blogspot)\.com$/.test(d);
const SONNET_RESEARCH = new Set(["store_count", "funding_stage"]);
const GEMINI_RESEARCH: Record<string, string> = { business_type: "gemini-3.5-flash-lite", funding_stage: "gemini-3.8-flash" };
const cleanValue = (v: unknown) => (v == null ? "" : String(v).replace(/<\/?cite\b[^>]*>/gi, "").replace(/\s+/g, " ").trim());
const uid = () => Math.random().toString(36).slice(2, 10);

type PackedState = { z: string };
const isPacked = (v: unknown): v is PackedState => !!v && typeof v === "object" && typeof (v as PackedState).z === "string";
const packState = (v: Record<string, unknown> | null | undefined): PackedState | null => (v ? (isPacked(v) ? v : { z: gzipSync(Buffer.from(JSON.stringify(v))).toString("base64") }) : null);
const unpackState = (v: unknown): Record<string, unknown> | null => (isPacked(v) ? JSON.parse(gunzipSync(Buffer.from(v.z, "base64")).toString()) as Record<string, unknown> : (v as Record<string, unknown> | null) || null);
const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const nameKey = (s: string) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z\s]/g, " ").replace(/\b(dr|mr|mrs|ms|jr|sr)\b/g, " ").replace(/\s+/g, " ").trim();

export function currentStages<T extends { key: string; label: string; detail?: string }>(journey: string, stages: T[]): T[] {
  const defs = journey === "generate" ? GENERATE_STAGES : ENRICH_STAGES;
  return stages.map((st) => ({ ...st, label: defs.find((d) => d.key === st.key)?.label || st.label, ...(st.detail ? { detail: st.detail.replace(/strong (ICP )?fit/gi, "high fit").replace(/strong-fit/gi, "high-fit").replace("(clients, DNC", "(active customers, DNC") } : {}) }));
}

export function stagesFor(journey: "enrich" | "generate"): Stage[] {
  return (journey === "enrich" ? ENRICH_STAGES : GENERATE_STAGES).map((s) => ({ ...s, status: "pending", detail: "", startedAt: null, endedAt: null }));
}

const LIVE = ["queued", "running"];

async function stillLive(runId: string): Promise<boolean> {
  return !!(await BuildRun.exists({ id: runId, status: { $in: LIVE } }));
}

async function save(run: Run, extra: Record<string, unknown> = {}) {
  const set = { stages: run.stages, tasks: run.tasks, counts: run.counts, status: run.status, errors: run.errors.slice(-30), leadsBlocked: !!run.leadsBlocked, ...extra };
  const r = await BuildRun.updateOne({ id: run.id, status: { $in: LIVE } }, { $set: set });
  if (r.matchedCount === 0) await BuildRun.updateOne({ id: run.id }, { $set: { counts: run.counts, errors: run.errors.slice(-30) } });
}

function setStage(run: Run, key: StageKey, status: Stage["status"], detail?: string) {
  const s = run.stages.find((x) => x.key === key);
  if (!s) return;
  if (status === "running" && !s.startedAt) s.startedAt = new Date();
  if ((status === "done" || status === "skipped" || status === "error") && !s.endedAt) s.endedAt = new Date();
  if (status === "done" && !s.startedAt) s.startedAt = s.endedAt;
  s.status = status;
  if (detail !== undefined) s.detail = detail;
}

function clientCompanyName(name: string) { return name || "Our company"; }

function lookalikeBody(run: Run, companyName: string, seed: NonNullable<Icp["lookalike"]>) {
  const icp = run.icp;
  const who = seed.name ? `${seed.name} (${seed.domain})` : seed.domain;
  const profile = [
    `Score each company from 0 to 100 only on how closely its main product matches the product of ${who}. This is a look-alike search, not a search for customers or prospects`,
    icp.customerProfile ? `About ${who}: ${icp.customerProfile.replace(/^Companies like[^.]*\.\s*/i, "")}` : "",
    seed.terms?.length ? `What ${seed.name || seed.domain} sells: ${seed.terms.join(", ")}` : "",
    "85 to 100: sells the same kind of product in the same category and sub-category, a direct competitor or close substitute",
    "60 to 84: same category but a different sub-category, or a product a buyer would compare against it",
    "40 to 59: a related product in a neighbouring category, sold to the same buyers",
    "Below 40: does not sell a product like this, even if it shares the business model (for example B2B SaaS), industry, customer type, tech stack, size, funding or growth stage. IT services, agencies and consultancies that do not sell such a product also score below 40",
    "Never raise a score because the company would be a good customer, prospect or partner",
    icp.revenueMin || icp.revenueMax ? `Annual revenue between ${icp.revenueMin ? `$${icp.revenueMin.toLocaleString()}` : "any"} and ${icp.revenueMax ? `$${icp.revenueMax.toLocaleString()}` : "any"}` : "",
  ].filter(Boolean).join(". ");
  const body: Record<string, unknown> = {
    company_name: clientCompanyName(companyName),
    customer_profile: profile,
    target_industry: withoutAny(icp.industries).length ? expandIndustries(withoutAny(icp.industries)) : ["Any"],
    role_groups: roleGroups(icp.titles),
    pain_points: `Score on product similarity to ${who} only. Business model, industry or being a good prospect is not similarity`,
  };
  if (icp.sizeMin) body.headcount_min = icp.sizeMin;
  if (icp.sizeMax) body.headcount_max = icp.sizeMax;
  if (icp.fundingStages?.length) body.funding_stage = icp.fundingStages;
  if (includedLocations(icp).length) body.region = includedLocations(icp).join(", ");
  if (icp.leadLocations?.length) body.region = icp.leadLocations.join(", ");
  return body;
}

function icpBody(run: Run, companyName: string) {
  const icp = run.icp;
  const ctx = run.context || {};
  if (run.journey === "generate" && icp.lookalike?.domain) return lookalikeBody(run, companyName, icp.lookalike);
  const profile = [
    icp.customerProfile || icp.description || "Score each company on how good a customer it would be for us, using what we do, what we sell, who we sell to and the deals we have won and lost",
    sellsToSentence(ctx.sellsTo),
    ctx.overview ? `About us: ${ctx.overview}` : "",
    ctx.products ? `What we sell: ${ctx.products}` : "",
    ctx.won ? `Companies we have won as customers: ${ctx.won}` : "",
    icp.technologies?.length ? `Ideally they use: ${icp.technologies.join(", ")}` : "",
    icp.categories?.length ? `Category: ${icp.categories.join(" or ")}` : "",
    icp.storesMin || icp.storesMax ? `Offline stores between ${icp.storesMin ?? "any"} and ${icp.storesMax ?? "any"}` : "",
    icp.revenueMin || icp.revenueMax ? `Annual revenue between ${icp.revenueMin ? `$${icp.revenueMin.toLocaleString()}` : "any"} and ${icp.revenueMax ? `$${icp.revenueMax.toLocaleString()}` : "any"}` : "",
    icp.mauMin || icp.mauMax ? `Monthly website visits between ${icp.mauMin ? icp.mauMin.toLocaleString() : "any"} and ${icp.mauMax ? icp.mauMax.toLocaleString() : "any"}` : "",
  ].filter(Boolean).join(". ");
  const body: Record<string, unknown> = {
    company_name: clientCompanyName(companyName),
    customer_profile: profile || (icp.industries || []).join(", "),
    target_industry: withoutAny(icp.industries).length ? expandIndustries(withoutAny(icp.industries)) : ["Any"],
    role_groups: roleGroups(icp.titles),
  };
  if (icp.sizeMin) body.headcount_min = icp.sizeMin;
  if (icp.sizeMax) body.headcount_max = icp.sizeMax;
  if (icp.fundingStages?.length) body.funding_stage = icp.fundingStages;
  const avoid = [sellsToSentence(ctx.sellsTo) ? `Avoid companies that are not ${sellsToList(ctx.sellsTo).join(" or ")}` : "", ctx.lost ? `Avoid companies like the deals we lost: ${ctx.lost}` : ""].filter(Boolean).join(". ");
  if (avoid) body.pain_points = avoid;
  if (includedLocations(icp).length) body.region = includedLocations(icp).join(", ");
  if (icp.leadLocations?.length) body.region = icp.leadLocations.join(", ");
  return body;
}

async function companyMeta(companyId: string, ctx?: Ctx) {
  if (ctx?.companyName) return { name: ctx.companyName, domain: normalizeDomain(ctx.domain || "") };
  const c = await EnterpriseCompany.findOne({ companyId }).select("name domain").lean<{ name?: string; domain?: string } | null>();
  return { name: c?.name || "", domain: normalizeDomain(c?.domain || "") };
}

function applyCompany(a: AcctDoc, c: LeadgenCompany, run?: Run, scoreNow = false) {
  const has = (k: string) => (run ? !wantAcct(run, k) : false) || String(a.input[k] || a.enriched[k] || "").trim().length > 0;
  if (run && !run.scoring && !scoreNow && run.journey === "generate") {
    if (typeof c.score === "number") a.rank = Math.round(c.score);
  } else if (/^not scored\b/i.test(String(c.reason || "").trim())) {
    if (typeof a.score !== "number") { a.score = null; a.passed = null; a.confidence = ""; a.reason = ""; }
  } else if (!run || run.scoring || scoreNow) {
    if (typeof c.score === "number") a.score = Math.round(c.score);
    if (c.confidence) a.confidence = String(c.confidence);
    if (c.reason) a.reason = String(c.reason);
    if (typeof c.passed_threshold === "boolean") a.passed = c.passed_threshold;
    else if (typeof c.score === "number") a.passed = c.score >= MIN_SCORE;
  }
  if (c.contact_status) a.contactStatus = c.contact_status;
  if (c.contact_status && c.contact_status !== "not_searched" && c.contact_status !== BLOCKED) a.leadSearched = true;
  if (c.category && !has("category")) a.enriched.category = String(c.category);
  if (c.annual_revenue && !has("annual_revenue")) a.enriched.annual_revenue = String(c.annual_revenue);
  if (c.business_type && c.business_type !== "Unknown" && !has("business_type")) a.enriched.business_type = String(c.business_type);
  if (c.business_type && !a.buyer && businessModels(String(c.business_type)).length === 1) a.buyer = businessModels(String(c.business_type))[0];
  if (c.industry && !has("industry")) a.enriched.industry = String(c.industry);
  const reliable = c.profile_estimated === false;
  if (c.employee_count != null && String(c.employee_count).trim() && !has("employee_count")) {
    if (reliable) a.enriched.employee_count = String(c.employee_count); else a.estimated.employee_count = String(c.employee_count);
  }
  if (c.location && !has("location")) {
    if (reliable) {
      a.enriched.location = String(c.location);
      const country = String(c.location).split(",").pop()?.trim();
      if (country && !has("country")) a.enriched.country = country;
    } else {
      a.estimated.location = String(c.location);
      const country = String(c.location).split(",").pop()?.trim();
      if (country && !has("country")) a.estimated.country = country;
    }
  }
  if (c.company_linkedin && !has("company_linkedin_url")) a.enriched.company_linkedin_url = String(c.company_linkedin);
  if (!a.name && c.company_name) a.name = cleanCompanyName(String(c.company_name));
}

function contactLead(domain: string, company: string, p: LeadgenContact): LeadDoc | null {
  const li = String(p.linkedin_url || "").trim();
  const name = String(p.name || "").trim();
  if (!li && !name) return null;
  const nm = splitPersonName(name);
  const input: Record<string, string> = { full_name: nm.full, first_name: nm.first, last_name: nm.last, job_title: String(p.title || "").trim(), linkedin_url: li, company_domain: domain, company_name: cleanCompanyName(company) };
  const key = leadKeyOf(input);
  return key ? { key, accountDomain: domain, source: "found", input, enriched: {} } : null;
}

const fixAcct = (a: AcctDoc): AcctDoc => ({ ...a, input: a.input || {}, enriched: a.enriched || {}, estimated: a.estimated || {} });
const fixLead = (l: LeadDoc): LeadDoc => ({ ...l, input: l.input || {}, enriched: l.enriched || {} });

async function loadAccts(runId: string, domains?: string[]) {
  const q: Record<string, unknown> = { runId };
  if (domains) q.domain = { $in: domains };
  return (await BuildAccount.find(q).lean<AcctDoc[]>()).map(fixAcct);
}

async function saveAccts(runId: string, list: AcctDoc[]) {
  if (list.length === 0) return;
  const dropping = list.filter((a) => a.excluded && !LIST_EXCLUDED.includes(a.excluded)).map((a) => a.domain);
  if (dropping.length) await BuildAccount.updateMany({ runId, domain: { $in: dropping }, excluded: "" }, { $set: { late: true } });
  await BuildAccount.bulkWrite(list.map((a) => ({
    updateOne: {
      filter: { runId, domain: a.domain },
      update: { $set: { name: a.name, enriched: a.enriched, estimated: a.estimated, score: a.score, confidence: a.confidence, reason: a.reason, passed: a.passed, contactStatus: a.contactStatus, leadSearched: a.leadSearched, excluded: a.excluded, ...(a.buyer ? { buyer: a.buyer } : {}) } },
    },
  })) as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
}

async function markTried(runId: string, domains: string[], keys: string[]) {
  if (domains.length === 0 || keys.length === 0) return;
  await BuildAccount.updateMany({ runId, domain: { $in: domains } }, { $addToSet: { tried: { $each: keys } } });
}

const RESEARCH_KEY = "research";

const capOf = (run: Run) => (typeof run.icp?.maxCompanies === "number" && run.icp.maxCompanies > 0 ? run.icp.maxCompanies : null);
const capLeft = (run: Run) => { const cap = capOf(run); return cap === null ? Infinity : Math.max(0, cap - (run.counts.discovered || 0)); };
const capLimit = (run: Run, limit: number) => Math.max(1, Math.min(limit, capLeft(run)));

async function chargeRows(run: Run, n: number): Promise<number> {
  if (n <= 0 || !CREDIT_RATES.findCompanies) return n;
  const want = companyCredits(n);
  const got = await spendUpTo(run.companyId, want, run.actor || "", { feature: "Lists", action: "Companies added", description: run.name });
  const covered = Math.max(0, Math.min(n, Math.floor(got / CREDIT_RATES.findCompanies + 1e-6)));
  const paid = companyCredits(covered);
  if (got - paid > 0.0005) await refundCredits(run.companyId, 0, Math.round((got - paid) * 1000) / 1000, run.actor || "");
  run.counts.companiesBilled = (run.counts.companiesBilled || 0) + covered;
  run.counts.companyCredits = (run.counts.companyCredits || 0) + paid;
  run.counts.creditsUsed = (run.counts.creditsUsed || 0) + paid;
  return covered;
}

export async function keepDiscovering(run: Run): Promise<boolean> {
  if (!(await stillLive(run.id))) return false;
  if (capLeft(run) <= 0) return false;
  const found = run.counts.discovered || 0;
  if (await unlimitedLookalike(run)) return true;
  if (await isFreePlan(run.companyId)) return found < FREE_PLAN.discoverAccounts;
  if (searchesDatabase(run) && capOf(run) !== null) return true;
  if (found >= BACKGROUND_TARGET + DISCOVER_BATCH * Math.max(0, (run.batchesRequested || 1) - 1)) return false;
  return !run.scoring || !CREDIT_RATES.fitScorePerCompany || (await walletOf(run.companyId, run.actor || "")).balance >= 1;
}

export async function shortMessageFor(run: Run, n: number): Promise<string> {
  const what = `${n.toLocaleString()} premium value${n === 1 ? "" : "s"} could not be added`;
  const scope = await scopeFor(run.companyId, run.actor || "").catch(() => "" as const);
  const who = run.actorName || run.actor || "The person who created this list";
  if (scope === "member") return `${who} ran out of the credits assigned to them by your admin, so ${what}. An admin can assign ${who} more credits in Settings, then use Enrich more columns to fill them.`;
  return `Your team ran out of credits, so ${what}. Add credits, then use Enrich more columns to fill them.`;
}

export async function chargePremium(run: Run, accts: AcctDoc[]) {
  const free = await isFreePlan(run.companyId);
  const due: Array<{ a: AcctDoc; key: string; price: number }> = [];
  const touched = new Set<AcctDoc>();
  const newlyScored: AcctDoc[] = [];
  for (const a of accts) {
    if (a.excluded) continue;
    const paid = new Set(a.premiumCharged || []);
    if (typeof a.score === "number" && !paid.has(RESEARCH_KEY)) {
      if (free || !CREDIT_RATES.fitScorePerCompany) { a.premiumCharged = [...(a.premiumCharged || []), RESEARCH_KEY]; touched.add(a); }
      else newlyScored.push(a);
    }
    for (const key of PREMIUM_KEYS) {
      if (key === "annual_revenue" && !run.revenuePaid) continue;
      if (paid.has(key) || String(a.input[key] || "").trim()) continue;
      if (String(a.enriched[key] || a.estimated[key] || "").trim()) due.push({ a, key, price: premiumPrice(key) });
    }
  }
  let researchPaid = 0, researchShort = 0, scoringSpent = 0;
  if (newlyScored.length) {
    const billed = run.counts.scoredBilled || 0, creditsSoFar = run.counts.scoringCredits || 0;
    const want = scoringCredits(newlyScored.length);
    const got = want > 0 ? await spendUpTo(run.companyId, want, run.actor || "", { feature: "Lists", action: "Fit scoring", description: run.name }) : 0;
    const covered = Math.max(0, Math.min(newlyScored.length, Math.floor(got / CREDIT_RATES.fitScorePerCompany + 1e-6)));
    const spare = Math.round((got - scoringCredits(covered)) * 1000) / 1000;
    if (spare > 0) await refundCredits(run.companyId, 0, spare, run.actor || "");
    newlyScored.forEach((a, i) => {
      touched.add(a);
      if (i < covered) { a.premiumCharged = [...(a.premiumCharged || []), RESEARCH_KEY]; researchPaid += 1; return; }
      a.score = null; a.passed = null; a.reason = ""; a.confidence = ""; researchShort += 1;
    });
    run.counts.scoredBilled = billed + covered;
    run.counts.scoringCredits = creditsSoFar + scoringCredits(covered);
    scoringSpent = scoringCredits(covered);
  }
  if (due.length === 0 && touched.size === 0) return 0;
  due.sort((a, b) => Number(a.price > 0) - Number(b.price > 0));
  const fits = (budget: number) => { let used = 0, k = 0; for (const d of due) { if (used + d.price > budget + 1e-9) break; used += d.price; k += 1; } return { used, k }; };
  const want = due.length ? fits((await walletOf(run.companyId, run.actor || "")).balance) : { used: 0, k: 0 };
  const paidCredits = want.used > 0 ? await spendUpTo(run.companyId, want.used, run.actor || "", { feature: "Lists", action: "Premium filters", description: run.name }) : 0;
  const { used: fieldUsed, k: n } = fits(paidCredits);
  if (paidCredits > fieldUsed) await refundCredits(run.companyId, 0, paidCredits - fieldUsed, run.actor || "");
  due.forEach(({ a, key }, i) => {
    touched.add(a);
    if (i < n) { a.premiumCharged = [...(a.premiumCharged || []), key]; return; }
    delete a.enriched[key];
    delete a.estimated[key];
  });
  const used = fieldUsed + scoringSpent;
  const ops = Array.from(touched).map((a) => ({ updateOne: { filter: { runId: run.id, domain: a.domain }, update: { $set: { premiumCharged: a.premiumCharged || [], score: a.score, passed: a.passed, reason: a.reason, confidence: a.confidence } } } }));
  if (ops.length) await BuildAccount.bulkWrite(ops as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
  run.counts.creditsUsed = (run.counts.creditsUsed || 0) + used;
  run.counts.researchCharged = (run.counts.researchCharged || 0) + researchPaid;
  run.counts.premiumValues = (run.counts.premiumValues || 0) + n;
  if (researchShort) run.counts.researchShort = (run.counts.researchShort || 0) + researchShort;
  if (n < due.length) run.counts.premiumShort = (run.counts.premiumShort || 0) + (due.length - n);
  return touched.size;
}

async function affordable(run: Run, t: Task): Promise<string[] | null> {
  if (t.kind !== "mau" && t.kind !== "extras") return t.domains;
  const keys = t.kind === "mau" ? ["mau"] : (t.columns?.length ? t.columns : researchFields(run).map((f) => f.key)).filter((k) => PREMIUM.has(k));
  if (keys.length === 0 || keys.length < (t.columns?.length || researchFields(run).length)) return t.domains;
  const { balance } = await walletOf(run.companyId, run.actor || "");
  const need = Math.min(...keys.map((k) => premiumPrice(k)));
  if (balance >= need) return t.domains;
  run.counts.creditsShort = (run.counts.creditsShort || 0) + t.domains.length;
  return null;
}

function customAsFields(run: Run) {
  const research = researchFields(run).map((f) => ACCOUNT_FIELDS.find((x) => x.key === f.key) || { key: f.key, label: f.label, enrichable: true, aliases: [f.label.toLowerCase()] });
  const profile = ACCOUNT_FIELDS.filter((f) => run.profileFields?.accounts?.includes(f.key));
  return [...research, ...profile];
}

const TECH_SCAN_SLOTS = 10;
let techScansRunning = 0;
export const buildTechScansActive = () => techScansRunning;
const techScanQueue: Array<() => void> = [];

async function withTechSlot<T>(fn: () => Promise<T>, hardMs: number): Promise<T | null> {
  if (techScansRunning >= TECH_SCAN_SLOTS) await new Promise<void>((res) => techScanQueue.push(res));
  techScansRunning += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    techScansRunning -= 1;
    techScanQueue.shift()?.();
  };
  const work = fn().catch(() => null).finally(release);
  const guard = setTimeout(release, hardMs * 3);
  try {
    return await Promise.race([work, new Promise<null>((res) => setTimeout(() => res(null), hardMs))]);
  } finally {
    clearTimeout(guard);
  }
}

async function scanTech(run: Run, accts: AcctDoc[], want: (k: string) => boolean = () => true) {
  if (!want("technologies") || !researchFields(run).some((f) => f.key === "technologies")) return 0;
  let n = 0;
  await Promise.all(accts.filter((a) => !a.excluded && !String(a.input.technologies || a.enriched.technologies || "").trim()).map(async (a) => {
    const r = await withTechSlot(() => detectTechnologies(a.domain), 20_000);
    const names = Array.from(new Set((r || []).map((x) => String(x.name || "").trim()).filter(Boolean))).slice(0, 40);
    if (names.length) { a.enriched.technologies = names.join(", "); n += 1; }
  }));
  await markTried(run.id, accts.filter((a) => !a.excluded).map((a) => a.domain), ["technologies"]);
  return n;
}

async function research(run: Run, t: Task) {
  const accts = await loadAccts(run.id, t.domains);
  const want = (k: string) => !t.columns?.length || t.columns.includes(k);
  const scanning = scanTech(run, accts, want).catch(() => 0);
  const settleScan = async () => {
    const scanned = await scanning;
    if (scanned) { await chargePremium(run, accts); await saveAccts(run.id, accts); run.counts.researched = (run.counts.researched || 0) + scanned; }
  };
  if (wantAcct(run, "annual_revenue") && want("annual_revenue") && (blitzReady() || solrConfigured())) {
    let got = revenueFrom(accts, await indexFacts(accts.filter((a) => !a.excluded && !String(a.input.annual_revenue || a.enriched.annual_revenue || "").trim())));
    if (blitzReady()) await pool(accts.filter((a) => !a.excluded && !String(a.input.annual_revenue || a.enriched.annual_revenue || "").trim()), 5, async (a) => {
      const c = await blitzCompany(a.domain, a.input.company_linkedin_url || a.enriched.company_linkedin_url || "").catch(() => null);
      if (c?.annual_revenue) { a.enriched.annual_revenue = c.annual_revenue; got += 1; }
      if (c?.company_linkedin_url && !a.input.company_linkedin_url && !a.enriched.company_linkedin_url) a.enriched.company_linkedin_url = c.company_linkedin_url;
    });
    gateRanges(run, accts);
    if (got) { await chargePremium(run, accts); await saveAccts(run.id, accts); run.counts.researched = (run.counts.researched || 0) + got; }
    await markTried(run.id, accts.filter((a) => !a.excluded).map((a) => a.domain), ["annual_revenue"]);
  }
  const fields = researchFields(run).filter((f) => f.key !== "technologies" && want(f.key));
  if (fields.length === 0) { await settleScan(); return; }
  const todo = accts.filter((a) => !a.excluded && fields.some((f) => !String(a.input[f.key] || a.enriched[f.key] || a.estimated[f.key] || "").trim()));
  if (todo.length === 0) { await settleScan(); return; }
  if (!isLlmLive() && !geminiReady()) { await settleScan(); t.error = "Research isn't available on this server"; return; }
  const byDomain = new Map(todo.map((a) => [a.domain, a]));
  const missing = (a: AcctDoc, k: string) => !String(a.input[k] || a.enriched[k] || a.estimated[k] || "").trim();
  const viaGemini = (k: string) => geminiReady() && !!GEMINI_RESEARCH[k];
  const geminiModels = Array.from(new Set(fields.filter((f) => viaGemini(f.key)).map((f) => GEMINI_RESEARCH[f.key])));
  const groups = [
    ...geminiModels.map((m) => ({ model: "gemini" as const, gemini: m, fields: fields.filter((f) => viaGemini(f.key) && GEMINI_RESEARCH[f.key] === m) })),
    { model: "sonnet" as const, gemini: "", fields: fields.filter((f) => SONNET_RESEARCH.has(f.key) && !viaGemini(f.key)) },
    { model: "haiku" as const, gemini: "", fields: fields.filter((f) => !SONNET_RESEARCH.has(f.key) && !viaGemini(f.key)) },
  ].filter((g) => g.fields.length > 0 && (g.model === "gemini" || isLlmLive()));
  const results = await Promise.allSettled(groups.map(async (g) => {
    const list = todo.filter((a) => g.fields.some((f) => missing(a, f.key)));
    if (list.length === 0) return 0;
    const companies = list.map((a) => ({ domain: a.domain, name: a.name || a.input.company_name || a.domain, industry: a.input.industry || a.enriched.industry || "", country: a.input.country || a.enriched.country || "" }));
    const system = "You are a B2B company researcher. For each company you are given, find the requested facts. Search the web when you are unsure. Use null when you can't find a value; never invent precise numbers. Keep each value short.";
    const user = `Fields:\n${g.fields.map((f) => `- ${f.key}: ${f.label} (${f.hint})`).join("\n")}\n\nCompanies:\n${JSON.stringify(companies)}\n\nReturn {"results":[{"domain":"...","values":{"<field key>":"<value or null>"}}]} with one entry per company.`;
    const viaLlm = (model: "sonnet" | "haiku") => llm({ model, webSearch: Math.min(10, list.length * 2), maxTokens: 4000, jsonOnly: true, mockOutput: "{\"results\":[]}", system, user });
    const fallback = g.fields.some((f) => SONNET_RESEARCH.has(f.key)) ? "sonnet" as const : "haiku" as const;
    let out: { text: string; error?: string } = g.model === "gemini"
      ? await gemini({ system, user: `${user}\n\nReturn ONLY valid JSON. No prose, no markdown fences.`, maxTokens: 4000, model: g.gemini })
      : await viaLlm(g.model);
    if (g.model === "gemini" && (out.error || !out.text.includes("{")) && isLlmLive()) out = await viaLlm(fallback);
    if (out.error) throw new Error(out.error);
    const at = out.text.lastIndexOf("{\"results\"");
    const text = out.text.slice(at >= 0 ? at : out.text.indexOf("{"), out.text.lastIndexOf("}") + 1);
    const parsed = (JSON.parse(text || "{}") as { results?: Array<{ domain?: string; values?: Record<string, unknown> }> }).results || [];
    let got = 0;
    for (const r of parsed) {
      const a = byDomain.get(normalizeDomain(String(r.domain || "")));
      if (!a) continue;
      for (const f of g.fields) {
        const raw = cleanValue(r.values?.[f.key]);
        const s = f.key === "business_type" ? businessModels(raw).join(", ") : raw;
        if (!s || /^(null|unknown|n\/a|none|-)$/i.test(s) || !missing(a, f.key)) continue;
        a.estimated[f.key] = s.slice(0, 200);
        got += 1;
      }
    }
    await markTried(run.id, list.map((a) => a.domain), g.fields.map((f) => f.key));
    return got;
  }));
  const n = results.reduce((sum, r) => sum + (r.status === "fulfilled" ? r.value : 0), 0);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  gateRanges(run, Array.from(byDomain.values()));
  await chargePremium(run, Array.from(byDomain.values()));
  await saveAccts(run.id, Array.from(byDomain.values()));
  run.counts.researched = (run.counts.researched || 0) + n;
  await settleScan();
  if (failed) throw failed.reason;
}

async function askResearch(subjects: unknown[], fields: Array<{ key: string; label: string; hint: string }>, what: string): Promise<Array<{ id?: string; values?: Record<string, unknown> }>> {
  const out = await llm({
    model: "haiku", webSearch: Math.min(10, subjects.length * 2), maxTokens: 4000, jsonOnly: true, mockOutput: "{\"results\":[]}",
    system: `You are a B2B researcher. For each ${what} you are given, find the requested facts. Search the web when you are unsure. Use null when you can't find a value; never invent precise numbers. Keep each value short.`,
    user: `Fields:\n${fields.map((f) => `- ${f.key}: ${f.label} (${f.hint})`).join("\n")}\n\n${what}s:\n${JSON.stringify(subjects)}\n\nReturn {"results":[{"id":"...","values":{"<field key>":"<value or null>"}}]} with one entry per ${what}, using the id given.`,
  });
  if (out.error) throw new Error(out.error);
  const at = out.text.lastIndexOf("{\"results\"");
  const text = out.text.slice(at >= 0 ? at : out.text.indexOf("{"), out.text.lastIndexOf("}") + 1);
  return (JSON.parse(text || "{}") as { results?: Array<{ id?: string; values?: Record<string, unknown> }> }).results || [];
}

async function researchLeads(run: Run, t: Task) {
  const fields = leadResearchFields(run).map((f) => ({ ...f, hint: f.label }));
  if (fields.length === 0 || !isLlmLive()) return;
  const leads = (await BuildLead.find({ runId: run.id, key: { $in: t.domains } }).lean<LeadDoc[]>()).map(fixLead)
    .filter((l) => fields.some((f) => !String(l.input[f.key] || l.enriched[f.key] || "").trim()));
  if (leads.length === 0) return;
  const subjects = leads.map((l, i) => ({ id: String(i), name: l.input.full_name || `${l.input.first_name || ""} ${l.input.last_name || ""}`.trim(), title: l.input.job_title || "", company: l.input.company_name || "", domain: l.accountDomain, linkedin: l.input.linkedin_url || l.enriched.linkedin_url || "" }));
  const results = await askResearch(subjects, fields, "person");
  let n = 0;
  for (const r of results) {
    const l = leads[Number(r.id)];
    if (!l) continue;
    const set: Record<string, string> = {};
    for (const f of fields) {
      const v = r.values?.[f.key];
      const s = cleanValue(v);
      if (!s || /^(null|unknown|n\/a|none|-)$/i.test(s) || String(l.input[f.key] || l.enriched[f.key] || "").trim()) continue;
      set[`enriched.${f.key}`] = s.slice(0, 200);
      n += 1;
    }
    if (Object.keys(set).length) await BuildLead.updateOne({ runId: run.id, key: l.key }, { $set: set });
  }
  run.counts.researched = (run.counts.researched || 0) + n;
}

const PROFILE_CHUNK = 20;

async function queueProfiles(run: Run): Promise<number> {
  const want = run.profileFields || {};
  if (!blitzReady()) { if (want.leads?.length || want.accounts?.length) run.counts.profilesUnavailable = 1; return 0; }
  const before = run.tasks.length;
  const queued = new Set(run.tasks.filter((t) => t.kind === "profiles" || t.kind === "company_profiles").flatMap((t) => t.domains));
  const task = (kind: Task["kind"], domains: string[]): Task => ({ id: uid(), kind, domains, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
  if (want.leads?.length) {
    const leads = await BuildLead.find({ runId: run.id, $or: [{ "input.linkedin_url": { $nin: ["", null] } }, { "enriched.linkedin_url": { $nin: ["", null] } }] }).select("key accountDomain").lean<Array<{ key: string; accountDomain: string }>>();
    const excluded = new Set(await BuildAccount.distinct("domain", { runId: run.id, excluded: { $ne: "" } }));
    const keys = leads.filter((l) => !excluded.has(l.accountDomain) && !queued.has(l.key)).map((l) => l.key);
    for (const c of chunks(keys, PROFILE_CHUNK)) run.tasks.push(task("profiles", c));
  }
  if (want.accounts?.length) {
    const domains = (await BuildAccount.find({ runId: run.id, excluded: "" }).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain).filter((d) => !queued.has(d));
    for (const c of chunks(domains, PROFILE_CHUNK)) run.tasks.push(task("company_profiles", c));
  }
  return run.tasks.length - before;
}

const IN_PROCESS = new Set<Task["kind"]>(["score", "extras", "lead_extras", "emails", "phones", "profiles", "company_profiles"]);
const PARALLEL: Partial<Record<Task["kind"], number>> = { extras: 10, lead_extras: 10, emails: 5, phones: 5, profiles: 4, company_profiles: 4 };
const LEASE_MS = 90_000;
const STALL_MS = 45 * 60_000;

async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<void>) {
  for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map(fn));
}

async function leadProfiles(run: Run, t: Task) {
  const want = new Set(run.profileFields?.leads || []);
  const leads = (await BuildLead.find({ runId: run.id, key: { $in: t.domains } }).lean<LeadDoc[]>()).map(fixLead);
  let n = 0;
  await pool(leads, 10, async (l) => {
    const li = l.input.linkedin_url || l.enriched.linkedin_url || "";
    const got = await blitzPerson(li);
    if (!got) return;
    const set: Record<string, string> = {};
    for (const [k, v] of Object.entries(got)) if ((want.has(k) || k === "photo_url") && v && !String(l.input[k] || l.enriched[k] || "").trim()) set[`enriched.${k}`] = v;
    if (Object.keys(set).length) { await BuildLead.updateOne({ runId: run.id, key: l.key }, { $set: set }); n += 1; }
  });
  run.counts.profilesRead = (run.counts.profilesRead || 0) + n;
}

async function companyProfiles(run: Run, t: Task) {
  const want = new Set(run.profileFields?.accounts || []);
  const accts = await loadAccts(run.id, t.domains);
  let n = 0;
  await pool(accts, 10, async (a) => {
    const got = await blitzCompany(a.domain, a.input.company_linkedin_url || a.enriched.company_linkedin_url || "");
    if (!got) return;
    let touched = false;
    for (const [k, v] of Object.entries(got)) {
      if (!v || String(a.input[k] || a.enriched[k] || "").trim()) continue;
      if (want.has(k) || (wantAcct(run, k) && ACCOUNT_FIELDS.some((f) => f.key === k && !f.optional))) { a.enriched[k] = v; touched = true; }
    }
    if (touched) n += 1;
  });
  await saveAccts(run.id, accts);
  run.counts.companiesRead = (run.counts.companiesRead || 0) + n;
}

async function enrichEmails(run: Run, t: Task, kind: "email" | "phone" = "email") {
  const field = kind;
  const pend = kind === "email" ? { key: "emailPendingKey", at: "emailPendingAt", count: "emailsPending" } : { key: "phonePendingKey", at: "phonePendingAt", count: "phonesPending" };
  const found = kind === "email" ? { n: "emailsFound", credits: "emailCredits" } : { n: "phonesFound", credits: "phoneCredits" };
  const leads = (await BuildLead.find({ runId: run.id, key: { $in: t.domains } }).lean<LeadDoc[]>()).map(fixLead).filter((l) => !l.input[field] && !l.enriched[field]);
  let stop = false;
  const one = async (l: LeadDoc) => {
    if (stop) { run.counts.creditsShort = (run.counts.creditsShort || 0) + 1; return; }
    const name = l.input.full_name || `${l.input.first_name || ""} ${l.input.last_name || ""}`.trim();
    const input = { linkedin: l.input.linkedin_url || l.enriched.linkedin_url || "", name, company: l.input.company_name || "", domain: l.accountDomain || l.input.company_domain || "", title: l.input.job_title || "" };
    const r = await reveal({ companyId: run.companyId, actor: run.actor, projectId: run.projectId, kind, input, wait: 0, origin: "list" });
    if (r.status === "locked") { stop = true; return; }
    if (r.status === "no_credits") { stop = true; run.counts.creditsShort = (run.counts.creditsShort || 0) + 1; return; }
    if (r.status === "pending") {
      const key = contactKeyOf(input);
      if (key) {
        await BuildLead.updateOne({ runId: run.id, key: l.key }, { $set: { [pend.key]: key, [pend.at]: new Date() } });
        run.counts[pend.count] = (run.counts[pend.count] || 0) + 1;
      }
      return;
    }
    if (r.status === "revealed" && r.value) {
      await BuildLead.updateOne({ runId: run.id, key: l.key }, { $set: { [`enriched.${field}`]: r.value } });
      run.counts[found.n] = (run.counts[found.n] || 0) + 1;
      run.counts[found.credits] = (run.counts[found.credits] || 0) + (r.credits || 0);
    }
  };
  for (const c of chunks(leads, 8)) await Promise.all(c.map(one));
}

const PENDING_EMAIL_MAX_MS = 6 * 60_000;

async function collectPending(run: Run, kind: "email" | "phone"): Promise<number> {
  const pk = kind === "email" ? "emailPendingKey" : "phonePendingKey";
  const pa = kind === "email" ? "emailPendingAt" : "phonePendingAt";
  const found = kind === "email" ? { n: "emailsFound", credits: "emailCredits", pending: "emailsPending" } : { n: "phonesFound", credits: "phoneCredits", pending: "phonesPending" };
  const waiting = (await BuildLead.find({ runId: run.id, [pk]: { $nin: ["", null] } }).select(`key ${pk} ${pa}`).lean<Array<Record<string, unknown>>>())
    .map((w) => ({ key: String(w.key), pendingKey: String(w[pk] || ""), at: w[pa] as Date | null | undefined }));
  if (waiting.length === 0) { run.counts[found.pending] = 0; return 0; }
  const rows = await revealedFor(run.companyId, Array.from(new Set(waiting.map((w) => w.pendingKey))));
  const byKey = new Map(rows.filter((r) => r.kind === kind).map((r) => [r.contactKey, r]));
  let left = 0;
  for (const w of waiting) {
    const rec = byKey.get(w.pendingKey);
    const expired = !w.at || Date.now() - new Date(w.at).getTime() > PENDING_EMAIL_MAX_MS;
    if (rec?.status === "revealed" && rec.value) {
      await BuildLead.updateOne({ runId: run.id, key: w.key }, { $set: { [`enriched.${kind}`]: rec.value, [pk]: "" } });
      run.counts[found.n] = (run.counts[found.n] || 0) + 1;
      run.counts[found.credits] = (run.counts[found.credits] || 0) + (rec.credits || 0);
    } else if ((rec && rec.status !== "pending") || expired) {
      await BuildLead.updateOne({ runId: run.id, key: w.key }, { $set: { [pk]: "" } });
    } else left += 1;
  }
  run.counts[found.pending] = left;
  return left;
}

async function addFoundLeads(run: Run, all: LeadDoc[]) {
  if (all.length === 0) return 0;
  const domains = Array.from(new Set(all.map((l) => l.accountDomain)));
  const uploaded = (await BuildLead.find({ runId: run.id, source: "uploaded", accountDomain: { $in: domains } }).lean<LeadDoc[]>()).map(fixLead);
  const merges: Array<Record<string, unknown>> = [];
  const leads: LeadDoc[] = [];
  for (const l of all) {
    const nk = nameKey(l.input.full_name || "");
    const hit = nk ? uploaded.find((u) => u.accountDomain === l.accountDomain && nameKey(u.input.full_name || `${u.input.first_name || ""} ${u.input.last_name || ""}`) === nk) : undefined;
    if (!hit) { leads.push(l); continue; }
    const enriched = { ...hit.enriched };
    if (!hit.input.linkedin_url && !enriched.linkedin_url && l.input.linkedin_url) enriched.linkedin_url = l.input.linkedin_url;
    if (!hit.input.job_title && !enriched.job_title && l.input.job_title) enriched.job_title = l.input.job_title;
    if (Object.keys(enriched).length !== Object.keys(hit.enriched).length) {
      hit.enriched = enriched;
      merges.push({ updateOne: { filter: { runId: run.id, key: hit.key }, update: { $set: { enriched } } } });
    }
  }
  if (merges.length) await BuildLead.bulkWrite(merges as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });
  if (leads.length === 0) return 0;
  const prior = await BuildLead.find({ runId: run.id, key: { $in: leads.map((l) => l.key) } }).select("key accountDomain").lean<Array<{ key: string; accountDomain: string }>>();
  const moves = prior.filter((x) => isJunkDomain(x.accountDomain)).map((x) => ({ x, l: leads.find((l) => l.key === x.key && !isJunkDomain(l.accountDomain)) })).filter((m): m is { x: { key: string; accountDomain: string }; l: LeadDoc } => !!m.l);
  if (moves.length) await BuildLead.bulkWrite(moves.map(({ l }) => ({ updateOne: { filter: { runId: run.id, key: l.key }, update: { $set: { accountDomain: l.accountDomain, "input.company_domain": l.accountDomain, "input.company_name": l.input.company_name } } } })) as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });
  const existing = new Set(prior.map((x) => x.key));
  const firstByKey = new Map<string, LeadDoc>();
  for (const l of leads) if (!existing.has(l.key) && !firstByKey.has(l.key)) firstByKey.set(l.key, l);
  const fresh = Array.from(firstByKey.values());
  if (fresh.length === 0) return moves.length;
  const kept = await chargePeople(run, fresh);
  if (kept.length === 0) return moves.length;
  const res = await BuildLead.bulkWrite(kept.map((l) => ({
    updateOne: {
      filter: { runId: run.id, key: l.key },
      update: { $setOnInsert: { companyId: run.companyId, projectId: run.projectId, key: l.key, accountDomain: l.accountDomain, source: "found", input: l.input, enriched: {} } },
      upsert: true,
    },
  })) as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });
  return (res.upsertedCount || 0) + moves.length;
}

const PEOPLE_KEY = "people";

async function chargePeople(run: Run, leads: LeadDoc[]): Promise<LeadDoc[]> {
  const domains = Array.from(new Set(leads.map((l) => l.accountDomain).filter(Boolean)));
  if (!domains.length) return leads;
  const paidBefore = new Set((await BuildAccount.find({ runId: run.id, domain: { $in: domains }, premiumCharged: PEOPLE_KEY }).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain));
  const hadLeads = new Set((await BuildLead.distinct("accountDomain", { runId: run.id, source: "found", accountDomain: { $in: domains } })).map(String));
  const due = domains.filter((d) => !paidBefore.has(d) && !hadLeads.has(d));
  if (!due.length) return leads;
  const got = await spendUpTo(run.companyId, peopleCredits(due.length), run.actor || "", { feature: "Lists", action: "Finding people", description: run.name });
  const n = Math.min(due.length, Math.floor(got / CREDIT_RATES.peoplePerCompany + 1e-6));
  const spare = Math.round((got - peopleCredits(n)) * 1000) / 1000;
  if (spare > 0) await refundCredits(run.companyId, 0, spare, run.actor || "");
  const paid = due.slice(0, n), unpaid = new Set(due.slice(n));
  if (paid.length) await BuildAccount.updateMany({ runId: run.id, domain: { $in: paid } }, { $addToSet: { premiumCharged: PEOPLE_KEY } });
  run.counts.peopleCompanies = (run.counts.peopleCompanies || 0) + paid.length;
  run.counts.peopleCredits = (run.counts.peopleCredits || 0) + peopleCredits(paid.length);
  run.counts.creditsUsed = (run.counts.creditsUsed || 0) + peopleCredits(paid.length);
  if (unpaid.size) run.counts.peopleUnpaid = (run.counts.peopleUnpaid || 0) + unpaid.size;
  return leads.filter((l) => !unpaid.has(l.accountDomain));
}

async function taskBody(run: Run, t: Task, companyName: string): Promise<{ flow: "fresh-search" | "score-and-leads" | "leads" | "discover" | "mau"; body: Record<string, unknown> } | null> {
  if (t.kind === "fresh") {
    const icp = icpBody(run, companyName);
    delete icp.role_groups;
    delete icp.region;
    const known = (await BuildAccount.distinct("domain", { runId: run.id })).map(String).filter(Boolean).slice(0, 50000);
    const first = (run.batches || 1) === 1 && !run.discoverState && (run.counts.discovered || 0) === 0;
    const room = await isFreePlan(run.companyId) ? Math.max(1, FREE_PLAN.discoverAccounts - (run.counts.discovered || 0)) : DISCOVER_BATCH;
    const limit = capLimit(run, Math.max(1, Math.min(room, testLimits().discover_limit ?? (first ? FIRST_CHUNK : DISCOVER_BATCH))));
    return {
      flow: "discover",
      body: {
        ...icp, limit, min_score: MIN_SCORE, exclude_domains: known,
        score_top: 0,
        ...(includedLocations(run.icp).length ? { company_countries: backendCountries(includedLocations(run.icp)) } : {}),
        ...(run.discoverState ? { state: unpackState(run.discoverState) } : {}),
      },
    };
  }
  const accts = await loadAccts(run.id, t.domains);
  const companies = accts.map((a) => ({ company_name: a.name || a.input.company_name || a.domain, domain: a.domain, ...(a.input.company_linkedin_url || a.enriched.company_linkedin_url ? { company_linkedin_url: a.input.company_linkedin_url || a.enriched.company_linkedin_url } : {}) }));
  if (companies.length === 0) return null;
  if (t.kind === "score") {
    return { flow: "score-and-leads", body: { ...icpBody(run, companyName), companies: companies.map(({ company_name, domain }) => ({ company_name, domain })), min_score: MIN_SCORE, find_leads: !run.leadMode, enrich: true, limits: { max_companies_for_leads: 15, max_people_per_company: leadsPerAccount(run.icp) } } };
  }
  if (t.kind === "mau") {
    return { flow: "mau", body: { label: `${run.name || "Data Builder"} website traffic`, companies: accts.map((a) => ({ company_name: a.name || a.input.company_name || a.domain, domain: a.domain, employees: a.input.employee_count || a.enriched.employee_count || a.estimated.employee_count || "" })) } };
  }
  if (t.kind === "leads" && t.relaxed) {
    return { flow: "leads", body: { label: `${run.name || "Data Builder"} wider`, companies, personas: relaxedPersonas(run), ...(run.icp.leadLocations?.length ? { region: run.icp.leadLocations.join(", ") } : {}), limits: { max_people_per_company: leadsPerAccount(run.icp) } } };
  }
  if (t.kind === "leads") {
    return { flow: "leads", body: { label: run.name || "Data Builder", companies, personas: await personasFor(run), ...(run.icp.leadLocations?.length ? { region: run.icp.leadLocations.join(", ") } : {}), limits: { max_people_per_company: leadsPerAccount(run.icp) } } };
  }
  const gaps = (await BuildLead.find({ runId: run.id, source: "uploaded", accountDomain: { $in: t.domains } }).lean<LeadDoc[]>()).map(fixLead);
  const titles = Array.from(new Set(gaps.map((g) => String(g.input.job_title || "").trim()).filter(Boolean))).slice(0, 12);
  if (titles.length === 0) return null;
  return { flow: "leads", body: { label: `${run.name || "Data Builder"} LinkedIn`, companies, role_groups: `MATCH: ${titles.join(", ")}`, limits: { max_people_per_company: LEADS_PER_ACCOUNT } } };
}

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

const lookalikeOf = (run: Run) => (run.journey === "generate" && run.icp?.lookalike?.domain && solrConfigured() ? run.icp.lookalike : null);
const unlimitedLookalike = async (run: Run) => lookalikeOf(run) != null && (await hasUnlimitedLookalikes(run.companyId));

async function continueDiscovery(run: Run, t: Task) {
  if (t.kind === "fresh" && !run.discoverExhausted && ((run.batches || 1) < MAX_DISCOVER_BATCHES || (searchesDatabase(run) && capOf(run) !== null) || (await unlimitedLookalike(run))) && await keepDiscovering(run)) {
    run.batches = (run.batches || 1) + 1;
    await BuildRun.updateOne({ id: run.id }, { $set: { batches: run.batches } });
    run.tasks.push({ id: uid(), kind: "fresh", domains: [], jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
  }
}

const LOOKALIKE_STEP = 200;

const searchesDatabase = (run: Pick<Run, "journey" | "icp">) => run.journey === "generate" && !run.icp?.lookalike?.domain && !!run.icp?.industries?.length && solrConfigured();

function rangeGate(run: Pick<Run, "journey" | "icp" | "context">): { icp: Icp | undefined; sellsTo?: unknown } {
  if (!searchesDatabase(run)) return { icp: run.icp, sellsTo: run.context?.sellsTo };
  const { mauMin, mauMax, storesMin, storesMax } = run.icp;
  return { icp: { mauMin, mauMax, storesMin, storesMax } };
}

async function databaseBatch(run: Run, t: Task) {
  const state = (unpackState(run.discoverState) || {}) as { solrOffset?: number };
  const offset = Number(state.solrOffset) || 0;
  const first = offset === 0 && (run.counts.discovered || 0) === 0;
  const room = await isFreePlan(run.companyId) ? Math.max(1, FREE_PLAN.discoverAccounts - (run.counts.discovered || 0)) : DISCOVER_BATCH;
  const limit = capLimit(run, Math.max(1, Math.min(room, testLimits().discover_limit ?? (first ? FIRST_CHUNK : DISCOVER_BATCH))));
  t.attempts += 1;
  const criteria = criteriaFrom(run.icp as unknown as IcpLike);
  criteria.excludeJunk = true;
  let out: Awaited<ReturnType<typeof searchSolr>>;
  try {
    out = await searchSolr(criteria, offset, limit);
  } catch (e) {
    t.error = e instanceof Error ? e.message : String(e);
    if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); run.errors.push(`fresh: ${t.error}`); }
    return;
  }
  run.counts.searched = (run.counts.searched || 0) + out.hits.length;
  run.discoverState = { solrOffset: offset + out.hits.length, via: "solr" };
  run.discoverExhausted = out.hits.length < limit;
  run.discoverTotal = Math.max(run.discoverTotal || 0, out.total ?? out.atLeast ?? 0);
  await BuildRun.updateOne({ id: run.id }, { $set: { discoverState: packState(run.discoverState), discoverExhausted: run.discoverExhausted, discoverTotal: run.discoverTotal } });
  if (out.hits.length === 0) { t.status = "done"; t.endedAt = new Date(); t.progress = ""; return; }
  const companies: LeadgenCompany[] = out.hits.map((h, i) => ({
    company_name: h.name, domain: h.domain, industry: h.industry || null, employee_count: h.employees,
    location: [h.city, h.country ? countryName(h.country) : ""].filter(Boolean).join(", ") || null,
    profile_estimated: true, company_linkedin: h.linkedinUrl || null,
    score: Math.max(1, 100 - Math.floor((offset + i) / 10)),
  }));
  t.status = "running"; t.startedAt = t.startedAt || new Date();
  const shortBefore = run.counts.creditsShort || 0;
  await applyResults(run, t, [], companies);
  if ((run.counts.creditsShort || 0) > shortBefore) {
    run.discoverState = { solrOffset: offset, via: "solr" };
    run.discoverExhausted = false;
    await BuildRun.updateOne({ id: run.id }, { $set: { discoverState: packState(run.discoverState), discoverExhausted: false } });
    t.error = "credits";
  } else await continueDiscovery(run, t);
  t.status = "done"; t.endedAt = new Date(); t.progress = "";
}

async function chargeLookalike(run: Run, n: number): Promise<number> {
  if (n <= 0) return 0;
  if (!CREDIT_RATES.lookalikePerCompany || (await hasUnlimitedLookalikes(run.companyId))) return n;
  const billed = run.counts.lookalikeBilled || 0, creditsSoFar = run.counts.lookalikeCredits || 0;
  const want = lookalikeCredits(n);
  const got = want > 0 ? await spendUpTo(run.companyId, want, run.actor || "", { feature: "Lists", action: "Look-alike companies", description: run.name }) : 0;
  const covered = Math.max(0, Math.min(n, Math.floor(got / CREDIT_RATES.lookalikePerCompany + 1e-6)));
  const paid = lookalikeCredits(covered);
  if (got - paid > 0.0005) await refundCredits(run.companyId, 0, Math.round((got - paid) * 1000) / 1000, run.actor || "");
  run.counts.lookalikeBilled = billed + covered;
  run.counts.lookalikeCredits = creditsSoFar + paid;
  run.counts.creditsUsed = (run.counts.creditsUsed || 0) + paid;
  return covered;
}

async function lookalikeBatch(run: Run, t: Task) {
  const seed = lookalikeOf(run)!;
  const state = (unpackState(run.discoverState) || {}) as { solrOffset?: number; task?: string; taken?: number };
  const offset = Number(state.solrOffset) || 0;
  const taken = state.task === t.id ? Number(state.taken) || 0 : 0;
  const first = offset === 0 && (run.counts.discovered || 0) === 0;
  const room = !(await unlimitedLookalike(run)) && await isFreePlan(run.companyId) ? Math.max(1, FREE_PLAN.discoverAccounts - (run.counts.discovered || 0)) : DISCOVER_BATCH;
  const quota = Math.max(1, Math.min(room, testLimits().discover_limit ?? (first ? FIRST_CHUNK : run.scoring ? CHUNK : DISCOVER_BATCH)));
  const limit = capLimit(run, run.scoring ? quota : Math.max(1, Math.min(LOOKALIKE_STEP, quota - taken)));
  t.attempts += 1;
  let found: Awaited<ReturnType<typeof findLookalikes>>;
  try {
    found = await findLookalikes(seed, { offset, limit, companyId: run.companyId, ...lookalikeGeo(run.icp), staffIn: countryCodesOf(withoutAny(run.icp.staffLocations)), staffMinPct: staffMinPct(run.icp.staffMinPct), avoidStaffIn: countryCodesOf(withoutAny(run.icp.excludeStaffLocations)), avoidStaffMinPct: staffMinPct(run.icp.staffMinPct), sizeMin: run.icp.sizeMin ?? null, sizeMax: run.icp.sizeMax ?? null });
  } catch (e) {
    t.error = e instanceof Error ? e.message : String(e);
    if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); run.errors.push(`fresh: ${t.error}`); }
    return;
  }
  run.counts.searched = (run.counts.searched || 0) + found.companies.length;
  const nowTaken = taken + found.companies.length;
  run.discoverState = { solrOffset: offset + found.companies.length, via: found.via, task: t.id, taken: nowTaken };
  run.discoverExhausted = found.companies.length < limit;
  run.discoverTotal = Math.max(run.discoverTotal || 0, found.total);
  await BuildRun.updateOne({ id: run.id }, { $set: { discoverState: packState(run.discoverState), discoverExhausted: run.discoverExhausted, discoverTotal: run.discoverTotal } });
  if (found.companies.length === 0) { t.status = "done"; t.endedAt = new Date(); t.progress = ""; return; }
  const covered = await chargeLookalike(run, found.companies.length);
  if (covered < found.companies.length) {
    run.counts.creditsShort = (run.counts.creditsShort || 0) + (found.companies.length - covered);
    run.discoverExhausted = true;
    found.companies = found.companies.slice(0, covered);
    if (covered === 0) { t.status = "done"; t.endedAt = new Date(); t.error = "credits"; t.progress = ""; return; }
  }
  const companies: LeadgenCompany[] = found.companies.map((c, i) => {
    const local = run.scoring ? fitScore(run.icp, run.context || {}, { enriched: { industry: c.industry || "", employee_count: c.employees ? String(c.employees) : "", country: c.country ? countryName(c.country) : "" }, hqCountry: c.country || "" }, MIN_SCORE) : null;
    return {
      company_name: c.name, domain: c.domain, industry: c.industry || null, employee_count: c.employees,
      location: c.country ? countryName(c.country) : null, profile_estimated: true, company_linkedin: c.linkedin || null,
      ...(local ? { score: local.score, confidence: local.confidence, passed_threshold: local.passed, reason: local.reason } : { score: typeof c.match === "number" ? Math.max(1, c.match) : Math.max(1, 100 - Math.floor((offset + i) / 10)), ...(c.reason ? { reason: c.reason } : {}) }),
    };
  });
  t.status = "running"; t.startedAt = t.startedAt || new Date();
  await applyResults(run, t, [], companies);
  if (!run.discoverExhausted && nowTaken < quota && capLeft(run) > 0) {
    t.status = "pending";
    t.attempts = 0;
    t.progress = `Found ${nowTaken.toLocaleString("en-US")} companies like the one you picked`;
    return;
  }
  await continueDiscovery(run, t);
  t.status = "done"; t.endedAt = new Date(); t.progress = "";
}

const BUYER_CHUNK = 40;

async function classifyBuyers(list: AcctDoc[]): Promise<Map<string, BuyerModel>> {
  const out = new Map<string, BuyerModel>();
  if (list.length === 0 || (!geminiReady() && !isLlmLive())) return out;
  const system = "You classify companies by who their main paying customers are. Answer B2B when the company mainly sells to businesses, B2C when it mainly sells to consumers, B2B2C when it mainly reaches consumers through business partners (embedded insurance, white-label lending, co-branded cards, loyalty programmes run for brands), and Unknown when you do not recognise the company. Consumer apps are B2C even when they also take payments from merchants or run ads: payment wallets and UPI apps (PhonePe, Paytm, Google Pay), consumer lending and investing apps, neobanks for individuals, D2C and retail brands, e-commerce marketplaces for shoppers, food and grocery delivery, travel booking, gaming, media and streaming. Payment gateways, SaaS, IT services, B2B marketplaces, wholesalers and agencies are B2B. Return only JSON.";
  await Promise.all(chunks(list, BUYER_CHUNK).map(async (part) => {
    const companies = part.map((a) => ({ domain: a.domain, name: a.name || a.input.company_name || a.domain, industry: a.input.industry || a.enriched.industry || "", about: String(a.reason || "").slice(0, 200) }));
    const user = `Companies:\n${JSON.stringify(companies)}\n\nReturn {"results":[{"domain":"...","buyer":"B2B|B2C|B2B2C|Unknown"}]} with one entry per company.`;
    let res: { text: string; error?: string } = geminiReady() ? await gemini({ system, user, search: false, json: true, maxTokens: 3000, model: "gemini-3.5-flash-lite" }) : { text: "", error: "no gemini" };
    if ((res.error || !res.text.includes("{")) && isLlmLive()) res = await llm({ model: "haiku", maxTokens: 3000, jsonOnly: true, mockOutput: "{\"results\":[]}", system, user });
    if (res.error) return;
    try {
      const raw = res.text.trim();
      const parsed = JSON.parse(raw.startsWith("[") ? raw : raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1) || "{}") as Array<{ domain?: string; buyer?: string }> | { results?: Array<{ domain?: string; buyer?: string }> };
      for (const r of Array.isArray(parsed) ? parsed : parsed.results || []) {
        const d = normalizeDomain(String(r.domain || ""));
        if (d) out.set(d, buyerModelOf(r.buyer));
      }
    } catch { return; }
  }));
  return out;
}

const restrictsModel = (sellsTo: unknown) => { const l = sellsToList(sellsTo); return l.length > 0 && l.length < 3; };

export async function guardSellsTo(run: Run, accts: AcctDoc[]): Promise<string[]> {
  const sellsTo = sellsToList(run.context?.sellsTo);
  if (!restrictsModel(sellsTo)) return [];
  const scored = accts.filter((a) => (typeof a.score === "number" || (run.journey === "generate" && !run.scoring)) && !a.excluded);
  const known = (a: AcctDoc) => buyerModelOf(a.buyer || a.input.business_type || a.enriched.business_type || a.estimated.business_type);
  const ask = scored.filter((a) => (run.journey === "generate" || a.passed !== false) && !a.buyer && (!known(a) || known(a) === "B2B2C"));
  const found = await classifyBuyers(ask).catch(() => new Map<string, BuyerModel>());
  const dropped: string[] = [];
  for (const a of scored) {
    const model = found.get(a.domain) || known(a) || "";
    if (model) a.buyer = model;
    if (run.journey === "generate" || !sellsToMismatch(sellsTo, model)) continue;
    const note = `${model} company; you sell to ${sellsTo.join(" and ")} companies.`;
    if (!String(a.reason || "").startsWith(note)) a.reason = `${note} ${a.reason || ""}`.trim();
    a.score = Math.min(a.score as number, 35);
    a.passed = false;
    dropped.push(a.domain);
  }
  return dropped;
}

const RANGE_CRITERIA: Array<{ key: string; kind: NumKind; label: string; min: (i: Icp) => number | null | undefined; max: (i: Icp) => number | null | undefined; money?: boolean; unit?: string }> = [
  { key: "annual_revenue", kind: "revenue", label: "Annual revenue", min: (i) => i.revenueMin, max: (i) => i.revenueMax, money: true },
  { key: "employee_count", kind: "employees", label: "Employee size", min: (i) => i.sizeMin, max: (i) => i.sizeMax, unit: " employees" },
  { key: "mau", kind: "mau", label: "Website traffic", min: (i) => i.mauMin, max: (i) => i.mauMax },
  { key: "store_count", kind: "stores", label: "Store count", min: (i) => i.storesMin, max: (i) => i.storesMax, unit: " stores" },
];

export function outOfRange(icp: Icp | undefined, a: Pick<AcctDoc, "input" | "enriched" | "estimated"> & { buyer?: string }, sellsTo?: unknown): string {
  if (restrictsModel(sellsTo)) {
    const researched = businessModels(a.input?.business_type || a.enriched?.business_type || a.estimated?.business_type);
    const model = researched.length ? buyerModelOf(researched.join(",")) : buyerModelOf(a.buyer);
    if (sellsToMismatch(sellsTo, model)) return `Business model ${model} does not match your Company Profile (you sell to ${sellsToList(sellsTo).join(" and ")} companies)`;
  }
  if (!icp) return "";
  for (const c of RANGE_CRITERIA) {
    const min = c.min(icp) ?? null, max = c.max(icp) ?? null;
    if (min == null && max == null) continue;
    const text = String(a.input?.[c.key] || a.enriched?.[c.key] || a.estimated?.[c.key] || "").trim();
    const r = text ? rangeOf(text, c.kind) : null;
    if (!r) continue;
    const lo = min ?? 0, hi = max ?? Infinity;
    const above = r.lo > hi || (r.lo === hi && r.hi > hi);
    const below = r.hi < lo || (r.hi === lo && r.lo < lo);
    if (!above && !below) continue;
    const fmt = (n: number) => `${fmtCompact(n, c.money) || n.toLocaleString("en-US")}${c.money ? "" : c.unit || ""}`;
    const want = min != null && max != null ? `${fmt(min)} to ${fmt(max)}` : min != null ? `${fmt(min)} or more` : `up to ${fmt(max as number)}`;
    return `${c.label} ${text} is outside your Target Profile (${want})`;
  }
  return "";
}

async function indexFacts(accts: AcctDoc[]): Promise<Map<string, DomainFacts>> {
  if (!solrConfigured() || accts.length === 0) return new Map();
  return solrFactsByDomain(accts.map((a) => a.domain)).catch(() => new Map<string, DomainFacts>());
}

function revenueFrom(accts: AcctDoc[], facts: Map<string, DomainFacts>): number {
  let n = 0;
  for (const a of accts) {
    if (a.excluded || String(a.input.annual_revenue || a.enriched.annual_revenue || "").trim()) continue;
    const rev = facts.get(a.domain)?.revenue;
    if (rev) { a.enriched.annual_revenue = rev; n += 1; }
  }
  return n;
}

const GEMINI_SCORED_BEFORE = new Date("2026-12-17T12:00:00Z");
type PriorFit = { score: number; confidence: "high" | "medium" | "low"; reason: string; passed: boolean };

async function geminiScores(run: Run, domains: string[]): Promise<Map<string, PriorFit>> {
  const out = new Map<string, PriorFit>();
  if (domains.length === 0) return out;
  const rows = await BuildAccount.find({ projectId: run.projectId, domain: { $in: domains }, runId: { $ne: run.id }, score: { $type: "number" } })
    .select("runId domain score confidence reason").lean<Array<{ runId: string; domain: string; score: number; confidence?: string; reason?: string }>>().catch(() => []);
  if (rows.length === 0) return out;
  const prev = await BuildRun.find({ id: { $in: Array.from(new Set(rows.map((r) => r.runId))) }, companyId: run.companyId, createdAt: { $lt: GEMINI_SCORED_BEFORE } })
    .select("id icp context").lean<Array<{ id: string; icp?: Icp; context?: Ctx }>>().catch(() => []);
  const similar = new Set(prev.filter((r) => profileSimilarity(run.icp, run.context || {}, r.icp || {}, r.context || {}) >= 0.5).map((r) => r.id));
  const sums = new Map<string, { n: number; total: number; reason: string; confidence: string }>();
  for (const r of rows) {
    if (!similar.has(r.runId) || /^not scored\b/i.test(String(r.reason || ""))) continue;
    const e = sums.get(r.domain) || { n: 0, total: 0, reason: "", confidence: "" };
    e.n += 1; e.total += r.score; e.reason = e.reason || String(r.reason || ""); e.confidence = e.confidence || String(r.confidence || "");
    sums.set(r.domain, e);
  }
  for (const [d, e] of sums) {
    const score = Math.round(e.total / e.n);
    const confidence = e.confidence === "high" || e.confidence === "medium" || e.confidence === "low" ? e.confidence : "medium";
    out.set(d, { score, confidence, reason: e.reason || `Scored ${score} for a similar Target Profile.`, passed: score >= MIN_SCORE });
  }
  return out;
}

async function scoreDocs(run: Run, accts: AcctDoc[], facts: Map<string, DomainFacts>, scoreNow = false) {
  const prior = await geminiScores(run, accts.filter((a) => !a.excluded).map((a) => a.domain));
  for (const a of accts) {
    if (a.excluded) continue;
    const f = prior.get(a.domain) || fitScore(run.icp, run.context || {}, { ...a, hqCountry: facts.get(a.domain)?.hq || "" }, MIN_SCORE);
    if (run.scoring || scoreNow) { a.score = f.score; a.passed = f.passed; a.confidence = f.confidence; a.reason = f.reason; }
    else a.rank = f.score;
  }
}

async function scoreLocal(run: Run, t: Task) {
  const accts = await loadAccts(run.id, t.domains);
  if (accts.length === 0) return;
  const facts = await indexFacts(accts);
  if (wantAcct(run, "annual_revenue")) revenueFrom(accts, facts);
  profileFrom(run, accts, facts);
  await saveAccts(run.id, accts);
  const prior = await geminiScores(run, accts.map((a) => a.domain));
  const rows: LeadgenCompany[] = accts.map((a) => {
    const f = prior.get(a.domain) || fitScore(run.icp, run.context || {}, { ...a, hqCountry: facts.get(a.domain)?.hq || "" }, MIN_SCORE);
    return { domain: a.domain, company_name: a.name, score: f.score, confidence: f.confidence, reason: f.reason, passed_threshold: f.passed };
  });
  await applyResults(run, t, rows, []);
}

function profileFrom(run: Run, accts: AcctDoc[], facts: Map<string, DomainFacts>) {
  const empty = (a: AcctDoc, k: string) => !String(a.input[k] || a.enriched[k] || a.estimated[k] || "").trim();
  for (const a of accts) {
    const f = facts.get(a.domain);
    if (!f) continue;
    if (f.linkedin && empty(a, "company_linkedin_url")) a.enriched.company_linkedin_url = /^https?:\/\//i.test(f.linkedin) ? f.linkedin : `https://${f.linkedin.replace(/^\/+/, "")}`;
    if (f.industry && wantAcct(run, "industry") && empty(a, "industry")) a.enriched.industry = f.industry;
    if (f.employees && wantAcct(run, "employee_count") && empty(a, "employee_count")) a.estimated.employee_count = String(f.employees);
    if (f.hq && wantAcct(run, "location") && empty(a, "location")) a.estimated.location = [f.city, countryName(f.hq)].filter(Boolean).join(", ");
  }
}

function backendCountries(locations: string[]): string[] {
  return Array.from(new Set(locations.map((l) => { const p = geographyOf([l]).places[0]; return p ? countryName(p.cc) : l; }).filter(Boolean)));
}

const includedLocations = (icp?: Icp) => withoutAny(splitLocations(icp || {}).locations);
const excludedLocations = (icp?: Icp) => splitLocations(icp || {}).excludeLocations;
function lookalikeGeo(icp: Icp) {
  const g = geographyOf(includedLocations(icp)), x = geographyOf(excludedLocations(icp));
  return { ...g, ...(x.countries.length || x.places.length ? { excludeCountries: x.countries, excludePlaces: x.places } : {}) };
}
function locationText(icp?: Icp): string {
  const inc = includedLocations(icp), exc = excludedLocations(icp);
  return [inc.join(", "), exc.length ? `Excluding ${exc.join(", ")}` : ""].filter(Boolean).join(" · ");
}

function gatePlaces(run: Run, accts: AcctDoc[], facts: Map<string, DomainFacts>): string[] {
  if (run.journey !== "generate") return [];
  const exc = excludedLocations(run.icp), x = geographyOf(exc);
  const out = x.countries.length || x.places.length ? gateExcludedPlaces(accts, facts, exc, x.countries, x.places) : [];
  return [...out, ...gateIncludedPlaces(run, accts, facts, includedLocations(run.icp))];
}

function hqInside(a: AcctDoc, f: DomainFacts | undefined, countries: string[], places: ReturnType<typeof geographyOf>["places"]): boolean {
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (f?.hq) return countries.includes(f.hq) || cityMatches(places, f.hq, f.city);
  const text = ` ${norm(String(a.input.location || a.enriched.location || ""))} `;
  const cc = countryCode(String(a.input.country || a.enriched.country || "").trim());
  return (!!cc && countries.includes(cc)) || places.some((p) => p.cities.some((c) => norm(c) && text.includes(` ${norm(c)} `)));
}

function gateIncludedPlaces(run: Run, accts: AcctDoc[], facts: Map<string, DomainFacts>, names: string[]): string[] {
  const { countries, places } = geographyOf(names);
  if (places.length === 0) return [];
  const out: string[] = [];
  for (const a of accts) {
    if (a.excluded) continue;
    const f = facts.get(a.domain);
    if (hqInside(a, f, countries, places)) continue;
    a.excluded = `Company is not located in ${names.join(" or ")}`;
    a.passed = false;
    out.push(a.domain);
  }
  return out;
}

function gateExcludedPlaces(accts: AcctDoc[], facts: Map<string, DomainFacts>, names: string[], countries: string[], places: ReturnType<typeof geographyOf>["places"]): string[] {
  const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const out: string[] = [];
  for (const a of accts) {
    if (a.excluded) continue;
    const f = facts.get(a.domain);
    let inside = false;
    if (f?.hq) inside = countries.includes(f.hq) || cityMatches(places, f.hq, f.city);
    else {
      const text = ` ${norm(String(a.input.location || a.enriched.location || ""))} `;
      const cc = countryCode(String(a.input.country || a.enriched.country || "").trim());
      inside = (!!cc && countries.includes(cc)) || places.some((p) => p.cities.some((c) => norm(c) && text.includes(` ${norm(c)} `)));
    }
    if (!inside) continue;
    a.excluded = `Headquartered in ${names.join(" or ")}, which this list excludes`;
    a.passed = false;
    out.push(a.domain);
  }
  return out;
}

function gateWorkforce(run: Run, accts: AcctDoc[], facts: Map<string, DomainFacts>): string[] {
  const names = withoutAny(run.icp?.staffLocations);
  const codes = countryCodesOf(names);
  const outNames = withoutAny(run.icp?.excludeStaffLocations);
  const outCodes = countryCodesOf(outNames);
  if (run.journey !== "generate" || (codes.length === 0 && outCodes.length === 0)) return [];
  const min = staffMinPct(run.icp?.staffMinPct);
  const out: string[] = [];
  for (const a of accts) {
    if (a.excluded) continue;
    const f = facts.get(a.domain);
    const own = countryCode(String(a.input.country || a.enriched.country || a.input.location || a.enriched.location || "").split(",").pop()?.trim() || "");
    const known: DomainFacts | { staff: string[]; hq: string } | undefined = f || (own ? { staff: [], hq: own } : undefined);
    if (staffAvoided(outCodes, known, min)) {
      a.excluded = `At least ${min}% of the workforce is in ${outNames.join(" or ")}, which this list excludes`;
      a.passed = false;
      out.push(a.domain);
      continue;
    }
    if (staffMatches(codes, known, min)) continue;
    a.excluded = `Fewer than ${min}% of the workforce is known to be in ${names.join(" or ")}`;
    a.passed = false;
    out.push(a.domain);
  }
  return out;
}

function gateRanges(run: Run, accts: AcctDoc[]): string[] {
  if (run.journey !== "generate") return [];
  const out: string[] = [];
  const gate = rangeGate(run);
  for (const a of accts) {
    if (a.excluded) continue;
    const why = outOfRange(gate.icp, a, gate.sellsTo);
    if (!why) continue;
    a.excluded = why;
    a.passed = false;
    out.push(a.domain);
  }
  return out;
}

export async function applyResults(run: Run, t: Task, results: LeadgenCompany[], companies: LeadgenCompany[]) {
  if (t.kind === "mau") {
    const accts = await loadAccts(run.id, t.domains);
    const byDomain = new Map(accts.map((a) => [a.domain, a]));
    let n = 0;
    for (const c of results.length ? results : companies) {
      const a = byDomain.get(normalizeDomain(c.domain || ""));
      if (!a || typeof c.monthly_visits !== "number" || String(a.input.mau || a.enriched.mau || "").trim()) continue;
      a.estimated.mau = `${compact(c.monthly_visits)} monthly visits`;
      n += 1;
    }
    gateRanges(run, accts);
    await chargePremium(run, accts);
    await saveAccts(run.id, accts);
    await markTried(run.id, t.domains, ["mau"]);
    run.counts.researched = (run.counts.researched || 0) + n;
    return;
  }
  if (t.kind === "fresh") {
    const before = new Set((await BuildAccount.find({ runId: run.id }).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain));
    const all = new Map<string, LeadgenCompany>();
    for (const c of [...companies, ...results]) { const d = normalizeDomain(c.domain || ""); if (d) all.set(d, { ...(all.get(d) || {}), ...c }); }
    let docs: AcctDoc[] = [];
    const matched = searchesDatabase(run);
    for (const [d, c] of all) {
      if (!matched && isJunkDomain(d)) continue;
      const a: AcctDoc = { domain: d, name: cleanCompanyName(String(c.company_name || "")) || d, input: { company_name: String(c.company_name || ""), domain: d }, enriched: {}, estimated: {}, score: null, passed: null, contactStatus: "", leadSearched: false, excluded: "", source: "discovered", confidence: "", reason: "" };
      applyCompany(a, c, run);
      docs.push(a);
    }
    const facts = await indexFacts(docs);
    if (wantAcct(run, "annual_revenue")) revenueFrom(docs, facts);
    profileFrom(run, docs, facts);
    const cap = capOf(run);
    if (cap !== null) {
      let added = docs.filter((a) => !before.has(a.domain)).slice(0, Math.max(0, cap - before.size));
      if (!lookalikeOf(run)) {
        const listed = await exclusionCheck(run);
        for (const a of added) a.excluded = a.excluded || listed(a);
        const payable = added.filter((a) => !a.excluded).length;
        const covered = await chargeRows(run, payable);
        if (covered < payable) run.counts.creditsShort = (run.counts.creditsShort || 0) + (payable - covered);
        let paid = 0;
        added = added.filter((a) => a.excluded || ++paid <= covered);
      }
      const keep = new Set(added.map((a) => a.domain));
      docs = docs.filter((a) => before.has(a.domain) || keep.has(a.domain));
      const allowed = new Set(docs.map((a) => a.domain));
      results = results.filter((c) => allowed.has(normalizeDomain(c.domain || "")));
    }
    await scoreDocs(run, docs, facts);
    const sold = matched ? [] : await guardSellsTo(run, docs);
    const dropped = new Set([...gateRanges(run, docs), ...(matched ? [] : [...gateWorkforce(run, docs, facts), ...gatePlaces(run, docs, facts)]), ...sold]);
    if (docs.length) {
      await BuildAccount.bulkWrite(docs.map((a) => ({
        updateOne: { filter: { runId: run.id, domain: a.domain }, update: { $setOnInsert: { companyId: run.companyId, projectId: run.projectId, source: "discovered", input: a.input, batch: run.batches || 1 }, $set: { name: a.name, enriched: a.enriched, estimated: a.estimated, score: a.score, confidence: a.confidence, reason: a.reason, passed: a.passed, contactStatus: a.contactStatus, leadSearched: a.leadSearched, buyer: a.buyer || "", ...(typeof a.rank === "number" ? { rank: a.rank } : {}), ...(a.excluded ? { excluded: a.excluded } : {}) } }, upsert: true },
      })) as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
    }
    if (results.length && results.every((c) => c.contact_status === BLOCKED)) run.leadsBlocked = true;
    const charged = await loadAccts(run.id, docs.map((a) => a.domain));
    await chargePremium(run, charged);
    await saveAccts(run.id, charged);
    const kept = results.map((c) => ({ ...c, contacts: dropped.has(normalizeDomain(c.domain || "")) ? [] : pickLeads(run, c.contacts || [], run.icp?.titles || [], leadsPerAccount(run.icp), new Set<number>(), true).picked }));
    const leads = kept.flatMap((c) => c.contacts.map((p) => contactLead(normalizeDomain(c.domain || ""), String(c.company_name || ""), p)).filter(Boolean) as LeadDoc[]);
    const n = await addFoundLeads(run, leads);
    run.counts.discovered = (run.counts.discovered || 0) + (matched ? docs.filter((a) => !before.has(a.domain)).length : docs.length);
    if (!run.scoring) run.counts.ranked = (run.counts.ranked || 0) + docs.filter((a) => typeof a.rank === "number").length;
    const fresh = docs.filter((a) => !before.has(a.domain));
    queueColumnTasks(run, fresh.filter((a) => !a.excluded).map((a) => a.domain), fresh.filter((a) => a.passed && !a.excluded).map((a) => a.domain));
    run.counts.leadsFound = (run.counts.leadsFound || 0) + n;
    return;
  }
  const accts = await loadAccts(run.id, t.domains);
  const byDomain = new Map(accts.map((a) => [a.domain, { ...a, enriched: { ...(a.enriched || {}) }, estimated: { ...(a.estimated || {}) }, input: a.input || {} }]));
  const rows = results.length ? results : companies;
  if (t.kind === "linkedin") {
    const gaps = (await BuildLead.find({ runId: run.id, source: "uploaded", accountDomain: { $in: t.domains } }).lean<LeadDoc[]>()).map(fixLead);
    let filled = 0;
    const ops: Array<Record<string, unknown>> = [];
    for (const c of rows) {
      const d = normalizeDomain(c.domain || "");
      const a = byDomain.get(d);
      if (a && c.company_linkedin && !a.input.company_linkedin_url && !a.enriched.company_linkedin_url) a.enriched.company_linkedin_url = String(c.company_linkedin);
      for (const p of c.contacts || []) {
        const pk = nameKey(p.name || "");
        if (!pk || !p.linkedin_url) continue;
        const hit = gaps.find((g) => g.accountDomain === d && !g.input.linkedin_url && !g.enriched?.linkedin_url
          && nameKey(g.input.full_name || `${g.input.first_name || ""} ${g.input.last_name || ""}`) === pk);
        if (!hit) continue;
        hit.enriched = { ...(hit.enriched || {}), linkedin_url: String(p.linkedin_url) };
        if (!hit.input.job_title && p.title) hit.enriched.job_title = String(p.title);
        ops.push({ updateOne: { filter: { runId: run.id, key: hit.key }, update: { $set: { enriched: hit.enriched, matchedTier: p.matched_tier || "" } } } });
        filled += 1;
      }
    }
    if (ops.length) await BuildLead.bulkWrite(ops as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });
    await saveAccts(run.id, Array.from(byDomain.values()));
    run.counts.linkedinFilled = (run.counts.linkedinFilled || 0) + filled;
    return;
  }
  const found: LeadDoc[] = [];
  const blocked = new Set<string>();
  const empty: string[] = [];
  const wantTitles = run.icp?.titles || [];
  const cap = leadsPerAccount(run.icp);
  const prior = new Map<string, { n: number; filled: Set<number> }>();
  if (t.kind === "leads" && (t.relaxed || t.via === "blitz")) {
    const have = await BuildLead.find({ runId: run.id, source: "found", accountDomain: { $in: t.domains } }).select("accountDomain input.job_title enriched.job_title").lean<Array<{ accountDomain: string; input?: { job_title?: string }; enriched?: { job_title?: string } }>>();
    for (const l of have) {
      const e = prior.get(l.accountDomain) || { n: 0, filled: new Set<number>() };
      e.n += 1;
      const fit = titleSlot(String(l.input?.job_title || l.enriched?.job_title || ""), wantTitles);
      if (fit) e.filled.add(fit.index);
      prior.set(l.accountDomain, e);
    }
  }
  for (const c of rows) {
    const d = normalizeDomain(c.domain || "");
    const a = byDomain.get(d);
    if (!a || isJunkDomain(d)) continue;
    if (t.kind === "score") applyCompany(a, c, run, run.journey === "generate" || run.scoring);
    else {
      if (c.contact_status === BLOCKED) blocked.add(d); else a.leadSearched = true;
      if (c.contact_status) a.contactStatus = c.contact_status;
      if (c.company_linkedin && !a.input.company_linkedin_url && !a.enriched.company_linkedin_url) a.enriched.company_linkedin_url = String(c.company_linkedin);
    }
    const before = prior.get(d) || { n: 0, filled: new Set<number>() };
    const { picked, missing } = t.via === "blitz"
      ? { picked: (c.contacts || []).slice(0, Math.max(0, cap - before.n)), missing: [] as number[] }
      : pickLeads(run, c.contacts || [], wantTitles, Math.max(0, cap - before.n), before.filled, !(t.kind === "leads" && t.relaxed));
    for (const p of picked) {
      const l = contactLead(d, a.name || a.input.company_name || "", p);
      if (l) found.push(l);
    }
    if (t.kind === "leads" && !t.relaxed && missing.length > 0 && c.contact_status !== BLOCKED) empty.push(d);
  }
  if (t.kind === "score") {
    const sold = await guardSellsTo(run, Array.from(byDomain.values()));
    const dropped = new Set([...gateRanges(run, Array.from(byDomain.values())), ...sold]);
    if (dropped.size) for (let i = found.length - 1; i >= 0; i -= 1) if (dropped.has(found[i].accountDomain)) found.splice(i, 1);
  }
  if (empty.length) for (const c of chunks(empty, CHUNK)) run.tasks.push({ id: uid(), kind: "leads", domains: c, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null, relaxed: true });
  if (t.kind === "leads") {
    for (const d of t.domains) { const a = byDomain.get(d); if (a && !blocked.has(d)) a.leadSearched = true; }
    if (rows.length && blocked.size === rows.length) run.leadsBlocked = true;
  }
  await chargePremium(run, Array.from(byDomain.values()));
  await saveAccts(run.id, Array.from(byDomain.values()));
  const n = await addFoundLeads(run, found);
  run.counts.leadsFound = (run.counts.leadsFound || 0) + n;
  if (t.kind === "score" && (run.journey === "generate" || run.scoring)) run.counts.scored = (run.counts.scored || 0) + rows.filter((r) => typeof r.score === "number").length;
}

function queueColumnTasks(run: Run, all: string[], strong: string[]) {
  const task = (kind: Task["kind"], list: string[]): Task => ({ id: uid(), kind, domains: list, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
  if (wantAcct(run, "mau")) for (const c of chunks(all, CHUNK)) run.tasks.push(task("mau", c));
  if (researchFields(run).length) for (const c of chunks(strong, RESEARCH_CHUNK)) run.tasks.push(task("extras", c));
}

async function queueLeadTasks(run: Run) {
  if (run.leadMode === "selected" || run.leadMode === "none") return 0;
  const queued = new Set(run.tasks.filter((t) => t.kind === "leads").flatMap((t) => t.domains));
  const candidates = (await BuildAccount.find({ runId: run.id, leadSearched: false, excluded: "", ...(onlyPassed(run) ? { passed: true } : {}) })
    .sort({ score: -1, rank: -1 }).limit(testLimits().max_lead_accounts ?? (run.leadMode === "all" ? 0 : run.journey === "generate" ? MAX_GENERATE_LEAD_ACCOUNTS : MAX_LEAD_ACCOUNTS)).select("domain").lean<Array<{ domain: string }>>()).filter((c) => !queued.has(c.domain));
  for (const c of chunks(candidates.map((x) => x.domain), CHUNK)) run.tasks.push({ id: uid(), kind: "leads", domains: c, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
  return candidates.length;
}

async function analyse(run: Run) {
  const accts = (await BuildAccount.find({ runId: run.id }).lean<AcctDoc[]>()).map(fixAcct);
  const leads = (await BuildLead.find({ runId: run.id, source: "uploaded" }).lean<LeadDoc[]>()).map(fixLead);
  const uploadedAccounts = accts.filter((a) => a.source === "uploaded");
  if (uploadedAccounts.length) {
    await mergeAccounts(run.projectId, uploadedAccounts.map((a) => ({ domain: a.domain, company: a.name, fields: a.input })), customAsFields(run));
  }
  const known = new Set(accts.map((a) => a.domain));
  const derived = new Map<string, string>();
  for (const l of leads) if (l.accountDomain && !known.has(l.accountDomain)) derived.set(l.accountDomain, l.input.company_name || "");
  if (derived.size) {
    await BuildAccount.bulkWrite(Array.from(derived.entries()).map(([domain, company]) => ({
      updateOne: { filter: { runId: run.id, domain }, update: { $setOnInsert: { companyId: run.companyId, projectId: run.projectId, domain, name: company || domain, source: "from_leads", input: { company_name: company, domain } } }, upsert: true },
    })) as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
    await mergeAccounts(run.projectId, Array.from(derived.entries()).map(([domain, company]) => ({ domain, company, fields: { company_name: company } })));
  }
  if (leads.length && !isCrmList(run.id)) await mergeLeads(run.projectId, leads.map((l) => ({ fields: l.input })), leadExtraFields(run));
  const allDomains = [...accts.map((a) => a.domain), ...derived.keys()];
  const task = (kind: Task["kind"], domains: string[]): Task => ({ id: uid(), kind, domains, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
  for (const c of firstFast(allDomains)) run.tasks.push(task("score", c));
  if (wantAcct(run, "mau")) for (const c of chunks(allDomains, CHUNK)) run.tasks.push(task("mau", c));
  if (researchFields(run).length || (wantAcct(run, "annual_revenue") && (blitzReady() || solrConfigured()))) for (const c of chunks(allDomains, RESEARCH_CHUNK)) run.tasks.push(task("extras", c));
  if (wantLead(run, "linkedin_url")) {
    const gapDomains = Array.from(new Set(leads.filter((l) => !l.input.linkedin_url && l.accountDomain && (l.input.full_name || l.input.first_name) && l.input.job_title).map((l) => l.accountDomain)));
    run.counts.linkedinGaps = leads.filter((l) => !l.input.linkedin_url).length;
    for (const c of chunks(gapDomains, CHUNK)) run.tasks.push(task("linkedin", c));
  }
  if (leadResearchFields(run).length && leads.length) for (const c of chunks(leads.map((l) => l.key), RESEARCH_CHUNK)) run.tasks.push(task("lead_extras", c));
  if (run.fields?.leads?.includes("email")) {
    const need = leads.filter((l) => !l.input.email && (l.input.linkedin_url || ((l.input.full_name || l.input.first_name) && l.accountDomain))).map((l) => l.key);
    run.counts.emailGaps = need.length;
    for (const c of chunks(need, EMAIL_CHUNK)) run.tasks.push(task("emails", c));
  }
  if (run.fields?.leads?.includes("phone")) {
    const need = leads.filter((l) => !l.input.phone && (l.input.linkedin_url || ((l.input.full_name || l.input.first_name) && l.accountDomain))).map((l) => l.key);
    run.counts.phoneGaps = need.length;
    for (const c of chunks(need, EMAIL_CHUNK)) run.tasks.push(task("phones", c));
  }
  run.counts.accounts = allDomains.length;
  run.counts.uploadedLeads = leads.length;
  setStage(run, "analyse", "done", `${allDomains.length.toLocaleString()} accounts${leads.length ? ` and ${leads.length.toLocaleString()} leads` : ""} ready${derived.size ? ` (${derived.size} accounts taken from your leads)` : ""}`);
}

async function exclusionCheck(run: Run): Promise<(a: AcctDoc) => string> {
  const ctx = run.context || {};
  const meta = await companyMeta(run.companyId, run.context);
  const tokens = (s?: string) => String(s || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const clients = tokens(ctx.clients);
  const dnc = tokens(ctx.dnc);
  const workspaceDnc = await ProjectAccount.find({ projectId: run.projectId, $or: [{ dnc: true }, { junk: true }] }).select("domain").lean<Array<{ domain: string }>>();
  const dncDomains = new Set([...dnc.map(normalizeDomain).filter((d) => d.includes(".")), ...workspaceDnc.map((d) => normalizeDomain(d.domain))]);
  const clientDomains = new Set(clients.map(normalizeDomain).filter((d) => d.includes(".")));
  const nameSet = (list: string[]) => new Set(list.filter((x) => !x.includes(".")).map(nameKey).filter(Boolean));
  const clientNames = nameSet(clients), dncNames = nameSet(dnc);
  const lists = await loadExclusions(run.companyId, { profileLists: false, rejected: false });
  return (a) => {
    const nk = nameKey(a.name);
    const f = (k: string) => String(a.input[k] || a.enriched[k] || a.estimated[k] || "");
    return a.domain === meta.domain ? "Your own company"
      : clientDomains.has(a.domain) || clientNames.has(nk) ? "Active customer"
        : dncDomains.has(a.domain) || dncNames.has(nk) ? "Do Not Contact"
          : lists.reasonFor({ domain: a.domain, name: a.name || f("company_name"), industry: f("industry"), country: f("country") || f("location"), employees: f("employee_count"), revenue: f("annual_revenue") });
  };
}

async function applyExclusions(run: Run) {
  const listed = await exclusionCheck(run);
  const accts = (await BuildAccount.find({ runId: run.id }).select("domain name input enriched estimated buyer excluded").lean<AcctDoc[]>()).map(fixAcct);
  const gate = rangeGate(run);
  const ops: Array<Record<string, unknown>> = [];
  let n = 0;
  for (const a of accts) {
    const reason = listed(a) || (run.journey === "generate" ? outOfRange(gate.icp, a, gate.sellsTo) : "");
    if (reason) {
      const late = !a.excluded && !LIST_EXCLUDED.includes(reason);
      ops.push({ updateOne: { filter: { runId: run.id, domain: a.domain }, update: { $set: { excluded: reason, ...(late ? { late: true } : {}), ...(/outside your Target Profile|does not match your Company Profile/.test(reason) ? { passed: false } : {}) } } } });
    }
  }
  if (ops.length) await BuildAccount.bulkWrite(ops as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
  n = await BuildAccount.countDocuments(excludedFilter(run.id));
  run.counts.excluded = n;
  return n;
}

async function fill(run: Run) {
  run.counts.sheetFull = 0;
  const accts = (await BuildAccount.find({ runId: run.id, excluded: "" }).lean<AcctDoc[]>()).map(fixAcct);
  const enrichedAccts = accts.filter((a) => a.source === "discovered" || Object.keys(a.enriched || {}).length > 0 || Object.keys(a.estimated || {}).length > 0);
  let fieldsFilled = 0;
  for (const a of accts) fieldsFilled += new Set([...Object.keys(a.enriched || {}), ...Object.keys(a.estimated || {})]).size;
  const sheetFull = (e: unknown) => /BSONObj size|BSONObjectTooLarge|document is larger than|exceeds maximum document size/i.test(e instanceof Error ? e.message : String(e));
  if (enrichedAccts.length) {
    await mergeAccounts(run.projectId, enrichedAccts.map((a) => ({ domain: a.domain, company: a.name, fields: { ...(a.source === "discovered" ? a.input : {}), ...(a.estimated || {}), ...a.enriched } })), customAsFields(run)).catch((e) => { if (!sheetFull(e)) throw e; run.counts.sheetFull = 1; return { added: 0, updated: 0, filled: 0 }; });
  }
  const excludedDomains = new Set((await BuildAccount.find({ runId: run.id, excluded: { $ne: "" } }).select("domain").lean<Array<{ domain: string }>>()).map((x) => x.domain));
  const found = (await BuildLead.find({ runId: run.id, source: "found" }).lean<LeadDoc[]>()).map(fixLead);
  const fixed = (await BuildLead.find({ runId: run.id, source: "uploaded", enriched: { $nin: [{}, null] } }).lean<LeadDoc[]>()).map(fixLead);
  const leadRows = [
    ...found.filter((l) => !excludedDomains.has(l.accountDomain)).map((l) => ({ fields: { ...l.input, ...l.enriched } })),
    ...fixed.map((l) => ({ fields: { ...l.input, ...l.enriched } })),
  ];
  if (leadRows.length && !isCrmList(run.id)) await mergeLeads(run.projectId, leadRows, leadExtraFields(run)).catch((e) => { if (!sheetFull(e)) throw e; run.counts.sheetFull = 1; });
  run.counts.fieldsFilled = fieldsFilled;
  return { accounts: enrichedAccts.length, fieldsFilled, leads: leadRows.length };
}

async function recordScores(run: Run) {
  const accts = (await BuildAccount.find({ runId: run.id, excluded: "" }).lean<AcctDoc[]>()).map(fixAcct);
  const existing = await TalAccount.find({ companyId: run.companyId, projectId: run.projectId, domain: { $in: accts.map((a) => a.domain) } }).select("domain state").lean<Array<{ domain: string; state?: string }>>();
  const stateBy = new Map(existing.map((e) => [e.domain, e.state || "candidate"]));
  const missingLabel = (a: AcctDoc) => ACCOUNT_FIELDS.filter((f) => f.enrichable && !f.optional && f.key !== "annual_revenue" && wantAcct(run, f.key) && !String(a.input[f.key] || a.enriched[f.key] || a.estimated?.[f.key] || "").trim()).map((f) => f.label);
  const conf = (c: string) => (/high/i.test(c) ? "High" : /med/i.test(c) ? "Medium" : "Low");
  const ops = accts.map((a) => {
    const score = typeof a.score === "number" ? a.score : null;
    const status = a.passed ? "relevant" : score == null ? "review" : score >= 40 ? "review" : "not_relevant";
    const set: Record<string, unknown> = {
      name: a.name, profileId: run.profileId, score, confidence: conf(a.confidence), status, missing: missingLabel(a), scoredAt: new Date(),
      outcomes: a.reason ? [{ ruleId: "harvin_ai", label: "Harvin AI", result: a.passed ? "pass" : "fail", detail: a.reason }] : [],
    };
    const st = stateBy.get(a.domain);
    if (!st || st === "candidate") set.priority = priorityFor(score ?? 0);
    return { updateOne: { filter: { companyId: run.companyId, projectId: run.projectId, domain: a.domain }, update: { $set: set, $setOnInsert: { state: "candidate", source: "icp" } }, upsert: true } };
  });
  for (const c of chunks(ops, 500)) await TalAccount.bulkWrite(c as Parameters<typeof TalAccount.bulkWrite>[0], { ordered: false });
  const scored = accts.filter((a) => typeof a.score === "number");
  const paOps = scored.map((a) => ({
    updateMany: {
      filter: { projectId: run.projectId, domain: a.domain },
      update: { $set: { score: a.score, "extras.scoreReason": a.reason || "", "extras.scoreConfidence": a.confidence || "", "extras.scoredAt": new Date().toISOString() } },
    },
  }));
  for (const c of chunks(paOps, 500)) await ProjectAccount.bulkWrite(c as Parameters<typeof ProjectAccount.bulkWrite>[0], { ordered: false }).catch(() => null);
  run.counts.passed = accts.filter((a) => a.passed).length;
  return accts.length;
}

export function excludedFilter(runId: string): Record<string, unknown> {
  return { runId, $or: [{ excluded: { $in: LIST_EXCLUDED } }, { late: true, excluded: { $ne: "" } }] };
}

async function finish(run: Run) {
  const [accounts, leads, found, excluded] = await Promise.all([
    BuildAccount.countDocuments({ runId: run.id, excluded: "" }),
    BuildLead.countDocuments({ runId: run.id }),
    BuildLead.countDocuments({ runId: run.id, source: "found" }),
    BuildAccount.countDocuments(excludedFilter(run.id)),
  ]);
  run.counts.resultAccounts = accounts;
  run.counts.resultLeads = leads;
  run.counts.leadsFound = found;
  run.counts.excluded = excluded;
  const failed = run.tasks.filter((t) => t.status === "error").length;
  run.counts.failedSteps = failed;
  run.status = failed ? "partial" : "done";
  const asked = run.leadMode === "selected" ? Array.from(new Set(run.tasks.filter((t) => t.kind === "leads").flatMap((t) => t.domains))) : null;
  const waiting = run.leadsBlocked ? await BuildAccount.countDocuments({ runId: run.id, leadSearched: false, excluded: "", ...(asked ? { domain: { $in: asked } } : onlyPassed(run) ? { passed: true } : {}) }) : 0;
  const retryAt = waiting > 0 && (run.leadRetries || 0) < MAX_LEAD_RETRIES ? new Date(Date.now() + LEAD_RETRY_MS) : null;
  const empty = run.journey === "generate" && accounts === 0 && !failed
    ? !run.counts.searched ? "No companies in the database match these filters. Try more industries, a wider location or a different company size, then run it again."
      : searchesDatabase(run) ? `Harvin found ${run.counts.searched.toLocaleString()} matching companies, but none could be added. They may be on your exclusion lists.`
      : `Harvin searched ${run.counts.searched.toLocaleString()} companies, but none scored ${MIN_SCORE} or higher against this Target Profile. Try broader industries, geography or company size, then run it again.`
    : "";
  setStage(run, "prepare", "done", `${accounts.toLocaleString()} accounts and ${leads.toLocaleString()} leads ready to review`);
  const paused = retryAt
    ? `Accounts are ready. Lead search for ${waiting.toLocaleString()} account${waiting === 1 ? "" : "s"} is paused because the lead provider's daily limit was reached. Harvin retries every hour and adds the leads to this build automatically (next try around ${istClock(retryAt)} IST).`
    : waiting > 0 ? `Lead search for ${waiting.toLocaleString()} account${waiting === 1 ? "" : "s"} could not run because the lead provider's limit was reached. Run the build again to find them.` : "";
  const premiumShort = (run.counts.premiumShort || 0) + (run.counts.creditsShort || 0);
  const stoppedShort = searchesDatabase(run) && !!run.counts.creditsShort;
  const credits = stoppedShort ? `Credits ran out, so ${(run.counts.companiesBilled || 0).toLocaleString()} of ${Math.min(capOf(run) ?? Infinity, run.discoverTotal || run.counts.companiesBilled || 0).toLocaleString()} companies were added. Add credits, then find more companies to continue from here.` : premiumShort ? await shortMessageFor(run, premiumShort) : "";
  const full = run.counts.sheetFull ? "Everything is saved in this list, but it couldn't all be copied to your workspace's Accounts and Leads tabs yet. It will be copied automatically shortly." : "";
  await save(run, { followUp: [], finishedAt: new Date(), leadRetryAt: retryAt, message: credits || paused || full || (failed ? `${failed.toLocaleString()} research step${failed === 1 ? "" : "s"} could not finish, so some values are still empty. Everything else is ready. Click Retry to run them again.` : empty) });
  const note = listNote({ ...run, leadRetryAt: retryAt });
  if (note) await taskNote({ email: run.actor, ...note, url: `/data-building/lists?list=${encodeURIComponent(run.id)}${/^People at /.test(run.name) ? "&view=people" : ""}`, label: /^People at /.test(run.name) ? "View people" : "View list" });
  await DataBuildingActivity.create({
    companyId: run.companyId, projectIds: [run.projectId], kind: "generate", actor: run.actor, actorName: run.actorName,
    title: run.journey === "enrich" ? `Enrichment finished: ${run.name}` : `Accounts generated: ${run.name}`,
    detail: `${accounts.toLocaleString()} accounts · ${found.toLocaleString()} leads found · ${(run.counts.fieldsFilled || 0).toLocaleString()} fields filled`,
  }).catch(() => null);
}

async function blitzLeadTask(run: Run, t: Task): Promise<void> {
  const keep = await affordable(run, t);
  if (!keep) { t.status = "done"; t.endedAt = new Date(); t.error = "credits"; return; }
  t.domains = keep;
  if (!(await stillLive(run.id))) return;
  t.status = "running"; t.startedAt = t.startedAt || new Date(); t.attempts += 1; t.via = "blitz";
  const cap = leadsPerAccount(run.icp);
  try {
    const accts = await loadAccts(run.id, t.domains);
    const have = await BuildLead.aggregate<{ _id: string; n: number }>([{ $match: { runId: run.id, source: "found", accountDomain: { $in: t.domains } } }, { $group: { _id: "$accountDomain", n: { $sum: 1 } } }]);
    const count = new Map(have.map((h) => [h._id, h.n]));
    const companies = accts.filter((a) => !isJunkDomain(a.domain)).map((a) => ({
      domain: a.domain,
      name: a.name || String(a.input.company_name || "") || a.domain,
      linkedin: String(a.enriched.company_linkedin_url || a.input.company_linkedin_url || ""),
      need: Math.max(0, cap - (count.get(a.domain) || 0)),
    }));
    const titles = Array.from(new Set((run.icp.titles?.length ? run.icp.titles : ["CEO"]).map(cleanTitle).filter(Boolean))).slice(0, 20);
    const rows = await blitzFindLeads(companies, { titles, fallbacks: run.icp.fallbacks || {}, locations: run.icp.leadLocations || [], cap }, (n) => {
      t.progress = `Finding contacts at ${n} of ${companies.length} companies…`;
      void BuildRun.updateOne({ id: run.id, "tasks.id": t.id }, { $set: { "tasks.$.progress": t.progress, lastBackendAt: new Date() } }).catch(() => undefined);
    });
    await applyResults(run, t, rows, []);
    t.status = "done"; t.progress = ""; t.endedAt = new Date();
  } catch (e) {
    t.progress = "";
    if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); t.error = e instanceof Error ? e.message : String(e); run.errors.push(`leads: ${t.error}`); }
    else t.status = "pending";
  }
}

async function stepTask(run: Run, t: Task, companyName: string): Promise<void> {
  if (t.kind === "score" || t.kind === "extras" || t.kind === "lead_extras" || t.kind === "emails" || t.kind === "phones" || t.kind === "profiles" || t.kind === "company_profiles") {
    if (t.kind === "extras" && !(await affordable(run, t))) { t.status = "done"; t.endedAt = new Date(); t.error = "credits"; return; }
    t.status = "running"; t.startedAt = t.startedAt || new Date(); t.attempts += 1;
    try {
      if (t.kind === "extras") await research(run, t);
      else if (t.kind === "score") await scoreLocal(run, t);
      else if (t.kind === "lead_extras") await researchLeads(run, t);
      else if (t.kind === "profiles") await leadProfiles(run, t);
      else if (t.kind === "company_profiles") await companyProfiles(run, t);
      else await enrichEmails(run, t, t.kind === "phones" ? "phone" : "email");
      t.status = "done"; t.progress = "";
    }
    catch (e) { if (t.attempts >= 3) { t.status = "error"; t.error = e instanceof Error ? e.message : String(e); run.errors.push(`${t.kind}: ${t.error}`); } else t.status = "pending"; }
    t.endedAt = t.status === "done" || t.status === "error" ? new Date() : null;
    return;
  }
  if (t.status === "pending" && t.kind === "leads" && blitzLeadsReady()) return blitzLeadTask(run, t);
  if (t.status === "pending") {
    if (t.kind === "fresh" && lookalikeOf(run)) return lookalikeBatch(run, t);
    if (t.kind === "fresh" && searchesDatabase(run)) return databaseBatch(run, t);
    const keep = await affordable(run, t);
    if (!keep) { t.status = "done"; t.endedAt = new Date(); t.error = "credits"; if (t.kind === "fresh") run.counts.creditsShort = (run.counts.creditsShort || 0) + 1; return; }
    t.domains = keep;
    const spec = await taskBody(run, t, companyName);
    if (!spec) { t.status = "done"; t.endedAt = new Date(); return; }
    if (!(await stillLive(run.id))) return;
    const r = await startFlow(spec.flow, spec.body);
    if (!r.jobId && r.busy) { t.progress = "Waiting for the data service to free up"; return; }
    t.attempts += 1;
    if (!r.jobId) {
      t.error = r.error;
      if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); run.errors.push(`${t.kind}: ${r.error}`); }
      return;
    }
    t.jobId = r.jobId; t.status = "running"; t.startedAt = new Date(); t.movedAt = new Date(); t.progress = "Queued";
    await BuildRun.updateOne({ id: run.id }, { $set: { lastBackendAt: new Date() } });
    return;
  }
  const st = await jobStatus(t.jobId);
  if (st.status === 404) {
    t.status = "pending"; t.jobId = ""; t.progress = "Restarting";
    if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); run.errors.push(`${t.kind}: the enrichment service restarted`); }
    return;
  }
  if (!st.ok || !st.json) { t.progress = "Waiting for the enrichment service"; return; }
  if (st.json.status === "processing") {
    const msg = st.json.progress_message || "Working";
    if (msg !== t.progress || !t.movedAt) t.movedAt = new Date();
    t.progress = msg;
    if (Date.now() - new Date(t.movedAt || t.startedAt || Date.now()).getTime() > STALL_MS) {
      t.status = "pending"; t.jobId = ""; t.progress = "Restarting"; t.movedAt = null;
      if (t.attempts >= 3) { t.status = "error"; t.endedAt = new Date(); t.error = "the enrichment service stopped responding"; run.errors.push(`${t.kind}: ${t.error}`); }
    }
    return;
  }
  const res = await jobResults(t.jobId);
  if (!res.ok || !res.json) { t.progress = "Fetching results"; return; }
  if (res.json.status === "error") {
    t.status = "error"; t.endedAt = new Date(); t.error = res.json.message || "The job failed";
    run.errors.push(`${t.kind}: ${t.error}`);
    return;
  }
  if (t.kind === "fresh" && !lookalikeOf(run)) {
    const sum = (res.json.summary || {}) as Record<string, unknown>;
    run.counts.searched = (run.counts.searched || 0) + Number(sum.companies_found || 0);
    run.discoverState = (sum.discover_state as Record<string, unknown> | undefined) || null;
    run.discoverExhausted = !!sum.exhausted || Number(sum.companies_found || 0) === 0;
    run.discoverTotal = Math.max(run.discoverTotal || 0, Number(sum.total_matches || 0));
    await BuildRun.updateOne({ id: run.id }, { $set: { discoverState: packState(run.discoverState), discoverExhausted: run.discoverExhausted, discoverTotal: run.discoverTotal } });
  }
  await applyResults(run, t, res.json.results || [], res.json.companies || []);
  await continueDiscovery(run, t);
  if (res.json.status === "partial") run.errors.push(`${t.kind}: ${(res.json.errors || []).map((e) => e.error).filter(Boolean).join("; ") || "partial results"}`);
  t.status = "done"; t.endedAt = new Date(); t.progress = "";
}

function taskDetail(run: Run, kind: Task["kind"]) {
  const list = run.tasks.filter((t) => t.kind === kind);
  const done = list.filter((t) => t.status === "done" || t.status === "error").length;
  const cur = list.find((t) => t.status === "running") || list.find((t) => t.status === "pending" && t.progress);
  const total = new Set(list.flatMap((t) => t.domains)).size;
  const finished = new Set(list.filter((t) => t.status === "done" || t.status === "error").flatMap((t) => t.domains)).size;
  const wider = kind === "leads" && list.some((t) => t.relaxed && (t.status === "pending" || t.status === "running")) ? " · widening the title search where a title had no match" : "";
  const base = kind === "fresh" ? "Searching every company that matches your Target Profile"
    : kind === "leads" ? `${finished.toLocaleString()} of ${total.toLocaleString()} accounts searched (batch ${Math.min(done + 1, list.length)} of ${list.length})${wider}`
      : `${total.toLocaleString()} accounts in ${list.length} batch${list.length === 1 ? "" : "es"} (${done}/${list.length} done)`;
  return cur?.progress ? `${base} · ${cur.progress}` : base;
}

export async function advance(runId: string): Promise<void> {
  await connectDB();
  const now = new Date();
  const doc = await BuildRun.findOneAndUpdate(
    { id: runId, status: { $in: ["queued", "running"] }, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: now } }] },
    { $set: { leaseUntil: new Date(now.getTime() + LEASE_MS) } },
    { new: true },
  ).lean<Run | null>();
  if (!doc) return;
  if (doc.discoverState && !isPacked(doc.discoverState)) await BuildRun.updateOne({ id: runId }, { $set: { discoverState: packState(doc.discoverState) } });
  const heartbeat = setInterval(() => {
    void BuildRun.updateOne({ id: runId, leaseUntil: { $ne: null } }, { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } }).catch(() => undefined);
  }, 30_000);
  const run: Run = { ...doc, counts: doc.counts || {}, errors: doc.errors || [], tasks: doc.tasks || [], stages: doc.stages || [] };
  const waiting = (doc as Run & { queuedLeads?: string[] }).queuedLeads || [];
  if (waiting.length) {
    await BuildRun.updateOne({ id: runId }, { $pullAll: { queuedLeads: waiting } });
    const already = new Set(run.tasks.filter((t) => t.kind === "leads" && (t.status === "pending" || t.status === "running")).flatMap((t) => t.domains));
    const fresh = waiting.filter((d) => !already.has(d));
    if (fresh.length) await BuildAccount.updateMany({ runId, domain: { $in: fresh } }, { $set: { leadSearched: false } });
    for (const c of chunks(fresh, CHUNK)) run.tasks.push({ id: uid(), kind: "leads", domains: c, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
    const order = run.stages.findIndex((s) => s.key === "find_leads");
    if (fresh.length && order >= 0 && run.stages[order].status !== "pending" && run.stages[order].status !== "running") {
      run.stages = run.stages.map((s, i) => (i >= order ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
    }
    const latest = await BuildRun.findOne({ id: runId }).select("icp profileFields").lean<{ icp?: Icp; profileFields?: Run["profileFields"] } | null>();
    if (latest?.icp) run.icp = latest.icp;
    if (latest?.profileFields) run.profileFields = latest.profileFields;
  }
  try {
    if (run.status === "queued") { run.status = "running"; await save(run, { startedAt: new Date() }); }
    const meta = await companyMeta(run.companyId, run.context);
    const stage = run.stages.find((s) => s.status === "pending" || s.status === "running");
    if (!stage) { await finish(run); return; }

    if (stage.key === "analyse") { setStage(run, "analyse", "running"); await save(run); await analyse(run); await save(run); return; }
    if (stage.key === "company") { setStage(run, "company", "done", run.context.overview ? "Understood what you sell and who you've won" : "Using your Target Profile as the main signal"); await save(run); return; }
    if (stage.key === "criteria") {
      run.tasks.push({ id: uid(), kind: "fresh", domains: [], jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null });
      setStage(run, "criteria", "done", `${(run.icp.industries || []).join(", ") || "Any industry"} · ${locationText(run.icp) || "Worldwide"} · ${(run.icp.titles || []).length} lead titles`);
      await save(run); return;
    }

    const stageKinds: Partial<Record<StageKey, Task["kind"][]>> = { discover: ["fresh"], enrich_accounts: ["score"], extras: ["mau", "extras", "lead_extras"], find_leads: ["leads"], enrich_leads: ["linkedin", "emails", "phones", "profiles", "company_profiles"] };
    const kinds = stageKinds[stage.key];
    if (kinds) {
      if (stage.key === "enrich_leads" && stage.status === "pending") await queueProfiles(run);
      if (stage.key === "find_leads" && stage.status === "pending") {
        await applyExclusions(run);
        const n = await queueLeadTasks(run);
        if (n === 0 && !run.tasks.some((x) => x.kind === "leads" && (x.status === "pending" || x.status === "running"))) {
          if (run.leadMode === "none") setStage(run, "find_leads", "skipped", run.uploads?.leads ? "Your sheet already has the leads" : "Skipped: you chose not to find people. Tick companies on this list and click Find people any time");
          else if (run.leadMode === "selected" && !run.tasks.some((x) => x.kind === "leads")) setStage(run, "find_leads", "skipped", "Pick accounts on the results page and click Find leads");
          else if (run.leadsBlocked) setStage(run, "find_leads", "paused", PAUSED_DETAIL);
          else setStage(run, "find_leads", "done", `${run.counts.leadsFound ? `${run.counts.leadsFound} leads found` : "Every account already had a lead search"}${run.counts.peopleUnpaid ? `. Not enough credits to add people for ${run.counts.peopleUnpaid.toLocaleString()} more compan${run.counts.peopleUnpaid === 1 ? "y" : "ies"}` : ""}`);
          await save(run); return;
        }
      }
      setStage(run, stage.key, "running");
      const t = run.tasks.find((x) => kinds.includes(x.kind) && (x.status === "pending" || x.status === "running"));
      if (!t && stage.key === "enrich_leads" && (await queueProfiles(run)) > 0) { await save(run); return; }
      if (stage.key === "enrich_leads" && ((run.counts.emailsPending || 0) > 0 || (run.counts.phonesPending || 0) > 0)) {
        const left = (await collectPending(run, "email")) + (await collectPending(run, "phone"));
        if (!t && left > 0) {
          stage.detail = `${(run.counts.emailsFound || 0).toLocaleString()} emails${run.counts.phonesFound ? ` and ${run.counts.phonesFound.toLocaleString()} phones` : ""} found · finishing ${left.toLocaleString()} more lookups`;
          await save(run); return;
        }
      }
      if (t && IN_PROCESS.has(t.kind)) {
        const batch = run.tasks.filter((x) => x.kind === t.kind && (x.status === "pending" || x.status === "running")).slice(0, PARALLEL[t.kind] || 1);
        await Promise.all(batch.map((x) => stepTask(run, x, meta.name)));
        stage.detail = taskDetail(run, t.kind);
        await save(run); return;
      }
      if (!t) {
        const any = run.tasks.filter((x) => kinds.includes(x.kind));
        const failed = any.length > 0 && any.every((x) => x.status === "error");
        const detail = stage.key === "enrich_accounts" ? `${(run.counts.scored || 0).toLocaleString()} accounts scored and enriched`
          : stage.key === "find_leads" ? `${(run.counts.leadsFound || 0).toLocaleString()} leads found`
            : stage.key === "extras" ? `${(run.counts.researched || 0).toLocaleString()} values found for the columns you added`
            : stage.key === "enrich_leads" ? [run.journey === "enrich" ? `${(run.counts.linkedinFilled || 0).toLocaleString()} LinkedIn profiles filled` : "Account and lead details collected", run.counts.emailGaps ? `${(run.counts.emailsFound || 0).toLocaleString()} of ${run.counts.emailGaps.toLocaleString()} emails found` : "", run.counts.profilesRead ? `${run.counts.profilesRead.toLocaleString()} lead profiles read` : "", run.counts.companiesRead ? `${run.counts.companiesRead.toLocaleString()} company profiles read` : ""].filter(Boolean).join(" · ")
              : `${(await BuildAccount.countDocuments({ runId: run.id, excluded: "" })).toLocaleString()} accounts found`;
        if (stage.key === "find_leads" && run.leadsBlocked && !failed) { setStage(run, "find_leads", "paused", `${(run.counts.leadsFound || 0) ? `${run.counts.leadsFound} leads found so far. ` : ""}${PAUSED_DETAIL}`); await save(run); return; }
        const none = any.length === 0 && ((run.journey === "enrich" && stage.key === "enrich_leads") || stage.key === "extras");
        setStage(run, stage.key, none ? "skipped" : failed ? "error" : "done", none ? (stage.key === "extras" ? "No extra columns added" : "No lead gaps to fill") : detail);
        await save(run); return;
      }
      await stepTask(run, t, meta.name);
      stage.detail = taskDetail(run, t.kind);
      await save(run); return;
    }
    if (stage.key === "exclusions") { setStage(run, "exclusions", "running"); const n = await applyExclusions(run); setStage(run, "exclusions", "done", n ? `${n} accounts removed (active customers, DNC, your own company or outside your Target Profile ranges)` : "Nothing to exclude"); await save(run); return; }
    if (stage.key === "fill") { setStage(run, "fill", "running"); await save(run); const r = await fill(run); setStage(run, "fill", "done", `${r.fieldsFilled.toLocaleString()} fields filled across ${r.accounts.toLocaleString()} accounts; ${r.leads.toLocaleString()} leads saved`); await save(run); return; }
    if (stage.key === "score") {
      setStage(run, "score", "running"); await save(run);
      if (run.journey === "generate") await fill(run);
      const n = await recordScores(run);
      setStage(run, "score", "done", run.scoring ? `${(run.counts.passed || 0).toLocaleString()} of ${n.toLocaleString()} accounts are a high fit` : (run.counts.scored || 0) > 0 ? `${(run.counts.scored || 0).toLocaleString()} accounts scored, ${(run.counts.passed || 0).toLocaleString()} a high fit` : "Scoring was turned off");
      await save(run); return;
    }
    if (stage.key === "prepare") { await finish(run); return; }
  } catch (e) {
    run.errors.push(e instanceof Error ? e.message : String(e));
    const st = run.stages.find((s) => s.status === "running");
    if (st) { st.status = "error"; st.endedAt = new Date(); }
    run.status = "draft";
    await save(run, { finishedAt: new Date(), message: "This list stopped before it finished. Everything found so far is saved as a draft; click Resume to carry on." });
    const note = listNote(run);
    if (note) await taskNote({ email: run.actor, ...note, url: `/data-building/lists?list=${encodeURIComponent(run.id)}`, label: "View list" });
  } finally {
    clearInterval(heartbeat);
    await BuildRun.updateOne({ id: runId }, { $set: { leaseUntil: null } });
  }
}

async function reopenPausedLeadSearches() {
  const due = await BuildRun.find({ status: { $in: ["done", "partial"] }, leadRetryAt: { $ne: null, $lte: new Date() } }).limit(5).select("id").lean<Array<{ id: string }>>();
  for (const d of due) {
    const doc = await BuildRun.findOneAndUpdate({ id: d.id, leadRetryAt: { $ne: null, $lte: new Date() } }, { $set: { leadRetryAt: null } }, { new: true }).lean<Run | null>();
    if (!doc) continue;
    const order = doc.stages.findIndex((s) => s.key === "find_leads");
    if (order < 0) continue;
    const stages = doc.stages.map((s, i) => (i >= order ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
    let tasks = (doc.tasks || []).filter((t) => t.kind !== "leads");
    if (doc.leadMode === "selected") {
      const asked = Array.from(new Set((doc.tasks || []).filter((t) => t.kind === "leads").flatMap((t) => t.domains)));
      const left = (await BuildAccount.find({ runId: d.id, domain: { $in: asked }, leadSearched: false }).select("domain").lean<Array<{ domain: string }>>()).map((x) => x.domain);
      tasks = [...tasks, ...chunks(left, CHUNK).map((c) => ({ id: uid(), kind: "leads" as const, domains: c, jobId: "", status: "pending" as const, attempts: 0, progress: "", error: "", startedAt: null, endedAt: null }))];
    }
    await BuildRun.updateOne({ id: d.id }, {
      $set: { stages, tasks, status: "running", leadsBlocked: false, message: "", finishedAt: null, "counts.creditsShort": 0, "counts.leadsShort": 0, "counts.premiumShort": 0 },
      $inc: { leadRetries: 1 },
    });
  }
}

const STOPPED = ["draft", "cancelled", "error"];

function settleStopped<S extends Stage, T extends Task>(doc: { status: string; stages: S[]; tasks?: T[] }, before: number, keep: Set<StageKey> = new Set()): { stages: S[]; tasks: T[] } {
  const tasks = doc.tasks || [];
  if (!STOPPED.includes(doc.status)) return { stages: doc.stages, tasks };
  const stages = doc.stages.map((st, i) => (i < before && !keep.has(st.key) && st.status !== "done" && st.status !== "skipped"
    ? { ...st, status: (st.key === "discover" ? "done" : "skipped") as Stage["status"], detail: st.key === "discover" ? "Stopped by you" : "Skipped: the list was stopped", endedAt: st.endedAt || new Date() }
    : st));
  const open = new Set<Task["kind"]>(["fresh", "extras", "mau"]);
  return { stages, tasks: tasks.map((t) => (open.has(t.kind) && (t.status === "pending" || t.status === "running") ? { ...t, status: "done" as const, error: "stopped", endedAt: new Date() } : t)) };
}

export async function requestLeads(runId: string, domains: string[]): Promise<{ ok: boolean; queued: number; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, queued: 0, error: "Build not found" };
  const order = doc.stages.findIndex((s) => s.key === "find_leads");
  if (order < 0) return { ok: false, queued: 0, error: "This build can't search for leads." };
  const want = (await BuildAccount.find({ runId, domain: { $in: domains.map((d) => normalizeDomain(d)).filter(Boolean) }, excluded: "" }).select("domain").lean<Array<{ domain: string }>>()).map((x) => x.domain);
  if (want.length === 0) return { ok: false, queued: 0, error: "None of those accounts are in this build." };
  if (doc.status === "queued" || doc.status === "running") {
    await BuildRun.updateOne({ id: runId }, { $addToSet: { queuedLeads: { $each: want } } });
    return { ok: true, queued: want.length };
  }
  const settled = settleStopped(doc, order);
  const stages = settled.stages.map((s, i) => (i >= order ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  const pending = settled.tasks.filter((t) => !(t.kind === "leads" && (t.status === "pending" || t.status === "running")));
  const fresh = chunks(want, CHUNK).map((c) => ({ id: uid(), kind: "leads" as const, domains: c, jobId: "", status: "pending" as const, attempts: 0, progress: "", error: "", startedAt: null, endedAt: null }));
  await BuildAccount.updateMany({ runId, domain: { $in: want } }, { $set: { leadSearched: false } });
  await BuildRun.updateOne({ id: runId }, { $set: { stages, tasks: [...pending, ...fresh], status: "running", leadsBlocked: false, message: "", finishedAt: null, leadRetryAt: null, followUp: want, "counts.creditsShort": 0, "counts.leadsShort": 0, "counts.premiumShort": 0 } });
  return { ok: true, queued: want.length };
}

export async function requestMoreAccounts(runId: string, max: number | null = null): Promise<{ ok: boolean; batch: number; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, batch: 0, error: "Build not found" };
  if (doc.journey !== "generate") return { ok: false, batch: 0, error: "Only lists created from scratch can find more accounts." };
  if (doc.status === "queued" || doc.status === "running") return { ok: false, batch: 0, error: "This list is still being built. Try again when it finishes." };
  if (doc.discoverExhausted) return { ok: false, batch: 0, error: "Harvin has already found every company that matches this Target Profile. Broaden the industries, geography or company size to find more." };
  const order = doc.stages.findIndex((s) => s.key === "discover");
  if (order < 0) return { ok: false, batch: 0, error: "This list can't search for more accounts." };
  const batch = (doc.batches || 1) + 1;
  const add = max !== null && max > 0 ? Math.round(max) : capOf(doc) !== null ? DISCOVER_BATCH : 0;
  const cap = add ? Math.max(doc.counts?.discovered || 0, await BuildAccount.countDocuments({ runId })) + add : 0;
  const stages = doc.stages.map((s, i) => (i >= order ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  const tasks = [...(doc.tasks || []), { id: uid(), kind: "fresh" as const, domains: [], jobId: "", status: "pending" as const, attempts: 0, progress: "", error: "", startedAt: null, endedAt: null }];
  const r = await BuildRun.updateOne({ id: runId, status: { $nin: ["queued", "running"] } }, {
    $set: { stages, tasks, status: "running", batches: batch, batchesRequested: (doc.batchesRequested || 1) + 1, ...(cap ? { "icp.maxCompanies": cap } : {}), leadsBlocked: false, message: "", finishedAt: null, leadRetryAt: null, followUp: [], "counts.creditsShort": 0, "counts.leadsShort": 0, "counts.premiumShort": 0 },
  });
  if (r.modifiedCount !== 1) return { ok: false, batch: 0, error: "This list is already being updated." };
  return { ok: true, batch };
}

export async function resumeRun(runId: string): Promise<{ ok: boolean; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, error: "List not found" };
  if (!["draft", "error", "cancelled"].includes(doc.status)) return { ok: false, error: "Only drafts can be resumed." };
  const from = doc.stages.findIndex((s) => s.status !== "done" && s.status !== "skipped");
  if (from < 0) return { ok: false, error: "Every step already finished." };
  const stages = doc.stages.map((s, i) => (i >= from ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  const tasks = (doc.tasks || []).map((t) => (t.status === "error" || t.status === "running" ? { ...t, status: "pending" as const, attempts: 0, jobId: "", error: "", progress: "" } : t));
  const r = await BuildRun.updateOne({ id: runId, status: { $in: ["draft", "error", "cancelled"] } }, {
    $set: { stages, tasks, status: "running", stoppedByUser: false, message: "", finishedAt: null, leaseUntil: null, leadsBlocked: false, "counts.creditsShort": 0, "counts.leadsShort": 0, "counts.premiumShort": 0 },
  });
  return r.modifiedCount === 1 ? { ok: true } : { ok: false, error: "This list is already running." };
}

export async function scoreRun(runId: string, only: string[] | null = null): Promise<{ ok: boolean; error?: string; accounts?: number }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, error: "List not found" };
  if (doc.journey !== "generate" && doc.journey !== "enrich") return { ok: false, error: "This list can't be scored." };
  if (doc.status === "queued" || doc.status === "running") return { ok: false, error: "This list is still running. Score it when it finishes or after you stop it." };
  const pick = only ? only.map((d) => normalizeDomain(d)).filter(Boolean) : null;
  const domains = (await BuildAccount.find({ runId, excluded: "", score: null, ...(pick ? { domain: { $in: pick } } : {}) }).sort({ rank: -1, name: 1 }).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain);
  if (domains.length === 0) return { ok: false, error: pick ? "Those accounts are already scored." : "Every account in this list is already scored." };
  if (!(await isFreePlan(doc.companyId)) && (await walletOf(doc.companyId, doc.actor || "")).balance < 1) {
    return { ok: false, error: "You need credits to score accounts. Add credits, then try again." };
  }
  const fresh = (key: StageKey, label: string) => ({ key, label, status: "pending" as const, detail: "", startedAt: null, endedAt: null });
  const settled = settleStopped(doc, doc.stages.length);
  const kept = settled.stages.filter((st) => st.key !== "enrich_accounts" && st.key !== "score" && st.key !== "prepare");
  const stages = [...kept, fresh("enrich_accounts", `Scoring the accounts against your ${doc.journey === "enrich" ? "Company Profile" : "Target Profile"}`), fresh("score", "Scoring the results"), fresh("prepare", "Preparing the final results")];
  const tasks = [...settled.tasks, ...chunks(domains, CHUNK).map((c) => ({ id: uid(), kind: "score" as const, domains: c, jobId: "", status: "pending" as const, attempts: 0, progress: "", error: "", startedAt: null, endedAt: null }))];
  const r = await BuildRun.updateOne({ id: runId, status: { $nin: ["queued", "running"] } }, {
    $set: { stages, tasks, status: "queued", message: "", finishedAt: null, leaseUntil: null, followUp: [], "counts.creditsShort": 0, "counts.researchShort": 0, ...(doc.journey === "enrich" ? { scoring: true } : {}) },
  });
  return r.modifiedCount === 1 ? { ok: true, accounts: domains.length } : { ok: false, error: "This list is already being updated." };
}

export async function retryFailed(runId: string): Promise<{ ok: boolean; steps: number; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, steps: 0, error: "List not found" };
  if (doc.status !== "partial") return { ok: false, steps: 0, error: "Nothing to retry on this list." };
  const steps = (doc.tasks || []).filter((t) => t.status === "error").length;
  if (steps === 0) return { ok: false, steps: 0, error: "Nothing to retry on this list." };
  const rerun = new Set<StageKey>([...doc.stages.filter((s) => s.status === "error").map((s) => s.key), "fill", "prepare", ...(doc.journey === "generate" ? ["score" as const] : [])]);
  const stages = doc.stages.map((s) => (rerun.has(s.key) && s.status !== "skipped" ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  const tasks = (doc.tasks || []).map((t) => (t.status === "error" ? { ...t, status: "pending" as const, attempts: 0, jobId: "", error: "", progress: "" } : t));
  const r = await BuildRun.updateOne({ id: runId, status: "partial" }, {
    $set: { stages, tasks, status: "running", message: "", finishedAt: null, leaseUntil: null, "counts.creditsShort": 0, "counts.premiumShort": 0, "counts.failedSteps": 0 },
  });
  return r.modifiedCount === 1 ? { ok: true, steps } : { ok: false, steps: 0, error: "This list is already being updated." };
}

export async function requestProfiles(runId: string): Promise<{ ok: boolean; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, error: "Build not found" };
  if (doc.status === "queued" || doc.status === "running") return { ok: false, error: "This build is still running. Try again when it finishes." };
  if (!blitzReady()) return { ok: false, error: "LinkedIn lookups aren't available on this server right now." };
  const order = doc.stages.findIndex((s) => s.key === "enrich_leads");
  if (order < 0) return { ok: false, error: "This build can't collect LinkedIn details." };
  const pf = doc.profileFields?.leads?.length || doc.profileFields?.accounts?.length ? doc.profileFields : {
    leads: LEAD_FIELDS.filter((f) => f.profile).map((f) => f.key), accounts: ACCOUNT_FIELDS.filter((f) => f.profile).map((f) => f.key),
  };
  const settled = settleStopped(doc, order);
  const stages = settled.stages.map((s, i) => (i >= order ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  const tasks = settled.tasks.filter((t) => t.kind !== "profiles" && t.kind !== "company_profiles");
  await BuildRun.updateOne({ id: runId }, { $set: { stages, tasks, profileFields: pf, status: "running", message: "", finishedAt: null, followUp: ["__profiles__"], "counts.profilesRead": 0, "counts.companiesRead": 0 } });
  return { ok: true };
}

export async function requestColumns(runId: string, keys: string[], only: string[] | null = null): Promise<{ ok: boolean; accounts: number; columns: string[]; error?: string }> {
  await connectDB();
  const doc = await BuildRun.findOne({ id: runId }).lean<Run | null>();
  if (!doc) return { ok: false, accounts: 0, columns: [], error: "List not found" };
  if (doc.status === "queued" || doc.status === "running") return { ok: false, accounts: 0, columns: [], error: "This list is still being built. Try again when it finishes." };
  const order = doc.stages.findIndex((s) => s.key === "extras");
  if (order < 0) return { ok: false, accounts: 0, columns: [], error: "This list can't add columns." };
  const current = doc.fields?.accounts?.length ? doc.fields.accounts : [...defaultAccountKeys(doc), ...(doc.customFields || []).map((f) => f.key)];
  const fresh = Array.from(new Set(keys)).filter((k) => ENRICH_COLUMN_KEYS.includes(k) && (only !== null || !current.includes(k)));
  if (fresh.length === 0) return { ok: false, accounts: 0, columns: [], error: "Those columns are already in this list." };
  const domains = (await BuildAccount.find({ runId, excluded: "", ...(only ? { domain: { $in: only } } : {}) }).sort({ passed: -1, score: -1, rank: -1 }).limit(ENRICH_COLUMN_MAX_ACCOUNTS).select("domain").lean<Array<{ domain: string }>>()).map((a) => a.domain);
  if (domains.length === 0) return { ok: false, accounts: 0, columns: [], error: "This list has no accounts yet." };
  const task = (kind: Task["kind"], list: string[]): Task => ({ id: uid(), kind, domains: list, jobId: "", status: "pending", attempts: 0, progress: "", error: "", startedAt: null, endedAt: null, columns: fresh });
  const tasks: Task[] = [];
  if (fresh.includes("mau")) for (const c of chunks(domains, CHUNK)) tasks.push(task("mau", c));
  if (fresh.some((k) => k !== "mau")) for (const c of chunks(domains, RESEARCH_CHUNK)) tasks.push(task("extras", c));
  const rerun = new Set<StageKey>(["extras", "fill", "prepare", ...(doc.journey === "generate" ? ["score" as const] : [])]);
  const settled = settleStopped(doc, doc.stages.length, rerun);
  const stages = settled.stages.map((s) => (rerun.has(s.key) ? { ...s, status: "pending" as const, detail: "", startedAt: null, endedAt: null } : s));
  await BuildAccount.updateMany({ runId, tried: { $exists: false } }, { $set: { tried: current.filter((k) => ENRICH_COLUMN_KEYS.includes(k)) } });
  if (only) await BuildAccount.updateMany({ runId, domain: { $in: domains } }, { $pull: { tried: { $in: fresh } } });
  if (fresh.includes("annual_revenue") && !doc.revenuePaid) {
    const has = { $nin: ["", null] };
    await BuildAccount.updateMany({ runId, premiumCharged: { $ne: "annual_revenue" }, $or: [{ "enriched.annual_revenue": has }, { "estimated.annual_revenue": has }] }, { $addToSet: { premiumCharged: "annual_revenue" } });
    await BuildRun.updateOne({ id: runId }, { $set: { revenuePaid: true } });
  }
  const r = await BuildRun.updateOne({ id: runId, status: { $nin: ["queued", "running"] } }, {
    $set: { "fields.accounts": Array.from(new Set([...current, ...fresh])), stages, tasks: [...settled.tasks, ...tasks], status: "running", message: "", finishedAt: null, leaseUntil: null, "counts.creditsShort": 0, "counts.premiumShort": 0 },
  });
  if (r.modifiedCount !== 1) return { ok: false, accounts: 0, columns: [], error: "This list is already being updated." };
  return { ok: true, accounts: domains.length, columns: fresh };
}

let started = false;
const MAX_RUNS_PER_TICK = 8;

export function fairOrder<T extends { companyId: string; lastBackendAt?: Date | null }>(runs: T[]): T[] {
  const turn = new Map<string, number>();
  return runs
    .map((r, i) => {
      const n = turn.get(r.companyId) ?? 0;
      turn.set(r.companyId, n + 1);
      return { r, i, n, last: r.lastBackendAt ? new Date(r.lastBackendAt).getTime() : 0 };
    })
    .sort((a, b) => a.n - b.n || a.last - b.last || a.i - b.i)
    .map((x) => x.r);
}

export async function sweepRanges(runId: string): Promise<number> {
  const run = await BuildRun.findOne({ id: runId }).select("id journey icp counts context").lean<Pick<Run, "id" | "journey" | "icp" | "counts" | "context"> | null>();
  if (!run || run.journey !== "generate") return 0;
  const gate = rangeGate(run);
  if (!RANGE_CRITERIA.some((c) => (gate.icp && (c.min(gate.icp) != null || c.max(gate.icp) != null))) && !restrictsModel(gate.sellsTo)) return 0;
  const accts = (await BuildAccount.find({ runId, excluded: "" }).select("domain input enriched estimated buyer").lean<AcctDoc[]>()).map(fixAcct);
  const ops = accts.map((a) => ({ a, why: outOfRange(gate.icp, a, gate.sellsTo) })).filter((x) => x.why)
    .map(({ a, why }) => ({ updateOne: { filter: { runId, domain: a.domain, excluded: "" }, update: { $set: { excluded: why, passed: false, late: true } } } }));
  if (ops.length === 0) return 0;
  await BuildAccount.bulkWrite(ops as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
  const passed = await BuildAccount.countDocuments({ runId, excluded: "", passed: true });
  await BuildRun.updateOne({ id: runId }, { $set: { "counts.passed": passed }, $inc: { "counts.excluded": ops.length } });
  return ops.length;
}

async function backfillRanges() {
  const runs = await BuildRun.find({ journey: "generate", status: { $nin: ["queued", "running"] }, $or: [
    { "icp.revenueMin": { $ne: null } }, { "icp.revenueMax": { $ne: null } }, { "icp.sizeMin": { $ne: null } }, { "icp.sizeMax": { $ne: null } },
    { "icp.mauMin": { $ne: null } }, { "icp.mauMax": { $ne: null } }, { "icp.storesMin": { $ne: null } }, { "icp.storesMax": { $ne: null } },
    { "context.sellsTo": { $nin: [null, "", "B2B,B2C,B2B2C"] } },
  ] }).select("id").limit(2000).lean<Array<{ id: string }>>();
  for (const r of runs) await sweepRanges(r.id).catch(() => 0);
}

async function recopyFullSheets() {
  const runs = await BuildRun.find({ "counts.sheetFull": 1, status: { $nin: ["queued", "running"] } }).sort({ createdAt: 1 }).limit(200).lean<Array<Run & { message?: string }>>();
  for (const run of runs) {
    try {
      await fill(run);
      if (run.counts.sheetFull) continue;
      const message = /account sheet has reached its size limit|couldn't all be copied to your workspace/.test(run.message || "") ? "" : run.message || "";
      await BuildRun.updateOne({ id: run.id, status: { $nin: ["queued", "running"] } }, { $set: { "counts.sheetFull": 0, "counts.fieldsFilled": run.counts.fieldsFilled || 0, message } });
    } catch {}
  }
}

export function startBuildWorker() {
  if (started) return;
  started = true;
  setTimeout(() => { void connectDB().then(backfillRanges).then(recopyFullSheets).catch(() => undefined); }, 15_000);
  let busy = false;
  const inFlight = new Set<string>();
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await connectDB();
      await reopenPausedLeadSearches();
      const active = await BuildRun.find({ status: { $in: ["queued", "running"] } }).sort({ createdAt: 1 }).limit(100)
        .select("id companyId lastBackendAt").lean<Array<{ id: string; companyId: string; lastBackendAt?: Date | null }>>();
      for (const r of fairOrder(active.filter((x) => !inFlight.has(x.id)))) {
        if (inFlight.size >= MAX_RUNS_PER_TICK) break;
        inFlight.add(r.id);
        void advance(r.id).catch(() => undefined).finally(() => inFlight.delete(r.id));
      }
    } catch {} finally { busy = false; }
  };
  setInterval(() => { void tick(); }, 5000);
}


export type ScoringIcp = Icp;
export type ScoringContext = Ctx;
export type ExternalScore = { domain: string; score: number | null; confidence: string; reason: string; passed: boolean | null; buyer: string; excluded: string };

export function scoreRequestBody(icp: Icp, context: Ctx, companyName: string, companies: Array<{ company_name: string; domain: string }>) {
  const run = { icp, context } as unknown as Run;
  return { ...icpBody(run, companyName), companies, min_score: MIN_SCORE, find_leads: false, enrich: true, limits: { max_companies_for_leads: 15, max_people_per_company: leadsPerAccount(icp) } };
}

export async function scoreRules(icp: Icp, context: Ctx, results: LeadgenCompany[], known: Map<string, Record<string, string>> = new Map()): Promise<ExternalScore[]> {
  const run = { icp, context, journey: "enrich", scoring: true } as unknown as Run;
  const accts: AcctDoc[] = [];
  for (const c of results) {
    const d = normalizeDomain(c.domain || "");
    if (!d) continue;
    const a: AcctDoc = { domain: d, name: String(c.company_name || d), input: { ...(known.get(d) || {}) }, enriched: {}, estimated: {}, score: null, passed: null, contactStatus: "", leadSearched: false, excluded: "", source: "harvest", confidence: "", reason: "" };
    applyCompany(a, c, run);
    accts.push(a);
  }
  await guardSellsTo(run, accts);
  return accts.map((a) => {
    const out = typeof a.score === "number" ? outOfRange(icp, a, context.sellsTo) : "";
    return { domain: a.domain, score: a.score, confidence: a.confidence, reason: a.reason, passed: out ? false : a.passed, buyer: a.buyer || "", excluded: out };
  });
}
