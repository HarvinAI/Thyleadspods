import { normalizeDomain } from "@/lib/accounts-domain";
import { NextRequest, NextResponse } from "next/server";
import { criteriaFrom, type IcpLike } from "@/lib/search/harvest-criteria";
import { searchMongo } from "@/lib/search/harvest-mongo";
import { searchSolr, solrConfigured } from "@/lib/search/solr";
import { shortMessage } from "@/lib/enterprise/wallet";
import { connectDB } from "@/lib/mongodb";
import { BuildAccount, BuildContext, BuildLead, BuildRun, ClientCompanyProfile } from "@/lib/models/build-run";
import IcpProfile from "@/lib/models/icp-profile";
import TalAccount from "@/lib/models/tal-account";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook } from "@/lib/enterprise/sdr-book";
import { inScope, logActivity, talScope } from "@/lib/enterprise/data-building";
import { businessModels, rulesFromBasics, sellsToOf, splitLocations, staffMinPct, type IcpBasics } from "@/lib/enterprise/data-building-rules";
import { hasUnlimitedLookalikes } from "@/lib/enterprise/unlimited-lookalike";
import { ACCOUNT_FIELDS, defaultAccountKeys, ENRICH_COLUMNS, ENRICH_COLUMN_KEYS, ENRICH_MENU_KEYS, ENRICH_COLUMN_MAX_ACCOUNTS, LEAD_FIELDS, PREMIUM_CHECK_ACCOUNTS, estimateMinutes, normDomain, premiumCreditsNeeded } from "@/lib/enterprise/build-fields";
import { leadKeyOf } from "@/lib/enterprise/build-import";
import { DISCOVER_BATCH, advance, currentStages, excludedFilter, leadsPerAccount, requestColumns, requestLeads, requestMoreAccounts, requestProfiles, resumeRun, retryFailed, scoreRun, stagesFor } from "@/lib/enterprise/build-runner";
import { health } from "@/lib/enterprise/leadgen";
import { bumpResponses } from "@/lib/enterprise/db-response-cache";
import { runOnce } from "@/lib/background-sync";
import { cleanCompanyName, cleanPersonName } from "@/lib/enterprise/normalize";
import { csvOf } from "@/lib/enterprise/sdr-book";
import { ACCOUNT_CORE, ACCOUNT_ENRICH, PERSON_CONTACT, PERSON_CORE, PERSON_PROFILE, PERSON_PROFILE_KEYS, cellsOf, companyLabels, headOf, prefixLabels, type Col, type Rec } from "@/lib/enterprise/export-columns";
import { walletOf } from "@/lib/enterprise/reveal";
import { freeGate, isFreePlan, requireFeature, tierFor, upgradeRequired } from "@/lib/enterprise/free-plan";
import { UPGRADE_CODE } from "@/lib/enterprise/upgrade-event";
import { FREE_LEADS_PER_COMPANY, FREE_PLAN, MAX_FIND_COMPANIES, MAX_LEADS_PER_COMPANY, PREVIEW_COMPANIES, companyCredits, lookalikeCredits, tierOfKey } from "@/lib/enterprise/pricing";
import { photoOf, photosFor } from "@/lib/enterprise/photos";
import { seniorityOf } from "@/lib/enterprise/inbound/fields";
import { moreMatcher, moreOptions } from "@/lib/enterprise/lead-more-filters";
import { chargeExport, chargeLeadExport, fromBuildLead, keepFoundByHarvin, rememberPicked } from "@/lib/enterprise/export-credits";
import { nameParts } from "@/lib/enterprise/person-name";
import { splitTitles, titleMatcher, titleSuggestions } from "@/lib/enterprise/title-suggest";
import { ensurePoolProject, ensureSdrProject } from "@/lib/enterprise/enterprise";
import type { BuildField } from "@/lib/enterprise/build-fields";
import { FACET_FILTER_KEYS, accountFilterQuery, placeOf, stateOf, countActive, effectiveRow, facetsExcludingSelf, matchesFilters, numericOf, onlyKeys, parseFilters, projectionFor, withoutKeys, type FieldKey, type FilterRow, type NumKind } from "@/lib/enterprise/account-filters";
import { KIND_LABEL, LIST_EXCLUDED, entryKey, loadExclusions } from "@/lib/enterprise/exclusions";
import { fillRevealed } from "@/lib/enterprise/revealed-fill";
import { EXCLUSION_KINDS, Exclusion, type ExclusionKind } from "@/lib/models/exclusion";
import { editsIn, type FingerprintEdits } from "@/lib/search/lookalike-fingerprint";
import { autofillProfile } from "@/lib/enterprise/profile-autofill";

const lookalikeIn = (v: unknown): { domain: string; name: string; terms: string[]; edits: FingerprintEdits; removed: string[] } | null => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const domain = normalizeDomain(String(o.domain || ""));
  if (!domain) return null;
  const terms = Array.isArray(o.terms) ? o.terms.map((t) => String(t || "").trim().slice(0, 80)).filter(Boolean).slice(0, 20) : [];
  const removed = Array.isArray(o.removed) ? o.removed.map((d) => normalizeDomain(String(d || ""))).filter(Boolean).slice(0, 500) : [];
  return { domain, name: String(o.name || "").trim().slice(0, 120), terms, edits: editsIn(o.edits), removed };
};
const peopleCapFor = async (companyId: string) => ((await isFreePlan(companyId)) ? FREE_LEADS_PER_COMPANY : MAX_LEADS_PER_COMPANY);

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const str = (v: unknown, max = 4000) => String(v ?? "").trim().slice(0, max);

const CTX_KEYS = ["overview", "products", "won", "lost", "clients", "dnc", "leadTargets", "topTitles", "seniority", "leadRegions", "leadAvoid", "pitch", "sellsTo"] as const;
type ProfileRow = Record<string, unknown> & { id?: string; name?: string; domain?: string; updatedAt?: Date; createdBy?: string };
const ctxOf = (d: ProfileRow | null | undefined) => Object.fromEntries(CTX_KEYS.map((k) => [k, String(d?.[k] || "")])) as Record<(typeof CTX_KEYS)[number], string>;

async function companyProfiles(companyId: string) {
  const [own, company, others] = await Promise.all([
    BuildContext.findOne({ companyId }).lean<ProfileRow | null>(),
    EnterpriseCompany.findOne({ companyId }).select("name domain").lean<{ name?: string; domain?: string } | null>(),
    ClientCompanyProfile.find({ companyId }).sort({ createdAt: 1 }).lean<ProfileRow[]>(),
  ]);
  return [
    { id: "own", own: true, name: company?.name || "Your company", domain: normDomain(company?.domain || ""), context: ctxOf(own), updatedAt: own?.updatedAt ? new Date(own.updatedAt).toISOString() : null, createdBy: "" },
    ...others.map((p) => ({ id: String(p.id), own: false, name: p.name || "Untitled company", domain: p.domain || "", context: ctxOf(p), updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : null, createdBy: p.createdBy || "" })),
  ];
}
const list = (v: unknown, max = 50) => (Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean).slice(0, max) : []);
const escRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const buildValuePaths = (k: FieldKey) => [`input.${k}`, `enriched.${k}`, `estimated.${k}`];
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function me(actor: string) {
  const m = await sdrIdentity(actor, { allowHead: true });
  return m && m.companyId ? m : null;
}

async function columnCreditGate(companyId: string, columns: string[], accounts: number, actor = ""): Promise<NextResponse | null> {
  const per = columns.reduce((n, k) => n + (ENRICH_COLUMNS.find((c) => c.key === k)?.price || 0), 0);
  if (per === 0 || accounts === 0) return null;
  const w = await walletOf(companyId, actor);
  const balance = Math.floor(w.balance);
  if (balance >= per) return null;
  return NextResponse.json({ error: shortMessage(w, per, "Enriching one account"), code: "insufficient_credits", need: per, balance }, { status: 402 });
}

type LiteLead = { key: string; accountDomain: string; input?: Record<string, string>; enriched?: Record<string, string> };

async function listLeadFilter(runId: string, sp: URLSearchParams, base: Record<string, unknown>) {
  const lst = (k: string) => (sp.get(k) || "").split("|").map((x) => x.trim()).filter(Boolean);
  const titleQ = splitTitles(sp.get("title"));
  const titleOk = titleMatcher(titleQ);
  const companyQ = (sp.get("company") || "").toLowerCase().trim();
  const seniors = lst("seniority"), countries = lst("country"), has = lst("has");
  const cities = lst("city").map((x) => x.toLowerCase()), states = lst("state").map((x) => x.toLowerCase());
  const more = moreMatcher((k) => sp.get(k));
  const af = parseFilters(sp.get("f"));
  const [leads, accts] = await Promise.all([
    BuildLead.find(base).select("key accountDomain input enriched").limit(20000).lean<LiteLead[]>(),
    BuildAccount.find({ runId, excluded: "" }).select(projectionFor(buildValuePaths, undefined, ["domain", "name", "passed", "score"])).limit(20000).lean<Array<Record<string, unknown>>>(),
  ]);
  const rowBy = new Map<string, FilterRow>();
  for (const a of accts) {
    const score = typeof a.score === "number" ? a.score : null;
    const fit = score != null && score < 40 ? "low" : a.passed === true && (score == null || score >= 60) ? "strong" : "medium";
    rowBy.set(String(a.domain || ""), { ...effectiveRow(a, buildValuePaths), name: String(a.name || ""), domain: String(a.domain || ""), fit });
  }
  const v = (l: LiteLead, k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
  const where = (l: LiteLead) => v(l, "person_country") || v(l, "person_location") || v(l, "person_city");
  const placeOfLead = (l: LiteLead) => {
    const pl = placeOf(v(l, "person_location"), v(l, "person_country"));
    const city = v(l, "person_city");
    const st = v(l, "person_state");
    const cp = city ? placeOf(city, v(l, "person_country")) : null;
    return { city: cp ? cp.city || pl.city : pl.city, state: st ? stateOf(st, v(l, "person_country")) || pl.state : pl.state || cp?.state || "" };
  };
  const leadOk = (l: LiteLead) => {
    if (!titleOk(v(l, "job_title"))) return false;
    if (companyQ) { const r = rowBy.get(l.accountDomain); if (![r?.name, l.accountDomain, v(l, "company_name")].some((x) => String(x || "").toLowerCase().includes(companyQ))) return false; }
    if (seniors.length && !seniors.includes(seniorityOf(v(l, "job_title")))) return false;
    if (countries.length && !countries.includes(where(l))) return false;
    if (cities.length || states.length) {
      const pl = placeOfLead(l);
      if (cities.length && !cities.includes(pl.city.toLowerCase())) return false;
      if (states.length && !states.includes(pl.state.toLowerCase())) return false;
    }
    if (more && !more((k) => v(l, k))) return false;
    if (has.length && !has.every((c) => (c === "email" ? !!v(l, "email") : c === "phone" ? !!v(l, "phone") : c === "linkedin" ? !!v(l, "linkedin_url") : c === "noemail" ? !v(l, "email") : c === "nophone" ? !v(l, "phone") : true))) return false;
    return true;
  };
  const afFacets = onlyKeys(af, FACET_FILTER_KEYS);
  const afRest = withoutKeys(af, FACET_FILTER_KEYS);
  const byLead = leads.filter(leadOk);
  const restOk = (l: LiteLead) => !countActive(afRest) || matchesFilters(rowBy.get(l.accountDomain) || {}, afRest);
  const baseSet = byLead.filter(restOk);
  const passing = countActive(afFacets) ? baseSet.filter((l) => matchesFilters(rowBy.get(l.accountDomain) || {}, afFacets)) : baseSet;
  const domains = Array.from(new Set(baseSet.map((l) => l.accountDomain)));
  const active = more || titleQ.length || companyQ || seniors.length || countries.length || cities.length || states.length || has.length || countActive(af);
  const count = (vals: string[]) => Array.from(vals.reduce((m, x) => (x ? m.set(x, (m.get(x) || 0) + 1) : m), new Map<string, number>())).map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count);
  const t = (x: unknown) => (Array.isArray(x) ? x.join(", ") : String(x ?? "")).trim();
  return {
    companyOf: (domain: string) => { const row = rowBy.get(domain) || {}; return { store_count: t(row.store_count), mau: t(row.mau), annual_revenue: t(row.annual_revenue), employee_count: t(row.employee_count), funding_stage: t(row.funding_stage), business_type: t(row.business_type), category: t(row.category), industry: t(row.industry), location: t(row.location), technologies: t(row.technologies) }; },
    keys: active ? passing.map((l) => l.key) : null,
    facets: facetsExcludingSelf(domains.map((d) => rowBy.get(d) || {}), afFacets),
    options: {
      seniority: count(leads.map((l) => seniorityOf(v(l, "job_title")))),
      countries: count(leads.map(where)).slice(0, 200),
      cities: count(leads.map((l) => placeOfLead(l).city)).slice(0, 200),
      states: count(leads.map((l) => placeOfLead(l).state)).slice(0, 200),
      statuses: [],
      more: moreOptions(leads, v),
    },
  };
}

function canSee(m: SdrIdentity, run: { companyId: string; projectId: string }) {
  return run.companyId === m.companyId && m.projectIds.includes(run.projectId);
}

type RunDoc = {
  id: string; companyId: string; projectId: string; name: string; journey: string; status: string; stages: Array<Record<string, unknown>>; tasks: Array<{ kind: string; status: string; domains: string[]; columns?: string[] }>;
  counts: Record<string, number>; estimateMinutes: number; message: string; errors: string[]; createdAt: Date; startedAt: Date | null; finishedAt: Date | null;
  icp: Record<string, unknown>; context: Record<string, unknown>; uploads: Record<string, unknown>; scoring: boolean; actorName: string; addedToTal: number; profileId: string; leadMode?: string;
  fields?: { accounts?: string[]; leads?: string[] }; customFields?: Array<{ key: string; label: string }>; leadCustomFields?: Array<{ key: string; label: string }>; followUp?: string[];
  profileFields?: { leads?: string[]; accounts?: string[] };
  batches?: number; discoverExhausted?: boolean; discoverTotal?: number; revenuePaid?: boolean | null;
};

function runAccountFields(r: Pick<RunDoc, "fields" | "customFields" | "profileFields" | "revenuePaid">): Array<BuildField & { extra?: boolean }> {
  const on = new Set(r.fields?.accounts?.length ? r.fields.accounts : defaultAccountKeys(r));
  const prof = new Set(r.profileFields?.accounts || []);
  const base = ACCOUNT_FIELDS.filter((f) => f.key === "company_name" || f.key === "domain" || prof.has(f.key) || on.has(f.key)).map((f) => ({ ...f, extra: !!f.optional }));
  const custom = (r.customFields || []).filter((f) => !r.fields?.accounts?.length || on.has(f.key)).map((f) => ({ key: f.key, label: f.label, aliases: [], enrichable: true, extra: true }));
  return [...base, ...custom];
}

function listAccountFields(r: Pick<RunDoc, "fields" | "customFields" | "profileFields" | "revenuePaid">): Array<BuildField & { extra?: boolean; inRun: boolean }> {
  const inRun = new Set(runAccountFields(r).map((f) => f.key));
  const base = ACCOUNT_FIELDS.filter((f) => f.key !== "company_name" && f.key !== "domain").map((f) => ({ ...f, extra: !!f.optional, inRun: inRun.has(f.key) }));
  const custom = (r.customFields || []).map((f) => ({ key: f.key, label: f.label, aliases: [], enrichable: true, extra: true, inRun: inRun.has(f.key) }));
  return [...base, ...custom];
}

const customKey = (label: string) => `x_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40)}`;

function runOut(r: RunDoc, workspace: string) {
  return {
    id: r.id, name: r.name, saved: (r as { saved?: boolean }).saved !== false, favorite: !!(r as { favorite?: boolean }).favorite, journey: r.journey, status: r.status, stages: currentStages(r.journey, r.stages as Array<{ key: string; label: string; detail?: string }>).map((st) => (st.key === "score" && r.journey === "generate" && !r.scoring ? { ...st, label: "Preparing the results" } : st)), counts: { ...(r.counts || {}), failedSteps: (r.tasks || []).filter((t) => t.status === "error").length }, estimateMinutes: r.estimateMinutes,
    message: (r.message || "").replace(/^(\d[\d,]*) steps? could not finish; results include everything else\.$/, (_, n: string) => `${n} research step${n === "1" ? "" : "s"} could not finish, so some values are still empty. Everything else is ready. Click Retry to run them again.`), errors: (r.errors || []).slice(-5), createdAt: iso(r.createdAt), startedAt: iso(r.startedAt), finishedAt: iso(r.finishedAt),
    icp: r.icp, context: r.context, uploads: r.uploads, scoring: r.scoring, actorName: r.actorName, workspace, projectId: r.projectId, addedToTal: r.addedToTal || 0, profileId: r.profileId || "", stoppedByUser: !!(r as { stoppedByUser?: boolean }).stoppedByUser, leadMode: r.leadMode || "", followUp: r.followUp || [], columnsOnly: (r.tasks || []).some((t) => !!t.columns?.length) && !(r.tasks || []).some((t) => !t.columns?.length && (t.status === "pending" || t.status === "running")), columnJob: columnJobOf(r), fields: r.fields || {}, forCompany: String((r.context as { companyName?: string } | undefined)?.companyName || ""), forCompanyId: String((r.context as { companyProfileId?: string } | undefined)?.companyProfileId || "own"),
    batches: { total: (r.tasks || []).length, done: (r.tasks || []).filter((t) => t.status === "done" || t.status === "error").length },
    discover: r.journey === "generate" ? { batch: r.batches || 1, exhausted: !!r.discoverExhausted, totalMatches: r.discoverTotal || 0, size: DISCOVER_BATCH } : null,
  };
}

type CsvLead = { key: string; accountDomain: string; source: string; input: Record<string, string>; enriched: Record<string, string> };
type CsvAccount = { domain: string; name?: string; source?: string; input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string>; score?: number | null; confidence?: string; reason?: string; passed?: boolean | null; excluded?: string; addedToTal?: boolean };
const CSV_ACCOUNT_SELECT = "domain name source input enriched estimated score confidence reason passed excluded addedToTal";
const ACCOUNT_SOURCE: Record<string, string> = { uploaded: "Your sheet", from_leads: "From your leads", discovered: "Found by Harvin" };
const BUILD_ACCOUNT_CORE = ACCOUNT_CORE.filter((c) => c.key !== "website");
const BUILD_ACCOUNT_META: Col[] = [
  { key: "fit_score", label: "Fit Score" }, { key: "fit", label: "Fit" }, { key: "confidence", label: "Confidence" }, { key: "fit_reason", label: "Fit Reason" },
  { key: "account_source", label: "Account Source" }, { key: "added_to_tal", label: "Added to Target List" }, { key: "excluded", label: "Excluded" },
];

function buildFit(a: Pick<CsvAccount, "passed" | "score">): string {
  const scored = a.score !== null && a.score !== undefined;
  if (scored && (a.score as number) < 40) return "Low";
  if (a.passed && (!scored || (a.score as number) >= 60)) return "High";
  return scored ? "Medium" : "";
}

function buildAccountRec(a: CsvAccount | undefined, custom: Col[]): Rec {
  if (!a) return {};
  const val = (k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();
  const out: Rec = { company_name: cleanCompanyName(a.name || val("company_name")) || a.domain, domain: a.domain };
  for (const c of ACCOUNT_ENRICH) out[c.key] = val(c.key);
  out.company_linkedin_url = val("company_linkedin_url");
  for (const c of custom) out[c.key] = val(c.key.slice(2));
  return {
    ...out, fit_score: a.score ?? "", fit: buildFit(a), confidence: a.confidence || "", fit_reason: a.reason || "",
    account_source: ACCOUNT_SOURCE[a.source || ""] || "", added_to_tal: a.addedToTal ? "Yes" : "No", excluded: a.excluded || "",
  };
}

const LEAD_SOURCE: Record<string, string> = { found: "Found by Harvin", uploaded: "Your sheet" };
const BUILD_LEAD_META: Col[] = [{ key: "lead_source", label: "Source" }];

async function buildLeadsCsv(run: RunDoc, actor: string, rows: CsvLead[], accounts: Map<string, CsvAccount>, partial: boolean, fileName: string): Promise<NextResponse> {
  if (rows.length === 0) return bad("There are no leads to export.");
  const paid = await chargeLeadExport(run.companyId, actor, rows.map(fromBuildLead), { partial, source: `List: ${run.name}` });
  if (paid.denied) return paid.denied;
  const exportable = paid.skipped ? rows.filter((_, i) => paid.keep[i]) : rows;
  const v = (l: CsvLead, k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
  const leadCustom: Col[] = (run.leadCustomFields || []).filter((f) => !LEAD_FIELDS.some((x) => x.key === f.key)).map((f) => ({ key: `l:${f.key}`, label: f.label }));
  const acctCustom: Col[] = (run.customFields || []).filter((f) => !ACCOUNT_FIELDS.some((x) => x.key === f.key)).map((f) => ({ key: `c:${f.key}`, label: f.label }));
  const cols = [...PERSON_CORE, ...PERSON_CONTACT, ...BUILD_ACCOUNT_CORE, ...PERSON_PROFILE, ...BUILD_LEAD_META, ...companyLabels(ACCOUNT_ENRICH), ...prefixLabels(BUILD_ACCOUNT_META, "Account", ["fit_score", "fit", "confidence", "fit_reason"]), ...leadCustom, ...companyLabels(acctCustom)];
  const body = exportable.map((l) => {
    const n = nameParts(cleanPersonName(v(l, "full_name") || `${v(l, "first_name")} ${v(l, "last_name")}`.trim()), v(l, "first_name"), v(l, "last_name"));
    const a = accounts.get(l.accountDomain);
    const rec: Rec = {
      ...buildAccountRec(a, acctCustom),
      company_name: cleanCompanyName(a?.name || a?.input?.company_name || v(l, "company_name")) || l.accountDomain, domain: l.accountDomain,
      full_name: n.full, first_name: n.first, last_name: n.last, job_title: v(l, "job_title"), seniority: seniorityOf(v(l, "job_title")),
      email: v(l, "email"), phone: v(l, "phone"), linkedin_url: v(l, "linkedin_url"),
      lead_source: LEAD_SOURCE[l.source] || "Your sheet",
    };
    for (const k of PERSON_PROFILE_KEYS) rec[k] = v(l, k);
    for (const c of leadCustom) rec[c.key] = v(l, c.key.slice(2));
    return cellsOf(cols, rec);
  });
  return new NextResponse(csvOf(headOf(cols), body), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName}"`, "X-Export-Count": String(exportable.length), "X-Export-Total": String(rows.length) } });
}

function columnJobOf(r: { status?: string; tasks?: Array<{ columns?: string[]; status: string; domains?: string[] }> }) {
  if (r.status !== "queued" && r.status !== "running") return null;
  const tasks = r.tasks || [];
  if (tasks.some((t) => !t.columns?.length && (t.status === "pending" || t.status === "running"))) return null;
  const last = [...tasks].reverse().find((t) => t.columns?.length);
  if (!last) return null;
  const sig = [...(last.columns || [])].sort().join(",");
  const job = tasks.filter((t) => [...(t.columns || [])].sort().join(",") === sig);
  const size = (t: { domains?: string[] }) => t.domains?.length || 0;
  const total = new Set(job.flatMap((t) => t.domains || [])).size;
  const all = job.reduce((n, t) => n + size(t), 0);
  const finished = job.filter((t) => t.status === "done" || t.status === "error").reduce((n, t) => n + size(t), 0);
  const pct = all ? Math.round((finished / all) * 100) : 0;
  const labels = (last.columns || []).map((k) => ENRICH_COLUMNS.find((c) => c.key === k)?.label || ACCOUNT_FIELDS.find((f) => f.key === k)?.label || k);
  return { labels, total, pct, finishing: job.every((t) => t.status === "done" || t.status === "error") };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const m = await me(sp.get("actor") || "");
  if (!m) return bad("Unauthorized", 403);
  await connectDB();
  const view = sp.get("view") || "list";
  const ws = new Map(m.projects.map((p) => [p.id, p.clientName]));

  if (view === "context") {
    const [ctx, company, tierKey, wallet, profilesOut] = await Promise.all([
      BuildContext.findOne({ companyId: m.companyId }).lean<Record<string, string> | null>(),
      EnterpriseCompany.findOne({ companyId: m.companyId }).select("name domain").lean<{ name?: string; domain?: string } | null>(),
      tierFor(m.companyId),
      walletOf(m.companyId, m.email),
      companyProfiles(m.companyId),
    ]);
    const tier = tierOfKey(tierKey);
    const plan = { tier: tier.key, name: tier.name, free: tier.key === "free", preview: PREVIEW_COMPANIES, features: tier.features, profiles: tier.profiles, balance: wallet.balance, freeReveals: wallet.freeReveals, discoverAccounts: FREE_PLAN.discoverAccounts };
    return NextResponse.json({ context: ctx || {}, company: { name: company?.name || "", domain: company?.domain || "" }, projects: m.projects, head: !!m.head, profiles: profilesOut, plan });
  }

  if (view === "preview") {
    let icpIn: IcpLike = {};
    try { icpIn = JSON.parse(sp.get("icp") || "{}") as IcpLike; } catch { return bad("Couldn't read the filters."); }
    return previewResponse(icpIn);
  }

  if (view === "health") {
    const h = await health();
    return NextResponse.json({ ok: h.ok, busy: !!h.json?.busy, limits: h.json?.limits || {} });
  }

  if (view === "list") {
    const runs = await BuildRun.find({ companyId: m.companyId, projectId: { $in: m.projectIds } }).sort({ createdAt: -1 }).limit(Math.min(500, Number(sp.get("limit")) || 20))
      .select({ "tasks.domains": 0, "tasks.progress": 0, "tasks.error": 0, "uploads.accounts.mapping": 0, "uploads.leads.mapping": 0, errors: 0, profileFields: 0, customFields: 0, leadCustomFields: 0 }).lean<RunDoc[]>();
    const inList = runs.length ? new Map((await BuildAccount.aggregate<{ _id: string; n: number }>([{ $match: { runId: { $in: runs.map((r) => r.id) }, excluded: "" } }, { $group: { _id: "$runId", n: { $sum: 1 } } }])).map((x) => [x._id, x.n])) : new Map<string, number>();
    return NextResponse.json({ runs: runs.map((r) => {
      const out = runOut(r, ws.get(r.projectId) || "");
      if (sp.get("slim") === "1") Object.assign(out, { icp: {}, context: {}, uploads: {} });
      return { ...out, counts: { ...out.counts, resultAccounts: inList.get(r.id) || 0 } };
    }) });
  }

  const id = sp.get("id") || "";
  const run = await BuildRun.findOne({ id }).lean<RunDoc | null>();
  if (!run || !canSee(m, run)) return bad("Build not found", 404);

  if (view === "titles") {
    const rows = await BuildLead.find({ runId: id }).select("input.job_title enriched.job_title").limit(20000).lean<Array<{ input?: Record<string, string>; enriched?: Record<string, string> }>>();
    return NextResponse.json({ items: titleSuggestions(rows.map((l) => String(l.input?.job_title || l.enriched?.job_title || "")), sp.get("q") || "") });
  }

  if (view === "run") {
    if (run.status === "queued" || run.status === "running") runOnce(`build:${id}`, 3000, () => advance(id));
    return NextResponse.json({ run: runOut(run, ws.get(run.projectId) || "") });
  }

  if (view === "ranked") {
    const accts = await BuildAccount.find({ runId: id, excluded: "" }).select("domain name input enriched estimated score rank passed confidence reason leadSearched")
      .lean<Array<{ domain: string; name: string; input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string>; score: number | null; rank?: number | null; passed: boolean | null; confidence?: string; reason?: string; leadSearched?: boolean }>>();
    const pick = (a: (typeof accts)[number], k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();
    const items = accts.map((a) => ({
      domain: a.domain, name: cleanCompanyName(a.name || a.input?.company_name || "") || a.domain, score: typeof a.score === "number" ? a.score : null, passed: !!a.passed,
      confidence: a.confidence || "", reason: a.reason || "", industry: pick(a, "industry") || pick(a, "category"), employees: pick(a, "employee_count"),
      location: pick(a, "location") || pick(a, "country"), searched: !!a.leadSearched,
      funding: pick(a, "funding_stage"), revenue: pick(a, "annual_revenue"), linkedin: pick(a, "company_linkedin_url"),
      rank: typeof a.rank === "number" ? a.rank : -1,
    })).sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || y.rank - x.rank || x.name.localeCompare(y.name)).map(({ rank, ...rest }) => { void rank; return rest; });
    return NextResponse.json({ run: runOut(run, ws.get(run.projectId) || ""), items });
  }

  if (view === "leads") {
    const q = (sp.get("q") || "").trim();
    const gate = await freeGate(m.companyId);
    const per = Math.min(100, Math.max(5, Number(sp.get("per")) || 25));
    const page = Math.max(1, Number(sp.get("page")) || 1);
    if (gate && sp.get("format") === "csv") return upgradeRequired();
    const base: Record<string, unknown> = { runId: id };
    if (q) {
      const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
      const acctHits = await BuildAccount.find({ runId: id, $or: [{ name: rx }, { domain: rx }] }).distinct("domain");
      base.$or = [{ "input.full_name": rx }, { "input.first_name": rx }, { "input.last_name": rx }, { "input.job_title": rx }, { "input.email": rx }, { accountDomain: { $in: acctHits } }];
    }
    const lf = await listLeadFilter(id, sp, base);
    if (lf.keys) base.key = { $in: lf.keys };
    if (sp.get("all") === "1" || sp.get("format") === "csv") {
      const allRows = await BuildLead.find(base).sort({ accountDomain: 1, key: 1 }).limit(20000).lean<Array<{ key: string; accountDomain: string; source: string; input: Record<string, string>; enriched: Record<string, string> }>>();
      const v = (l: (typeof allRows)[number], k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
      if (sp.get("all") === "1") {
        const names = new Map((await BuildAccount.find({ runId: id }).select("domain name").lean<Array<{ domain: string; name?: string }>>()).map((a) => [a.domain, a.name || a.domain]));
        const cellOf = (val: string) => (val ? { value: val, state: "enriched" } : { value: "", state: "missing" });
        return NextResponse.json({ total: allRows.length, items: allRows.map((l) => ({
          key: l.key, source: l.source, tier: "", accountDomain: l.accountDomain, accountName: cleanCompanyName(names.get(l.accountDomain) || v(l, "company_name")) || l.accountDomain, accountEmployees: "",
          name: cleanPersonName(v(l, "full_name") || `${v(l, "first_name")} ${v(l, "last_name")}`.trim()),
          fields: { job_title: cellOf(v(l, "job_title")), linkedin_url: cellOf(v(l, "linkedin_url")), email: cellOf(v(l, "email")), phone: cellOf(v(l, "phone")) },
        })) });
      }
      const accounts = new Map((await BuildAccount.find({ runId: id, domain: { $in: Array.from(new Set(allRows.map((l) => l.accountDomain))) } }).select(CSV_ACCOUNT_SELECT).lean<CsvAccount[]>()).map((a) => [a.domain, a]));
      return buildLeadsCsv(run, m.email, allRows, accounts, sp.get("partial") === "1", `${(run.name || "build").replace(/[^\w.-]+/g, "_")}-leads.csv`);
    }
    const total = await BuildLead.countDocuments(base);
    const pages = Math.max(1, Math.ceil(total / per));
    const p = Math.min(page, pages);
    const rows = await fillRevealed(m.companyId, await BuildLead.find(base).sort({ accountDomain: 1, key: 1 }).skip((p - 1) * per).limit(per)
      .lean<Array<{ key: string; accountDomain: string; source: string; input: Record<string, string>; enriched: Record<string, string>; matchedTier?: string }>>());
    const accts = await BuildAccount.find({ runId: id, domain: { $in: Array.from(new Set(rows.map((r) => r.accountDomain))) } }).select("domain name input enriched")
      .lean<Array<{ domain: string; name?: string; input?: Record<string, string>; enriched?: Record<string, string> }>>();
    const acctBy = new Map(accts.map((a) => [a.domain, a]));
    const leadCell = (l: (typeof rows)[number], key: string) => {
      if (l.source === "found") { const v = String(l.input?.[key] || l.enriched?.[key] || "").trim(); return v ? { value: v, state: "enriched" } : { value: "", state: "missing" }; }
      const up = String(l.input?.[key] || "").trim();
      if (up) return { value: up, state: "uploaded" };
      const en = String(l.enriched?.[key] || "").trim();
      return en ? { value: en, state: "enriched" } : { value: "", state: "missing" };
    };
    return NextResponse.json({
      total, page: p, pages, per, locked: false, options: lf.options, facets: lf.facets,
      profileFields: LEAD_FIELDS.filter((f) => f.profile && run.profileFields?.leads?.includes(f.key)).map((f) => ({ key: f.key, label: f.label })),
      items: (await (async () => {
        const photos = await photosFor(rows.map((l) => String(l.input?.linkedin_url || l.enriched?.linkedin_url || "")));
        return rows.map((l) => ({ l, photo: String(l.enriched?.photo_url || "") || photoOf(photos, String(l.input?.linkedin_url || l.enriched?.linkedin_url || "")) }));
      })()).map(({ l, photo }) => {
        const a = acctBy.get(l.accountDomain);
        return {
          key: l.key, source: l.source, tier: l.matchedTier || "", photo,
          name: cleanPersonName(l.input?.full_name || `${l.input?.first_name || ""} ${l.input?.last_name || ""}`.trim()),
          accountDomain: l.accountDomain, accountName: cleanCompanyName(a?.name || a?.input?.company_name || l.input?.company_name || "") || l.accountDomain,
          accountEmployees: a?.input?.employee_count || a?.enriched?.employee_count || "",
          company: lf.companyOf(l.accountDomain),
          fields: Object.fromEntries(LEAD_FIELDS.map((f) => [f.key, leadCell(l, f.key)])),
        };
      }),
    });
  }

  if (view === "results") {
    const q = (sp.get("q") || "").trim().toLowerCase();
    const filter = sp.get("filter") || "all";
    const gate = await freeGate(m.companyId);
    const per = gate ? gate.per : Math.min(100, Math.max(10, Number(sp.get("per")) || 25));
    const page = Math.max(1, Number(sp.get("page")) || 1);
    if (gate && (page > 1 || sp.get("format") === "csv" || sp.get("all") === "1")) return upgradeRequired();
    const base: Record<string, unknown> = { runId: id };
    const and: Array<Record<string, unknown>> = [];
    const f = parseFilters(sp.get("f"));
    const leadDomains = f.hasLeads || filter === "leads" ? (await BuildLead.distinct("accountDomain", { runId: id })).map(String) : null;
    const fq = accountFilterQuery(withoutKeys(f, FACET_FILTER_KEYS), { valuePaths: buildValuePaths, namePaths: ["name", "input.company_name", "domain"], leadDomains: leadDomains || [], domainPath: "domain", fit: { passedPath: "passed", scorePath: "score" } });
    const colClauses: Array<Record<string, unknown>> = Object.keys(fq).length ? [fq] : [];
    const facetRows = await BuildAccount.find({ runId: id, ...fq }).select(projectionFor(buildValuePaths, undefined, ["domain", "excluded"])).limit(20000).lean<Array<Record<string, unknown>>>();
    const projected = facetRows.map((r) => ({ domain: String(r.domain || ""), excluded: String(r.excluded || ""), row: effectiveRow(r, buildValuePaths) }));
    const facetFilters = onlyKeys(f, FACET_FILTER_KEYS);
    const facetOn = countActive(facetFilters) > 0;
    const passing = facetOn ? projected.filter((r) => matchesFilters(r.row, facetFilters)) : projected;
    if (facetOn) colClauses.push({ domain: { $in: passing.map((r) => r.domain) } });
    const facets = facetsExcludingSelf(projected.filter((r) => !r.excluded).map((r) => r.row), facetFilters);
    and.push(...colClauses);
    const fits = filter === "fit" ? ["strong"] : filter.split(",").filter((x) => x === "strong" || x === "medium" || x === "low");
    if (fits.length && fits.length < 3) {
      const fitClause: Record<string, Array<Record<string, unknown>>> = {
        strong: [{ passed: true, score: null }, { passed: true, score: { $gte: 60 } }],
        medium: [{ passed: { $ne: true }, score: { $gte: 40 } }, { passed: { $ne: true }, score: null }, { passed: true, score: { $gte: 40, $lt: 60 } }],
        low: [{ score: { $lt: 40 } }],
      };
      and.push({ $or: fits.flatMap((k) => fitClause[k]) });
    }
    if (filter === "not_relevant") { base.score = { $lt: 20 }; }
    if (filter === "review") base.score = null;
    if (filter === "excluded") and.push({ $or: [{ excluded: { $in: LIST_EXCLUDED } }, { late: true, excluded: { $ne: "" } }] });
    else base.excluded = "";
    if (filter === "pending") base.addedToTal = false;
    if (filter === "leads") and.push({ domain: { $in: leadDomains || [] } });
    if (filter.startsWith("filled:")) {
      const k = filter.slice(7).replace(/[^a-z_]/g, "");
      const has = (path: string) => ({ [path]: { $exists: true, $nin: ["", null] } });
      const none = (path: string) => ({ $or: [{ [path]: { $exists: false } }, { [path]: { $in: ["", null] } }] });
      and.push({ $or: [{ source: "discovered", ...has(`input.${k}`) }, { source: "discovered", ...has(`enriched.${k}`) }, { source: { $ne: "discovered" }, ...has(`enriched.${k}`), ...none(`input.${k}`) }] });
    }
    const qClause = q ? { $or: [{ domain: { $regex: escRx(q), $options: "i" } }, { name: { $regex: escRx(q), $options: "i" } }] } : null;
    if (qClause) and.push(qClause);
    if (and.length) base.$and = and;
    const countClauses = qClause ? [...colClauses, qClause] : colClauses;
    if (sp.get("all") === "1" || sp.get("format") === "csv") {
      const allAccts = await BuildAccount.find(base).sort({ score: -1, rank: -1, name: 1 }).limit(20000).lean<Array<CsvAccount & { name: string; excluded: string }>>();
      const leadCounts = new Map((await BuildLead.aggregate<{ _id: string; n: number }>([{ $match: { runId: id } }, { $group: { _id: "$accountDomain", n: { $sum: 1 } } }])).map((x) => [x._id, x.n]));
      if (sp.get("all") === "1") return NextResponse.json({ items: allAccts.filter((a) => !a.excluded).map((a) => ({ domain: a.domain, leads: leadCounts.get(a.domain) || 0 })), total: allAccts.length });
      const pick = new Set((sp.get("domains") || "").split(",").map((d) => d.trim()).filter(Boolean));
      const chosen = pick.size ? allAccts.filter((a) => pick.has(a.domain)) : allAccts;
      if (chosen.length === 0) return bad("There are no accounts to export.");
      const paid = await chargeExport(run.companyId, m.email, chosen.map((a) => ({ domain: a.domain, company: a.name, leads: [] })), { partial: sp.get("partial") === "1", confirmed: sp.get("confirmed") === "1", source: `List: ${run.name}` });
      if (paid.denied) return paid.denied;
      const exported = chosen.filter((_, i) => paid.keepAccount[i]);
      const custom: Col[] = (run.customFields || []).filter((f) => !ACCOUNT_FIELDS.some((x) => x.key === f.key)).map((f) => ({ key: `c:${f.key}`, label: f.label }));
      const cols = [...BUILD_ACCOUNT_CORE, ...ACCOUNT_ENRICH, ...BUILD_ACCOUNT_META.slice(0, 4), { key: "leads", label: "Leads" }, ...BUILD_ACCOUNT_META.slice(4), ...custom];
      const body = csvOf(headOf(cols), exported.map((a) => cellsOf(cols, { ...buildAccountRec(a, custom), leads: leadCounts.get(a.domain) || 0 })));
      return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${(run.name || "build").replace(/[^\w.-]+/g, "_")}-accounts.csv"`, "X-Export-Count": String(exported.length), "X-Export-Total": String(chosen.length) } });
    }
    const total = await BuildAccount.countDocuments(base);
    const pages = Math.max(1, Math.ceil(total / per));
    const p = Math.min(page, pages);
    if (gate) base.$and = [...((base.$and as Array<Record<string, unknown>> | undefined) || []), { domain: { $in: Array.from(gate.domains) } }];
    type AcctDoc = {
      domain: string; name: string; source: string; input: Record<string, string>; enriched: Record<string, string>; estimated: Record<string, string>;
      score: number | null; confidence: string; reason: string; passed: boolean | null; contactStatus: string; excluded: string; addedToTal: boolean; leadSearched?: boolean;
    };
    const sortParam = sp.get("sort") || "";
    const sortKey = sortParam.replace(/^-/, "");
    const sortDir = sortParam.startsWith("-") ? -1 : 1;
    let accts: AcctDoc[];
    if (sortKey && sortKey !== "score") {
      const numKind: Record<string, NumKind> = { employee_count: "employees", annual_revenue: "revenue", mau: "mau", store_count: "stores" };
      const lite = await BuildAccount.find(base).select("domain name input enriched estimated").limit(20000).lean<Array<{ domain: string; name?: string; input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string> }>>();
      const raw = (r: (typeof lite)[number]) => sortKey === "name" ? String(r.name || r.input?.company_name || r.domain) : String(r.input?.[sortKey] || r.enriched?.[sortKey] || r.estimated?.[sortKey] || "").trim();
      const keyed = lite.map((r) => { const v = raw(r); return { domain: r.domain, name: String(r.name || r.domain), v: numKind[sortKey] ? numericOf(v, numKind[sortKey]) : v || null }; });
      keyed.sort((a, b) => {
        const ea = a.v === null || a.v === "", eb = b.v === null || b.v === "";
        if (ea || eb) return ea === eb ? a.name.localeCompare(b.name) : ea ? 1 : -1;
        const d = typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), undefined, { numeric: true, sensitivity: "base" });
        return sortDir * d || a.name.localeCompare(b.name);
      });
      const pageDomains = keyed.slice((p - 1) * per, p * per).map((k) => k.domain);
      const docs = await BuildAccount.find({ runId: id, domain: { $in: pageDomains } }).lean<AcctDoc[]>();
      const byDomain = new Map(docs.map((d) => [d.domain, d]));
      accts = pageDomains.map((d) => byDomain.get(d)).filter((d): d is AcctDoc => !!d);
    } else {
      accts = await BuildAccount.find(base).sort({ score: sortKey === "score" ? sortDir : -1, rank: sortKey === "score" ? sortDir : -1, name: 1 }).skip((p - 1) * per).limit(per).lean<AcctDoc[]>();
    }
    const leads = await fillRevealed(m.companyId, await BuildLead.find({ runId: id, accountDomain: { $in: accts.map((a) => a.domain) } }).lean<Array<{ key: string; accountDomain: string; source: string; input: Record<string, string>; enriched: Record<string, string>; matchedTier?: string }>>());
    const leadPhotos = await photosFor(leads.map((l) => String(l.input?.linkedin_url || l.enriched?.linkedin_url || "")));
    const tal = await TalAccount.find({ companyId: m.companyId, projectId: run.projectId, domain: { $in: accts.map((a) => a.domain) } }).select("domain state").lean<Array<{ domain: string; state?: string }>>();
    const stateBy = new Map(tal.map((t) => [t.domain, t.state || "candidate"]));
    const queued = new Map<string, Set<string> | null>();
    for (const t of (run.tasks || []).filter((x) => (x.kind === "extras" || x.kind === "mau") && (x.status === "pending" || x.status === "running"))) {
      const cols = t.columns?.length ? t.columns : t.kind === "mau" ? ["mau"] : null;
      for (const d of t.domains) {
        const had = queued.get(d);
        queued.set(d, had === null || cols === null ? null : new Set([...(had || []), ...cols]));
      }
    }
    const isQueued = (domain: string, key: string) => queued.has(domain) && (queued.get(domain) === null || !!queued.get(domain)?.has(key));
    const cell = (f: { key: string }, a: { domain?: string; input: Record<string, string>; enriched: Record<string, string>; estimated: Record<string, string>; tried?: string[] }) => {
      const up = String(a.input?.[f.key] || "").trim();
      if (up) return { value: up, state: "uploaded" };
      const en = String(a.enriched?.[f.key] || a.estimated?.[f.key] || "").trim();
      if (en) return { value: en, state: "enriched" };
      if (f.key === "country") {
        const hq = String(a.input?.location || a.enriched?.location || a.estimated?.location || "").split(",").pop()?.trim();
        if (hq) return { value: hq, state: "enriched" };
      }
      if (!ENRICH_COLUMN_KEYS.includes(f.key)) return { value: "", state: "missing" };
      if (a.domain && isQueued(a.domain, f.key) && !(a.tried || []).includes(f.key)) return { value: "", state: "queued" };
      if (Array.isArray(a.tried) && !a.tried.includes(f.key)) return { value: "", state: "untried" };
      return { value: "", state: "missing" };
    };
    const [counts, filteredLeads] = await Promise.all([
      BuildAccount.aggregate<{ _id: null; all: number; fit: number; medium: number; low: number; notRelevant: number; review: number; excluded: number; added: number }>([
        { $match: countClauses.length ? { runId: id, $and: countClauses } : { runId: id } },
        { $addFields: { inList: { $eq: ["$excluded", ""] }, scored: { $ne: [{ $ifNull: ["$score", null] }, null] } } },
        { $addFields: { isLow: { $and: ["$scored", { $lt: ["$score", 40] }] }, isPassed: { $and: [{ $eq: ["$passed", true] }, { $or: [{ $not: ["$scored"] }, { $gte: ["$score", 60] }] }] } } },
        { $group: {
          _id: null,
          all: { $sum: { $cond: ["$inList", 1, 0] } },
          fit: { $sum: { $cond: [{ $and: ["$isPassed", "$inList"] }, 1, 0] } },
          medium: { $sum: { $cond: [{ $and: ["$inList", { $not: ["$isPassed"] }, { $not: ["$isLow"] }] }, 1, 0] } },
          low: { $sum: { $cond: [{ $and: ["$inList", "$isLow"] }, 1, 0] } },
          notRelevant: { $sum: { $cond: [{ $and: ["$inList", { $not: ["$isPassed"] }, "$scored", { $lt: ["$score", 20] }] }, 1, 0] } },
          review: { $sum: { $cond: [{ $and: ["$inList", { $not: ["$scored"] }] }, 1, 0] } },
          excluded: { $sum: { $cond: [{ $or: [{ $in: ["$excluded", LIST_EXCLUDED] }, { $and: [{ $eq: ["$late", true] }, { $ne: ["$excluded", ""] }] }] }, 1, 0] } },
          added: { $sum: { $cond: ["$addedToTal", 1, 0] } },
        } },
      ]),
      countClauses.length
        ? BuildAccount.distinct("domain", { runId: id, excluded: "", $and: countClauses }).then((domains) => BuildLead.countDocuments({ runId: id, accountDomain: { $in: domains.map(String) } }))
        : Promise.resolve(null),
    ]);
    const allAccts = await BuildAccount.find({ runId: id, excluded: "" }).select("source input enriched").lean<Array<{ source: string; input?: Record<string, string>; enriched?: Record<string, string> }>>();
    const allLeads = await BuildLead.find({ runId: id }).select("source input enriched").lean<Array<{ source: string; input?: Record<string, string>; enriched?: Record<string, string> }>>();
    const filled = (v: unknown) => String(v ?? "").trim() !== "";
    const coverage = (rows: typeof allAccts, fields: Array<{ key: string; label: string }>, harvinSource: string) => fields.map((f) => {
      let before = 0, harvin = 0;
      for (const r of rows) {
        if (r.source === harvinSource) { if (filled(r.input?.[f.key]) || filled(r.enriched?.[f.key])) harvin += 1; continue; }
        if (filled(r.input?.[f.key])) before += 1;
        else if (filled(r.enriched?.[f.key])) harvin += 1;
      }
      return { key: f.key, label: f.label, before, harvin, total: rows.length };
    }).filter((c) => c.harvin > 0 || c.before > 0);
    const ACCT_COVER = ["industry", "category", "business_type", "employee_count", "annual_revenue", "location", "country", "company_linkedin_url", "technologies", "funding_stage"];
    const LEAD_COVER = ["job_title", "email", "phone", "linkedin_url"];
    return NextResponse.json({
      coverage: {
        accounts: coverage(allAccts, ACCOUNT_FIELDS.filter((f) => ACCT_COVER.includes(f.key)), "discovered"),
        leads: coverage(allLeads, LEAD_FIELDS.filter((f) => LEAD_COVER.includes(f.key)), "found"),
        accountTotal: allAccts.length, leadTotal: allLeads.length,
      },
      run: runOut(run, ws.get(run.projectId) || ""),
      accountFields: listAccountFields(run).map((f) => ({ key: f.key, label: f.label, extra: !!f.extra, inRun: f.inRun })),
      leadFields: LEAD_FIELDS.filter((f) => !["first_name", "last_name", "company_name", "company_domain"].includes(f.key)).map((f) => ({ key: f.key, label: f.label })),
      counts: counts[0] || { all: 0, fit: 0, medium: 0, low: 0, notRelevant: 0, review: 0, excluded: 0, added: 0 },
      filteredLeads,
      facets,
      total, page: p, pages, per, locked: !!gate,
      items: accts.map((a) => ({
        domain: a.domain, name: cleanCompanyName(a.name || a.input?.company_name || "") || a.domain, source: a.source, score: a.score, confidence: a.confidence, reason: a.reason, passed: a.passed,
        excluded: a.excluded, inTal: stateBy.get(a.domain) === "active", searched: !!a.leadSearched,
        fields: Object.fromEntries(listAccountFields(run).map((f) => { const c = cell(f, a); return [f.key, a.source === "discovered" && c.state === "uploaded" ? { ...c, state: "enriched" } : c]; })),
        leads: leads.filter((l) => l.accountDomain === a.domain).map((l) => ({
          key: l.key, source: l.source, tier: l.matchedTier || "", photo: String(l.enriched?.photo_url || "") || photoOf(leadPhotos, String(l.input?.linkedin_url || l.enriched?.linkedin_url || "")),
          name: cleanPersonName(l.input.full_name || `${l.input.first_name || ""} ${l.input.last_name || ""}`.trim()),
          fields: Object.fromEntries(LEAD_FIELDS.map((f) => [f.key, l.source === "found"
            ? (String(l.input?.[f.key] || l.enriched?.[f.key] || "").trim() ? { value: String(l.input?.[f.key] || l.enriched?.[f.key]).trim(), state: "enriched" } : { value: "", state: "missing" })
            : cell(f, { input: l.input || {}, enriched: l.enriched || {}, estimated: {} })])),
        })),
      })),
    });
  }

  return bad("Unknown view");
}

function cleanRows(raw: unknown, fields: Array<{ key: string }>, max: number): Array<Record<string, string>> {
  if (!Array.isArray(raw)) return [];
  const keys = new Set(fields.map((f) => f.key));
  const out: Array<Record<string, string>> = [];
  for (const r of raw.slice(0, max) as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") continue;
    const row: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) if (keys.has(k)) { const s = str(v, 500); if (s) row[k] = s; }
    out.push(row);
  }
  return out;
}

async function previewResponse(icpIn: IcpLike) {
  const criteria = criteriaFrom({ ...icpIn, criteria: Array.from(new Set([...(icpIn.criteria || []), "size", "geography", "workforce"])) });
  if (!criteria.industries.length && !(icpIn.industries || []).length) return NextResponse.json({ total: 0, companies: [] });
  criteria.excludeJunk = true;
  const out = await (solrConfigured() ? searchSolr(criteria, 0, 12).catch(() => searchMongo(criteria, 0, 12)) : searchMongo(criteria, 0, 12)).catch(() => null);
  if (!out) return bad("Couldn't load a preview right now. Try again.", 502);
  return NextResponse.json({ total: out.total ?? out.atLeast ?? out.hits.length, approx: out.total == null, companies: out.hits.slice(0, 12).map((h) => ({ name: h.name, domain: h.domain, industry: h.industry, country: h.country, city: h.city, linkedin: h.linkedinUrl || "", employees: h.employees })) });
}

export async function POST(req: NextRequest) {
  const peek = await req.clone().json().catch(() => ({})) as { actor?: unknown };
  const res = await handlePost(req);
  if (res.status < 400 && (peek as { action?: unknown }).action !== "preview") {
    const who = await me(str(peek.actor, 200)).catch(() => null);
    if (who) await bumpResponses(who.companyId);
  }
  return res;
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const m = await me(str(body.actor, 200));
  if (!m) return bad("Unauthorized", 403);
  await connectDB();
  const action = str(body.action, 40);

  if (action === "preview") return previewResponse((body.icp && typeof body.icp === "object" ? body.icp : {}) as IcpLike);

  if (action === "exportLeads") {
    if (await freeGate(m.companyId)) return upgradeRequired();
    const id = str(body.id, 80);
    const run = await BuildRun.findOne({ id }).lean<RunDoc | null>();
    if (!run || !canSee(m, run)) return bad("Build not found", 404);
    const picks = (Array.isArray(body.keys) ? body.keys : []).map((k) => String(k || "")).filter(Boolean).slice(0, 20000);
    if (picks.length === 0) return bad("Select leads to export.");
    const want = new Set(picks);
    const keys = Array.from(new Set(picks.map((k) => k.slice(k.indexOf(":") + 1))));
    const rows = (await BuildLead.find({ runId: id, key: { $in: keys } }).sort({ accountDomain: 1, key: 1 }).lean<CsvLead[]>()).filter((l) => want.has(`${l.accountDomain}:${l.key}`));
    const accounts = new Map((await BuildAccount.find({ runId: id, domain: { $in: Array.from(new Set(rows.map((l) => l.accountDomain))) } }).select(CSV_ACCOUNT_SELECT).lean<CsvAccount[]>()).map((a) => [a.domain, a]));
    return buildLeadsCsv(run, m.email, rows, accounts, body.partial === true, `${(run.name || "build").replace(/[^\w.-]+/g, "_")}-leads-selected.csv`);
  }

  if (action === "autofillContext") {
    let domain = normDomain(str(body.domain, 300));
    if (!domain && (str(body.profileId, 60) || "own") === "own") domain = normDomain((await EnterpriseCompany.findOne({ companyId: m.companyId }).select("domain").lean<{ domain?: string } | null>())?.domain || "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain)) return bad("Add the company's website domain first, e.g. acme.com.");
    const filled = await autofillProfile(domain);
    if (!filled) return NextResponse.json({ error: `Couldn't read enough about ${domain}. Fill in the details yourself.` }, { status: 422 });
    return NextResponse.json({ ok: true, domain, ...filled });
  }

  if (action === "saveContext") {
    const c = (body.context || {}) as Record<string, unknown>;
    const context = {
      overview: str(c.overview), products: str(c.products), won: str(c.won), lost: str(c.lost), clients: str(c.clients, 20000), dnc: str(c.dnc, 20000),
      leadTargets: str(c.leadTargets), topTitles: str(c.topTitles), seniority: str(c.seniority, 300), leadRegions: str(c.leadRegions, 1000), leadAvoid: str(c.leadAvoid), pitch: str(c.pitch), sellsTo: sellsToOf(c.sellsTo),
    };
    if (!context.overview) return bad("Tell us what the company does.");
    if (!context.sellsTo && body.requireSellsTo) return bad("Tell us who the customers are: businesses (B2B), consumer brands (B2C) or both.");
    const notDomains = [...context.clients.split(/[\n,;]+/), ...context.dnc.split(/[\n,;]+/)].map((x) => x.trim()).filter((x) => x && !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(normDomain(x)));
    if (notDomains.length) return bad(`Active customers and Do Not Contact take company domains only (e.g. acme.com), so the right company is matched. Replace: ${notDomains.slice(0, 3).join(", ")}${notDomains.length > 3 ? ` and ${notDomains.length - 3} more` : ""}.`);
    const pid = str(body.profileId, 60) || "own";
    if (pid === "own") {
      await BuildContext.updateOne({ companyId: m.companyId }, { $set: { ...context, updatedBy: m.email } }, { upsert: true });
      await logActivity(m, "icp", "Company Profile updated", context.overview.slice(0, 120));
      return NextResponse.json({ ok: true, id: "own", context, message: "Company Profile saved." });
    }
    if (!m.head) return bad("Only an admin can add or change other company profiles.", 403);
    const domain = normDomain(str(body.domain, 300));
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain)) return bad("Add the company's website domain, e.g. acme.com.");
    const label = domain.split(".")[0];
    const name = str(body.name, 120) || label.charAt(0).toUpperCase() + label.slice(1);
    const id = pid === "new" ? `cp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : pid;
    if (pid !== "new" && !(await ClientCompanyProfile.exists({ id, companyId: m.companyId }))) return bad("That company profile no longer exists.", 404);
    if (pid === "new") {
      const tier = tierOfKey(await tierFor(m.companyId));
      const extra = tier.profiles === null ? 50 : Math.max(0, tier.profiles - 1);
      if ((await ClientCompanyProfile.countDocuments({ companyId: m.companyId })) >= extra) {
        if (tier.profiles === null) return bad("You can keep up to 50 company profiles. Delete one you no longer use.");
        return NextResponse.json({ error: tier.profiles === 1 ? `The ${tier.name} plan includes one Company Profile. Upgrade to Growth for 3, or Enterprise for unlimited.` : `The ${tier.name} plan includes ${tier.profiles} Company Profiles. Delete one, or talk to sales about Enterprise for unlimited.`, code: "upgrade_required" }, { status: 402 });
      }
    }
    await ClientCompanyProfile.updateOne({ id, companyId: m.companyId }, { $set: { ...context, name, domain, updatedBy: m.email }, $setOnInsert: { id, companyId: m.companyId, createdBy: m.name || m.email } }, { upsert: true });
    await logActivity(m, "icp", `Company profile ${pid === "new" ? "added" : "updated"}: ${name}`, context.overview.slice(0, 120));
    return NextResponse.json({ ok: true, id, context, message: `${name} saved.` });
  }

  if (action === "deleteCompanyProfile") {
    if (!m.head) return bad("Only an admin can delete company profiles.", 403);
    const id = str(body.profileId, 60);
    if (!id || id === "own") return bad("Your own Company Profile can't be deleted.");
    const doc = await ClientCompanyProfile.findOneAndDelete({ id, companyId: m.companyId }).lean<ProfileRow | null>();
    if (!doc) return bad("That company profile no longer exists.", 404);
    await logActivity(m, "icp", `Company profile deleted: ${doc.name || id}`, "");
    return NextResponse.json({ ok: true, message: `${doc.name || "Company profile"} deleted.` });
  }

  if (action === "create") {
    const journey = body.journey === "generate" ? "generate" : "enrich";
    const projectId = m.head ? await ensurePoolProject(m.companyId) : (m.projectIds.includes(str(body.projectId, 120)) ? str(body.projectId, 120) : m.projectIds[0] || await ensureSdrProject({ companyId: m.companyId, email: m.email, name: m.name }).catch(() => ""));
    if (!projectId) return bad("Your workspace isn't set up yet.");
    const icpIn = (body.icp || {}) as Record<string, unknown>;
    const peopleCap = await peopleCapFor(m.companyId);
    const icp = {
      name: str(icpIn.name, 120), description: str(icpIn.description, 2000), customerProfile: str(icpIn.customerProfile, 2000),
      industries: list(icpIn.industries), ...splitLocations({ locations: list(icpIn.locations), excludeLocations: list(icpIn.excludeLocations), locationMode: icpIn.locationMode }), staffLocations: list(icpIn.staffLocations), excludeStaffLocations: list(icpIn.excludeStaffLocations), staffMinPct: staffMinPct(icpIn.staffMinPct), technologies: [] as string[], fundingStages: list(icpIn.fundingStages),
      sizeMin: num(icpIn.sizeMin), sizeMax: num(icpIn.sizeMax), revenueMin: num(icpIn.revenueMin), revenueMax: num(icpIn.revenueMax),
      mauMin: num(icpIn.mauMin), mauMax: num(icpIn.mauMax), storesMin: num(icpIn.storesMin), storesMax: num(icpIn.storesMax), leadLocations: list(icpIn.leadLocations, 30), leadsPerAccount: leadsPerAccount({ leadsPerAccount: num(icpIn.leadsPerAccount) ?? undefined }, peopleCap),
      businessModel: "", titles: list(icpIn.titles, 25), categories: list(icpIn.categories, 20),
      ...(lookalikeIn(icpIn.lookalike) ? { lookalike: lookalikeIn(icpIn.lookalike)! } : {}),
      ...(journey === "generate" && num(body.maxCompanies) ? { maxCompanies: Math.max(1, Math.min(MAX_FIND_COMPANIES, Math.round(num(body.maxCompanies) || 0))) } : {}),
    };
    const fieldsIn = (body.fields || {}) as Record<string, unknown>;
    const customFields = (Array.isArray(body.customFields) ? (body.customFields as Array<Record<string, unknown>>) : []).map((f) => ({ label: str(f.label, 60) })).filter((f) => f.label).slice(0, 10).map((f) => ({ key: customKey(f.label), label: f.label }));
    const leadCustomFields = (Array.isArray(body.leadCustomFields) ? (body.leadCustomFields as Array<Record<string, unknown>>) : []).map((f) => ({ label: str(f.label, 60) })).filter((f) => f.label).slice(0, 10).map((f) => ({ key: customKey(f.label), label: f.label }));
    const fields = {
      accounts: list(fieldsIn.accounts, 40).filter((k) => ACCOUNT_FIELDS.some((f) => f.key === k) || customFields.some((f) => f.key === k)),
      leads: list(fieldsIn.leads, 30).filter((k) => LEAD_FIELDS.some((f) => f.key === k) || leadCustomFields.some((f) => f.key === k)),
    };
    const scoringOn = body.scoring !== false;
    if (journey === "enrich") { const locked = await requireFeature(m.companyId, "dataEnrichment"); if (locked) return locked; }
    if (fields.accounts.some((k) => ACCOUNT_FIELDS.some((f) => f.key === k && f.premium)) || customFields.some((f) => fields.accounts.includes(f.key)) || leadCustomFields.some((f) => fields.leads.includes(f.key))) {
      const locked = await requireFeature(m.companyId, "researchFields");
      if (locked) return locked;
    }
    const pfIn = (body.profileFields || {}) as Record<string, unknown>;
    const collect = {
      leads: list(pfIn.leads, 20).filter((k) => LEAD_FIELDS.some((f) => f.key === k && f.profile)),
      accounts: list(pfIn.accounts, 20).filter((k) => ACCOUNT_FIELDS.some((f) => f.key === k && f.profile)),
    };
    const usesProfile = journey === "generate" || (scoringOn && !!str(body.profileId, 60));
    if (journey === "enrich" && usesProfile) {
      const prof = await IcpProfile.findOne({ id: str(body.profileId, 60), companyId: m.companyId }).lean<Record<string, unknown> | null>();
      if (!prof) return bad("That Target Profile no longer exists. Choose another one.");
      const titles = icp.titles.length ? icp.titles : list(prof.titles, 25);
      Object.assign(icp, {
        name: str(prof.name, 120), description: str(prof.description, 2000), customerProfile: str(prof.customerProfile, 2000),
        industries: list(prof.industries), ...splitLocations({ locations: list(prof.locations), excludeLocations: list(prof.excludeLocations), locationMode: prof.locationMode }), staffLocations: list(prof.staffLocations), excludeStaffLocations: list(prof.excludeStaffLocations), staffMinPct: staffMinPct(prof.staffMinPct), technologies: [] as string[], fundingStages: list(prof.fundingStages),
        sizeMin: num(prof.sizeMin), sizeMax: num(prof.sizeMax), revenueMin: num(prof.revenueMin), revenueMax: num(prof.revenueMax), mauMin: num(prof.mauMin), mauMax: num(prof.mauMax), storesMin: num(prof.storesMin), storesMax: num(prof.storesMax),
        businessModel: "", titles, categories: list(prof.categories, 20),
      });
    }
    if (journey === "generate") {
      if (icp.industries.length === 0 && !icp.lookalike) return bad("Pick at least one target industry or a lookalike company.");
      if (icp.lookalike && (await isFreePlan(m.companyId))) return NextResponse.json({ error: "Look-alike search isn't included on the free plan. Upgrade your plan to find companies like your best customers.", code: UPGRADE_CODE }, { status: 402 });
      if (icp.maxCompanies) {
        if (await isFreePlan(m.companyId)) icp.maxCompanies = Math.min(icp.maxCompanies, FREE_PLAN.discoverAccounts);
        const cost = !icp.lookalike ? companyCredits(icp.maxCompanies) : (await hasUnlimitedLookalikes(m.companyId)) ? 0 : lookalikeCredits(icp.maxCompanies);
        const { balance } = await walletOf(m.companyId, m.email);
        if (balance < cost) return NextResponse.json({ error: `Adding ${icp.maxCompanies.toLocaleString()} companies uses ${cost.toLocaleString()} credits and you have ${Math.floor(balance).toLocaleString()}. Pick fewer companies or add credits.`, code: "insufficient_credits", need: cost, balance: Math.floor(balance) }, { status: 402 });
      }
      const need = premiumCreditsNeeded(fields.accounts);
      if (need > 0) {
        const { balance } = await walletOf(m.companyId, m.email);
        if (balance < need) return NextResponse.json({ error: `Insufficient credits. Your premium criteria need up to ${need.toLocaleString()} credits for the first ${PREMIUM_CHECK_ACCOUNTS.toLocaleString()} accounts and you have ${Math.floor(balance).toLocaleString()}.`, code: "insufficient_credits", need, balance: Math.floor(balance) }, { status: 402 });
      }
      if (!icp.name) icp.name = [icp.industries.slice(0, 2).join(" & "), icp.locations.length ? icp.locations.slice(0, 2).join(", ") : icp.excludeLocations.length ? `not ${icp.excludeLocations.slice(0, 2).join(", ")}` : ""].filter(Boolean).join(" · ").slice(0, 120);
      if (!icp.customerProfile && !icp.description) {
        icp.customerProfile = [`Companies in ${icp.industries.join(", ")}`, icp.locations.length ? `based in ${icp.locations.join(", ")}` : "", icp.excludeLocations.length ? `not based in ${icp.excludeLocations.join(", ")}` : "", icp.sizeMin || icp.sizeMax ? `with ${icp.sizeMin ?? "any"} to ${icp.sizeMax ?? "any"} employees` : ""].filter(Boolean).join(" ");
      }
    }
    if (journey === "enrich" && !icp.name) icp.name = str((body.uploads as Record<string, Record<string, unknown>> | undefined)?.accounts?.fileName || (body.uploads as Record<string, Record<string, unknown>> | undefined)?.leads?.fileName, 120).replace(/\.(csv|xlsx|xls)$/i, "") || "Enrichment";
    if (icp.titles.length === 0 && !(journey === "enrich" && body.leadMode === "none") && !(journey === "generate" && body.leadMode === "selected")) return bad("Add at least one lead title, e.g. CEO.");

    const forId = str(body.companyProfileId, 60) || "own";
    const chosen = forId === "own" ? null : await ClientCompanyProfile.findOne({ id: forId, companyId: m.companyId }).lean<ProfileRow | null>();
    if (forId !== "own" && !chosen) return bad("That company profile no longer exists. Pick another one.");
    const saved = chosen || await BuildContext.findOne({ companyId: m.companyId }).lean<ProfileRow | null>();
    const context = { ...ctxOf(saved), ...(chosen ? { companyProfileId: forId, companyName: String(chosen.name || ""), domain: String(chosen.domain || "") } : {}) };
    if (!context.sellsTo) {
      const picked = sellsToOf(body.sellsTo);
      if (!picked) return bad(`Tell us who ${chosen ? chosen.name || "this company" : "your company"} sells to: businesses (B2B), consumer brands (B2C) or both.`);
      context.sellsTo = picked;
      if (chosen) await ClientCompanyProfile.updateOne({ id: forId, companyId: m.companyId }, { $set: { sellsTo: picked } });
      else await BuildContext.updateOne({ companyId: m.companyId }, { $set: { sellsTo: picked } }, { upsert: true });
    }

    const accounts = journey === "enrich" ? cleanRows(body.accounts, [...ACCOUNT_FIELDS, ...customFields], 5000) : [];
    const leads = journey === "enrich" ? cleanRows(body.leads, [...LEAD_FIELDS, ...leadCustomFields], 10000) : [];
    if (journey === "enrich" && accounts.length === 0 && leads.length === 0) return bad("Upload an accounts sheet, a leads sheet, or both.");

    const seen = new Set<string>();
    const acctDocs: Array<Record<string, unknown>> = [];
    let invalid = 0, dupes = 0;
    for (const a of accounts) {
      const d = normDomain(a.domain || "");
      if (!d) { invalid += 1; continue; }
      if (seen.has(d)) { dupes += 1; continue; }
      seen.add(d);
      acctDocs.push({ domain: d, name: a.company_name || d, source: "uploaded", input: { ...a, domain: d } });
    }
    const leadSeen = new Set<string>();
    const leadDocs: Array<Record<string, unknown>> = [];
    let leadInvalid = 0, leadDupes = 0;
    for (const l of leads) {
      if (!l.full_name && (l.first_name || l.last_name)) l.full_name = `${l.first_name || ""} ${l.last_name || ""}`.trim();
      const d = normDomain(l.company_domain || l.email || "");
      if (d) l.company_domain = d;
      const key = leadKeyOf(l);
      if (!key || (!l.full_name && !l.email)) { leadInvalid += 1; continue; }
      if (leadSeen.has(key)) { leadDupes += 1; continue; }
      leadSeen.add(key);
      leadDocs.push({ key, accountDomain: d, source: "uploaded", input: l });
    }
    const basics: IcpBasics = {
      name: icp.name, description: icp.description || icp.customerProfile, industries: icp.industries, locations: icp.locations, excludeLocations: icp.excludeLocations,
      sizeMin: icp.sizeMin, sizeMax: icp.sizeMax, revenueMin: icp.revenueMin, revenueMax: icp.revenueMax, technologies: icp.technologies,
      businessModel: businessModels(icp.businessModel).join(","),
    };
    let profileId = usesProfile ? str(body.profileId, 60) : "";
    const profileFields = { ...basics, staffLocations: icp.staffLocations, excludeStaffLocations: icp.excludeStaffLocations, staffMinPct: icp.staffMinPct, titles: icp.titles, customerProfile: icp.customerProfile, fundingStages: icp.fundingStages, mauMin: icp.mauMin, mauMax: icp.mauMax, storesMin: icp.storesMin, storesMax: icp.storesMax, categories: icp.categories, rules: rulesFromBasics(basics) };
    if (profileId) {
      const upd = await IcpProfile.updateOne({ id: profileId, companyId: m.companyId }, { $set: journey === "enrich" ? (icp.titles.length ? { titles: icp.titles } : {}) : profileFields });
      if (upd.matchedCount === 0) profileId = "";
    }
    if (!profileId && usesProfile) {
      const same = await IcpProfile.findOne({ companyId: m.companyId, name: icp.name }).select("id").lean<{ id: string } | null>();
      if (same) { profileId = same.id; await IcpProfile.updateOne({ id: profileId }, { $set: profileFields }); }
    }
    if (!profileId && usesProfile) {
      profileId = `icp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await IcpProfile.create({ ...profileFields, id: profileId, companyId: m.companyId, status: "active", createdBy: m.email, createdByName: m.name });
    }

    const id = `bld_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const leadMode = journey === "enrich" ? (body.leadMode === "selected" && scoringOn ? "selected" : body.leadMode === "none" ? "none" : "all") : body.leadMode === "selected" ? "selected" : "";
    const scoring = scoringOn && !!context.overview;
    if (icp.mauMin != null && icp.mauMax != null && icp.mauMin > icp.mauMax) return bad("Website traffic minimum is larger than the maximum.");
    const linkedinGaps = leadDocs.filter((l) => !(l.input as Record<string, string>).linkedin_url).length;
    const accountsTotal = new Set([...acctDocs.map((a) => a.domain as string), ...leadDocs.map((l) => l.accountDomain as string).filter(Boolean)]).size;
    const estimate = estimateMinutes({ journey, accounts: accountsTotal, leadSearchAccounts: Math.min(400, journey === "generate" ? 400 : Math.round(accountsTotal * (scoring ? 0.4 : 1))), linkedinGaps, scoring });
    const planCredits = 0;
    const lookalikeAll = journey === "generate" && !!icp.lookalike?.domain && (await hasUnlimitedLookalikes(m.companyId));
    await BuildRun.create({
      id, companyId: m.companyId, planCredits, projectId, actor: m.email, actorName: m.name, journey, name: icp.name, saved: journey !== "generate", profileId, icp, context: lookalikeAll ? { ...context, sellsTo: "" } : context, lookalikeAll, revenuePaid: fields.accounts.includes("annual_revenue"), scoring, leadMode, fields, customFields, leadCustomFields, profileFields: collect,
      uploads: {
        accounts: accounts.length ? { fileName: str((body.uploads as Record<string, Record<string, unknown>> | undefined)?.accounts?.fileName, 200), rows: accounts.length, kept: acctDocs.length, invalid, duplicates: dupes, mapping: (body.uploads as Record<string, Record<string, unknown>> | undefined)?.accounts?.mapping || {}, missing: list((body.uploads as Record<string, Record<string, unknown>> | undefined)?.accounts?.missing) } : null,
        leads: leads.length ? { fileName: str((body.uploads as Record<string, Record<string, unknown>> | undefined)?.leads?.fileName, 200), rows: leads.length, kept: leadDocs.length, invalid: leadInvalid, duplicates: leadDupes, mapping: (body.uploads as Record<string, Record<string, unknown>> | undefined)?.leads?.mapping || {}, missing: list((body.uploads as Record<string, Record<string, unknown>> | undefined)?.leads?.missing) } : null,
      },
      stages: stagesFor(journey), tasks: [], counts: {}, estimateMinutes: estimate, status: "queued", leaseUntil: new Date(Date.now() + 15 * 60_000),
    });
    if (acctDocs.length) {
      for (let i = 0; i < acctDocs.length; i += 500) {
        await BuildAccount.insertMany(acctDocs.slice(i, i + 500).map((a) => ({ ...a, runId: id, companyId: m.companyId, projectId })), { ordered: false });
      }
    }
    if (leadDocs.length) {
      for (let i = 0; i < leadDocs.length; i += 500) {
        await BuildLead.insertMany(leadDocs.slice(i, i + 500).map((l) => ({ ...l, runId: id, companyId: m.companyId, projectId })), { ordered: false });
      }
    }
    await BuildRun.updateOne({ id }, { $set: { leaseUntil: null } });
    await logActivity(m, journey === "enrich" ? "upload" : "icp", journey === "enrich" ? `Enrichment started: ${icp.name}` : `Generation started: ${icp.name}`,
      journey === "enrich" ? `${acctDocs.length.toLocaleString()} accounts, ${leadDocs.length.toLocaleString()} leads uploaded` : `${icp.industries.join(", ")} · ${icp.titles.join(", ")}`);
    runOnce(`build:${id}`, 1000, () => advance(id));
    return NextResponse.json({ ok: true, id, estimateMinutes: estimate });
  }

  if (action === "findPeople") {
    const lead = (body.lead || {}) as Record<string, unknown>;
    const titles = list(lead.titles, 25);
    if (titles.length === 0) return bad("Add at least one job title, e.g. CEO.");
    const raw = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>).slice(0, 2000) : [];
    const picked = new Map<string, string>();
    for (const it of raw) {
      const domain = normDomain(str(it?.domain, 300));
      if (domain && !picked.has(domain)) picked.set(domain, cleanCompanyName(str(it?.name, 200)) || domain);
    }
    if (picked.size === 0) return bad("Select the accounts to find people at.");
    const projectId = m.head ? await ensurePoolProject(m.companyId) : m.projectIds[0] || await ensureSdrProject({ companyId: m.companyId, email: m.email, name: m.name }).catch(() => "");
    if (!projectId) return bad("Your workspace isn't set up yet.");
    const name = (str(body.name, 100) || "Watchlist").replace(/^People at\s+/i, "");
    const listName = `People at ${name}`.slice(0, 120);
    const runId = `bld_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const collect = LEAD_FIELDS.filter((f) => f.profile).map((f) => f.key);
    await BuildRun.create({
      id: runId, companyId: m.companyId, projectId, actor: m.email, actorName: m.name, journey: "enrich", name: listName, profileId: "",
      icp: { name: listName, titles, leadLocations: list(lead.leadLocations, 30), leadsPerAccount: leadsPerAccount({ leadsPerAccount: num(lead.leadsPerAccount) ?? undefined }, await peopleCapFor(m.companyId)) },
      context: {}, scoring: false, leadMode: "all",
      fields: { accounts: ["company_name", "domain"], leads: [] }, customFields: [], leadCustomFields: [], profileFields: { leads: collect, accounts: [] }, uploads: {},
      stages: stagesFor("enrich").filter((s) => s.key === "find_leads" || s.key === "enrich_leads" || s.key === "prepare"), tasks: [], counts: { all: picked.size }, estimateMinutes: Math.max(2, Math.round(picked.size * 0.2)), status: "draft",
    });
    await rememberPicked(m.companyId, [projectId, ...m.projectIds], Array.from(picked.keys()));
    const docs = Array.from(picked, ([domain, company]) => ({ runId, companyId: m.companyId, projectId, domain, name: company, source: "uploaded", input: { domain, company_name: company } }));
    for (let i = 0; i < docs.length; i += 500) await BuildAccount.insertMany(docs.slice(i, i + 500), { ordered: false });
    const r = await requestLeads(runId, Array.from(picked.keys()));
    if (!r.ok) { await BuildRun.deleteOne({ id: runId }); await BuildAccount.deleteMany({ runId }); return bad(r.error || "Could not start the people search."); }
    runOnce(`build:${runId}`, 1000, () => advance(runId));
    await logActivity(m, "upload", `People search started: ${listName}`, `${picked.size.toLocaleString()} compan${picked.size === 1 ? "y" : "ies"}`);
    return NextResponse.json({ ok: true, id: runId, accounts: picked.size, message: `Finding people at ${picked.size.toLocaleString()} compan${picked.size === 1 ? "y" : "ies"}. They appear in the list "${listName}" as they're found.` });
  }

  if (action === "enrichAccounts") {
    const locked = await requireFeature(m.companyId, "enrichColumn");
    if (locked) return locked;
    const columns = list(body.columns, 20).filter((k) => ENRICH_MENU_KEYS.includes(k));
    if (columns.length === 0) return bad("Pick at least one column to enrich.");
    const raw =Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>).slice(0, ENRICH_COLUMN_MAX_ACCOUNTS) : [];
    const byProject = new Map<string, Map<string, Record<string, string>>>();
    const scope = m.head ? null : await talScope(m);
    const unplaced = raw.some((it) => !str(it?.projectId, 120));
    const home = !unplaced ? "" : m.projectIds[0] || (m.head ? await ensurePoolProject(m.companyId) : await ensureSdrProject({ companyId: m.companyId, email: m.email, name: m.name }).catch(() => ""));
    for (const it of raw) {
      const projectId = str(it?.projectId, 120) || home;
      const domain = normDomain(str(it?.domain, 300));
      if (!domain || !projectId || !(projectId === home || m.projectIds.includes(projectId) || (scope && inScope(scope, projectId, domain)))) continue;
      const input: Record<string, string> = { domain, company_name: cleanCompanyName(str(it.name, 200)) || domain };
      for (const k of ["industry", "country"]) { const v = str(it[k], 200); if (v) input[k] = v; }
      const group = byProject.get(projectId) || new Map<string, Record<string, string>>();
      group.set(domain, input);
      byProject.set(projectId, group);
    }
    const total = Array.from(byProject.values()).reduce((n, g) => n + g.size, 0);
    if (total === 0) return bad("Select the accounts to enrich.");
    const gate = await columnCreditGate(m.companyId, columns, total, m.email);
    if (gate) return gate;
    const labels = columns.map((k) => ENRICH_COLUMNS.find((c) => c.key === k)?.label || k);
    const name = `Enrich ${labels.join(", ")}`.slice(0, 120);
    const ids: string[] = [];
    await rememberPicked(m.companyId, [...m.projectIds, ...byProject.keys()], Array.from(byProject.values()).flatMap((g) => Array.from(g.keys())));
    for (const [projectId, group] of byProject) {
      const runId = `bld_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await BuildRun.create({
        id: runId, companyId: m.companyId, projectId, actor: m.email, actorName: m.name, journey: "enrich", name, profileId: "", icp: { name, titles: [] }, context: {}, scoring: false, leadMode: "none",
        fields: { accounts: ["company_name", "domain"], leads: [] }, customFields: [], leadCustomFields: [], profileFields: { leads: [], accounts: [] }, uploads: {},
        stages: stagesFor("enrich").filter((s) => s.key === "extras" || s.key === "fill" || s.key === "prepare"), tasks: [], counts: {}, estimateMinutes: Math.max(2, Math.round(group.size * 0.1)), status: "draft",
      });
      const docs = Array.from(group.values()).map((input) => ({ runId, companyId: m.companyId, projectId, domain: input.domain, name: input.company_name, source: "uploaded", input }));
      for (let i = 0; i < docs.length; i += 500) await BuildAccount.insertMany(docs.slice(i, i + 500), { ordered: false });
      const r = await requestColumns(runId, columns);
      if (!r.ok) { await BuildRun.deleteOne({ id: runId }); await BuildAccount.deleteMany({ runId }); return bad(r.error || "Could not start the enrichment."); }
      ids.push(runId);
      runOnce(`build:${runId}`, 1000, () => advance(runId));
    }
    await logActivity(m, "upload", `Enrichment started: ${name}`, `${total.toLocaleString()} account${total === 1 ? "" : "s"} from Discover`);
    return NextResponse.json({ ok: true, id: ids[0], ids, accounts: total, columns, message: `Enriching ${total.toLocaleString()} account${total === 1 ? "" : "s"}. Values appear in these columns as they're found; track progress in Lists.` });
  }

  if (action === "saveCompanies") {
    const picked = new Map<string, { name: string; score: number | null }>();
    for (const it of Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>).slice(0, 2000) : []) {
      const domain = normDomain(str(it?.domain, 300));
      const score = num(it?.score);
      if (domain && !picked.has(domain)) picked.set(domain, { name: cleanCompanyName(str(it?.name, 200)) || domain, score: score === null ? null : Math.max(0, Math.min(100, Math.round(score))) });
    }
    if (picked.size === 0) return bad("Select the companies to save.");
    const listId = str(body.id, 60), title = str(body.name, 120).trim();
    if (!listId && !title) return bad("Give the new list a name.");
    const target = listId ? await BuildRun.findOne({ id: listId }).lean<(RunDoc & { actor?: string }) | null>() : null;
    if (listId && (!target || !canSee(m, target))) return bad("That list no longer exists.", 404);
    if (target && !m.head && String(target.actor || "").toLowerCase() !== m.email.toLowerCase()) return bad("Only the person who created this list, or an admin, can add to it.", 403);
    if (target && target.status !== "done" && target.status !== "partial") return bad("This list isn't finished yet. Pick another list or create a new one.");
    const projectId = target?.projectId || (m.head ? await ensurePoolProject(m.companyId) : m.projectIds[0] || await ensureSdrProject({ companyId: m.companyId, email: m.email, name: m.name }).catch(() => ""));
    if (!projectId) return bad("Your workspace isn't set up yet.");
    const domains = Array.from(picked.keys());
    const known = solrConfigured() ? await searchSolr({ ...criteriaFrom({}), onlyDomains: domains }, 0, domains.length).then((o) => new Map(o.hits.map((h) => [h.domain, h]))).catch(() => null) : null;
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    const countryOf = (c: string) => { try { return /^[A-Z]{2}$/.test(c) ? names.of(c) || c : c; } catch { return c; } };
    const rules = await loadExclusions(m.companyId, { rejected: false });
    const keep = domains.filter((d) => {
      const h = known?.get(d);
      return !rules.reasonFor({ domain: d, name: picked.get(d)!.name, industry: h?.industry, country: h?.country ? countryOf(h.country) : "", employees: h?.employees ?? undefined, revenue: h?.revenue });
    });
    const skipped = domains.length - keep.length;
    if (keep.length === 0) return bad(skipped === 1 ? "This company is on your exclusion list, so it wasn't saved." : "These companies are all on your exclusion list, so none were saved.");
    const runId = target?.id || `bld_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date();
    const forId = str(body.companyProfileId, 60) || "own";
    const owner = !target && forId !== "own" ? await ClientCompanyProfile.findOne({ id: forId, companyId: m.companyId }).lean<ProfileRow | null>() : null;
    if (!target) {
      await BuildRun.create({
        id: runId, companyId: m.companyId, projectId, actor: m.email, actorName: m.name, journey: "generate", name: title, saved: true, profileId: "", icp: { name: title, titles: [] }, context: owner ? { companyProfileId: forId, companyName: String(owner.name || ""), domain: String(owner.domain || "") } : {}, scoring: false, leadMode: "none",
        fields: { accounts: defaultAccountKeys({ revenuePaid: false }), leads: [] }, customFields: [], leadCustomFields: [], profileFields: { leads: [], accounts: [] }, uploads: {}, stages: [], tasks: [], counts: {}, status: "done", startedAt: now, finishedAt: now,
        discoverExhausted: true,
      });
    }
    const before = target ? await BuildAccount.countDocuments({ runId, excluded: "" }) : 0;
    try {
      for (let i = 0; i < keep.length; i += 500) {
        await BuildAccount.bulkWrite(keep.slice(i, i + 500).map((domain) => {
          const p = picked.get(domain)!, h = known?.get(domain);
          const country = h?.country ? countryOf(h.country) : "";
          const enriched = Object.fromEntries(Object.entries({
            industry: h?.industry, employee_count: h?.employees != null ? String(h.employees) : h?.size, country, location: [h?.city, country].filter(Boolean).join(", "), company_linkedin_url: h?.linkedinUrl,
            company_type: h?.type, founded_year: h?.foundedYear ? String(h.foundedYear) : "",
          }).filter(([, v]) => v));
          return { updateOne: { filter: { runId, domain }, upsert: true, update: {
            $set: { excluded: "", late: false },
            $setOnInsert: { companyId: m.companyId, projectId, name: p.name, source: "discovered", input: { domain, company_name: p.name }, enriched, estimated: {}, ...(p.score === null ? {} : { score: p.score, passed: p.score >= 60 }) },
          } } };
        }) as Parameters<typeof BuildAccount.bulkWrite>[0], { ordered: false });
      }
    } catch (e) {
      if (!target) { await BuildAccount.deleteMany({ runId }); await BuildRun.deleteOne({ id: runId }); }
      console.error("[save companies]", e instanceof Error ? e.message : e);
      return bad("Couldn't save these companies. Try again.", 500);
    }
    const inList = await BuildAccount.countDocuments({ runId, excluded: "" });
    const added = Math.min(keep.length, Math.max(0, inList - before));
    await BuildRun.updateOne({ id: runId }, { $set: { companiesAt: new Date(), "counts.accounts": inList, "counts.resultAccounts": inList } });
    await bumpResponses(m.companyId);
    const listName = target?.name || title;
    const count = (n: number) => `${n.toLocaleString("en-US")} compan${n === 1 ? "y" : "ies"}`;
    await logActivity(m, "upload", target ? `Companies added to a list: ${listName}` : `List created: ${listName}`, count(added));
    const already = keep.length - added;
    return NextResponse.json({ ok: true, id: runId, name: listName, added, already, skipped, message: [
      added ? `Saved ${count(added)} to “${listName}”.` : `Already in “${listName}”.`,
      added && already ? `${count(already)} already there.` : "", skipped ? `${count(skipped)} skipped because of your exclusion list.` : "",
    ].filter(Boolean).join(" ") });
  }

  const id = str(body.id, 60);
  const run = await BuildRun.findOne({ id }).lean<RunDoc | null>();
  if (!run || !canSee(m, run)) return bad("Build not found", 404);

  if (action === "delete") {
    if (run.status === "queued" || run.status === "running") return bad("Stop this list before deleting it.");
    if (!m.head && String((run as { actor?: string }).actor || "").toLowerCase() !== m.email.toLowerCase()) return bad("Only the person who created this list, or an admin, can delete it.", 403);
    await keepFoundByHarvin(m.companyId, id);
    await Promise.all([BuildAccount.deleteMany({ runId: id }), BuildLead.deleteMany({ runId: id })]);
    await BuildRun.deleteOne({ id });
    await bumpResponses(m.companyId);
    await logActivity(m, "upload", `List deleted: ${run.name}`, "");
    return NextResponse.json({ ok: true, message: "List deleted." });
  }

  if (action === "removeCompanies") {
    if (!m.head && String((run as { actor?: string }).actor || "").toLowerCase() !== m.email.toLowerCase()) return bad("Only the person who created this list, or an admin, can remove companies from it.", 403);
    const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normDomain(String(d || ""))).filter(Boolean))).slice(0, 5000);
    if (domains.length === 0) return bad("Select the companies to remove.");
    const r = await BuildAccount.updateMany({ runId: id, domain: { $in: domains }, excluded: "" }, { $set: { excluded: "Removed from list" } });
    const inList = await BuildAccount.countDocuments({ runId: id, excluded: "" });
    await BuildRun.updateOne({ id }, { $set: { companiesAt: new Date(), "counts.accounts": inList, "counts.resultAccounts": inList } });
    await bumpResponses(m.companyId);
    const n = r.modifiedCount || 0;
    return NextResponse.json({ ok: true, removed: n, message: `Removed ${n.toLocaleString("en-US")} compan${n === 1 ? "y" : "ies"} from “${run.name}”.` });
  }

  if (action === "rename") {
    const name = str(body.name, 120).trim();
    if (!name) return bad("Give the list a name.");
    if (!m.head && String((run as { actor?: string }).actor || "").toLowerCase() !== m.email.toLowerCase()) return bad("Only the person who created this list, or an admin, can rename it.", 403);
    await BuildRun.updateOne({ id }, { $set: { name } });
    await bumpResponses(m.companyId);
    return NextResponse.json({ ok: true, name, message: "List renamed." });
  }

  if (action === "save") {
    const name = str(body.name, 120).trim();
    if (!name) return bad("Give the list a name to save it.");
    if (!m.head && String((run as { actor?: string }).actor || "").toLowerCase() !== m.email.toLowerCase()) return bad("Only the person who created this list, or an admin, can save it.", 403);
    await BuildRun.updateOne({ id }, { $set: { name, saved: true } });
    await bumpResponses(m.companyId);
    return NextResponse.json({ ok: true, name, message: `Saved “${name}” to your lists.` });
  }

  if (action === "favorite") {
    const on = body.on !== false;
    await BuildRun.updateOne({ id }, { $set: { favorite: on } });
    await bumpResponses(m.companyId);
    return NextResponse.json({ ok: true, favorite: on, message: on ? "Added to favourites." : "Removed from favourites." });
  }

  if (action === "cancel") {
    if (run.status !== "queued" && run.status !== "running") return bad("This build has already finished.");
    await BuildRun.updateOne({ id }, { $set: { status: "draft", stoppedByUser: true, finishedAt: new Date(), message: "Stopped by you. Everything found so far is saved as a draft; click Resume to carry on." } });
    return NextResponse.json({ ok: true });
  }

  if (action === "score") {
    const r = await scoreRun(id, Array.isArray(body.domains) ? (body.domains as unknown[]).map(String).slice(0, 20000) : null);
    if (!r.ok) return bad(r.error || "Could not score this list.");
    runOnce(`build:${id}`, 1000, () => advance(id));
    return NextResponse.json({ ok: true, message: `Scoring ${(r.accounts || 0).toLocaleString()} accounts.` });
  }

  if (action === "resume") {
    const r = await resumeRun(id);
    if (!r.ok) return bad(r.error || "Could not resume.");
    runOnce(`build:${id}`, 1000, () => advance(id));
    return NextResponse.json({ ok: true, message: "Resuming where it stopped." });
  }

  if (action === "collectProfiles") {
    const r = await requestProfiles(id);
    if (!r.ok) return bad(r.error || "Could not start.");
    runOnce(`build:${id}`, 3000, () => advance(id));
    return NextResponse.json({ ok: true, message: "Reading LinkedIn profiles for every lead and company in this build. Details appear here as they come in." });
  }

  if (action === "findMore") {
    if (await isFreePlan(m.companyId)) return upgradeRequired(`The free plan previews ${PREVIEW_COMPANIES} companies per search. Upgrade your plan to find more accounts.`);
    const r = await requestMoreAccounts(id, num(body.maxCompanies));
    if (!r.ok) return bad(r.error || "Could not start the search.");
    runOnce(`build:${id}`, 3000, () => advance(id));
    return NextResponse.json({ ok: true, batch: r.batch, message: `Finding up to ${DISCOVER_BATCH.toLocaleString()} more accounts (batch ${r.batch}). They appear here as they're scored.` });
  }

  if (action === "retryFailed") {
    const r = await retryFailed(id);
    if (!r.ok) return bad(r.error || "Could not retry.");
    runOnce(`build:${id}`, 1000, () => advance(id));
    return NextResponse.json({ ok: true, message: `Retrying ${r.steps.toLocaleString()} step${r.steps === 1 ? "" : "s"}. New values appear here as they're found.` });
  }

  if (action === "addColumns") {
    const locked = await requireFeature(m.companyId, "enrichColumn");
    if (locked) return locked;
    const retrying = Array.isArray(body.domains) && ((run.fields as { accounts?: string[] } | undefined)?.accounts || []);
    const columns = list(body.columns, 20).filter((k) => ENRICH_MENU_KEYS.includes(k) || (retrying && retrying.includes(k) && ENRICH_COLUMN_KEYS.includes(k)));
    if (columns.length === 0) return bad("Pick at least one column to enrich.");
    const only = Array.isArray(body.domains) ? Array.from(new Set((body.domains as unknown[]).map((d) => normDomain(String(d || ""))).filter(Boolean))).slice(0, ENRICH_COLUMN_MAX_ACCOUNTS) : null;
    const gate = await columnCreditGate(m.companyId, columns, only ? only.length : await BuildAccount.countDocuments({ runId: id, excluded: "" }), m.email);
    if (gate) return gate;
    const r = await requestColumns(id, columns, only);
    if (!r.ok) return bad(r.error || "Could not add those columns.");
    runOnce(`build:${id}`, 1000, () => advance(id));
    return NextResponse.json({ ok: true, accounts: r.accounts, columns: r.columns, message: `Enriching ${r.accounts.toLocaleString()} account${r.accounts === 1 ? "" : "s"}. The new columns fill in as values are found.` });
  }

  if (action === "findLeads") {
    const domains = Array.isArray(body.domains) ? (body.domains as unknown[]).map((d) => normDomain(String(d))).filter(Boolean).slice(0, 2000) : [];
    if (domains.length === 0) return bad("Select the accounts to find leads for.");
    const lead = body.lead && typeof body.lead === "object" ? body.lead as Record<string, unknown> : null;
    if (lead) {
      const titles = list(lead.titles, 25);
      if (titles.length === 0) return bad("Add at least one job title, e.g. CEO.");
      const pf = (lead.profileFields || {}) as Record<string, unknown>;
      await BuildRun.updateOne({ id }, {
        $set: {
          "icp.titles": titles, "icp.leadLocations": list(lead.leadLocations, 30), "icp.leadsPerAccount": leadsPerAccount({ leadsPerAccount: num(lead.leadsPerAccount) ?? undefined }, await peopleCapFor(m.companyId)),
          "profileFields.leads": list(pf.leads, 20).filter((k) => LEAD_FIELDS.some((f) => f.key === k && f.profile)),
          "profileFields.accounts": list(pf.accounts, 20).filter((k) => ACCOUNT_FIELDS.some((f) => f.key === k && f.profile)),
        },
        $unset: { "icp.fallbacks": "" },
      });
    }
    const r = await requestLeads(id, domains);
    if (!r.ok) return bad(r.error || "Could not start the lead search.");
    runOnce(`build:${id}`, 3000, () => advance(id));
    return NextResponse.json({ ok: true, queued: r.queued, message: `Finding leads for ${r.queued.toLocaleString()} account${r.queued === 1 ? "" : "s"}. They appear here as they're found.` });
  }

  if (action === "exclude") {
    const id = str(body.id, 80);
    const run = await BuildRun.findOne({ id }).lean<RunDoc | null>();
    if (!run || !canSee(m, run)) return bad("Build not found", 404);
    const kind = str(body.kind, 20) as ExclusionKind;
    if (!EXCLUSION_KINDS.includes(kind)) return bad("Choose where to add these companies.");
    const domains = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d || ""))).filter(Boolean))).slice(0, 5000);
    if (domains.length === 0) return bad("Select companies to exclude.");
    const rows = await BuildAccount.find({ runId: id, domain: { $in: domains } }).select("domain name input.company_name").lean<Array<{ domain: string; name?: string; input?: { company_name?: string } }>>();
    const nameOf = new Map(rows.map((r) => [r.domain, r.name || r.input?.company_name || ""]));
    const ops = domains.map((domain) => {
      const key = entryKey(domain)?.key || domain;
      return { updateOne: { filter: { companyId: m.companyId, kind, key }, update: { $set: { domain, name: nameOf.get(domain) || "" }, $setOnInsert: { companyId: m.companyId, kind, key, addedBy: m.name || m.email } }, upsert: true } };
    });
    await Exclusion.bulkWrite(ops as Parameters<typeof Exclusion.bulkWrite>[0], { ordered: false });
    const label = KIND_LABEL[kind];
    const moved = await BuildAccount.updateMany({ runId: id, domain: { $in: domains }, addedToTal: { $ne: true } }, { $set: { excluded: label } });
    const counted = await BuildAccount.countDocuments(excludedFilter(id));
    await BuildRun.updateOne({ id }, { $set: { "counts.excluded": counted } });
    const where = { customer: "Active customers", existing: "Existing domains", opportunity: "Active opportunities", dnc: "DNC", competitor: "Competitors", rejected: "Rejected companies" }[kind];
    const n = domains.length;
    return NextResponse.json({ ok: true, moved: moved.modifiedCount || 0, message: `${n.toLocaleString()} compan${n === 1 ? "y" : "ies"} added to ${where} and moved to Excluded.` });
  }

  if (action === "addToTal") {
    const all = body.all === true;
    const domains = Array.isArray(body.domains) ? (body.domains as unknown[]).map((d) => normDomain(String(d))).filter(Boolean) : [];
    const q: Record<string, unknown> = { runId: id, excluded: "" };
    if (!all) q.domain = { $in: domains };
    else q.passed = true;
    const picks = await BuildAccount.find(q).select("domain name").lean<Array<{ domain: string; name: string }>>();
    if (picks.length === 0) return bad("Select at least one account.");
    const exists = await TalAccount.find({ companyId: m.companyId, projectId: run.projectId, domain: { $in: picks.map((p) => p.domain) } }).select("domain state").lean<Array<{ domain: string; state?: string }>>();
    const already = new Set(exists.filter((e) => e.state === "active").map((e) => e.domain));
    const fresh = picks.filter((p) => !already.has(p.domain));
    const now = new Date();
    if (fresh.length) {
      await TalAccount.bulkWrite(fresh.map((p) => ({
        updateOne: {
          filter: { companyId: m.companyId, projectId: run.projectId, domain: p.domain },
          update: { $set: { state: "active", addedToTalAt: now, addedToTalBy: m.email, stateNote: "" }, $setOnInsert: { name: p.name, profileId: run.profileId, source: "icp", status: "review", score: 0 } },
          upsert: true,
        },
      })) as Parameters<typeof TalAccount.bulkWrite>[0], { ordered: false });
    }
    await BuildAccount.updateMany({ runId: id, domain: { $in: picks.map((p) => p.domain) } }, { $set: { addedToTal: true } });
    const leadCount = await BuildLead.countDocuments({ runId: id, accountDomain: { $in: picks.map((p) => p.domain) } });
    await BuildRun.updateOne({ id }, { $inc: { addedToTal: fresh.length } });
    await logActivity(m, "tal_add", `${fresh.length.toLocaleString()} account${fresh.length === 1 ? "" : "s"} added to Target List`, `From ${run.name} · ${leadCount.toLocaleString()} leads moved with them`, fresh.length);
    invalidateSdrBook(m);
    return NextResponse.json({ ok: true, added: fresh.length, alreadyIn: picks.length - fresh.length, leads: leadCount, message: `${fresh.length.toLocaleString()} account${fresh.length === 1 ? "" : "s"} added to your Target List with ${leadCount.toLocaleString()} lead${leadCount === 1 ? "" : "s"}.${picks.length - fresh.length ? ` ${picks.length - fresh.length} ${picks.length - fresh.length === 1 ? "was" : "were"} already in it.` : ""}` });
  }

  return bad("Unknown action");
}
