import { NextRequest, NextResponse } from "next/server";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { listDomains } from "@/lib/enterprise/list-scope";
import { connectDB } from "@/lib/mongodb";
import { chargeExport, chargeLeadExport } from "@/lib/enterprise/export-credits";
import { nameParts } from "@/lib/enterprise/person-name";
import { moreMatcher, moreOptions } from "@/lib/enterprise/lead-more-filters";
import { splitTitles, titleMatcher, titleSuggestions } from "@/lib/enterprise/title-suggest";
import { activeActors, markStale, noteActive, trackStale } from "@/lib/enterprise/db-warm";
import { capMap, guardMap, relieve } from "@/lib/mem-guard";
import { bumpResponses, cacheable, refreshResponse, sharedResponse } from "@/lib/enterprise/db-response-cache";
import { cleanCompanyName } from "@/lib/enterprise/normalize";
import { ACCOUNT_FIELDS, LEAD_FIELDS } from "@/lib/enterprise/build-fields";
import { FACET_FILTER_KEYS, countActive, placeOf, facetsExcludingSelf, matchesFilters, numericOf, onlyKeys, parseFilters, withoutKeys, type FilterRow, type NumKind } from "@/lib/enterprise/account-filters";
import { photoOf, photosFor } from "@/lib/enterprise/photos";
import IcpProfile from "@/lib/models/icp-profile";
import TalAccount from "@/lib/models/tal-account";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import ProjectAccount from "@/lib/models/project-account";
import { sdrIdentity, narrowToWorkspace, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { cachedBook, csvOf, countBy, invalidateSdrBook, leadSheetExtras, loadLeadBook, type SdrLeadRow } from "@/lib/enterprise/sdr-book";
import { ACCOUNT_CORE, ACCOUNT_ENRICH, PERSON_CONTACT, PERSON_CORE, PERSON_PROFILE, cellOf, cellsOf, companyLabels, exportFile, extraColsOf, extraValues, headOf, prefixLabels, takenSlugs, type Cell, type Col, type Rec } from "@/lib/enterprise/export-columns";
import { normalizeDomain } from "@/lib/accounts-domain";
import { canUse, freeGate, upgradeRequired } from "@/lib/enterprise/free-plan";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { requiredFormatColumns } from "@/lib/lead-format-columns";
import {
  TAL_CHANGE_LIMIT, generateForProfile, inScope, keyOf, loadUniverse, logActivity, monthlyChanges, outreachOf, rescoreActiveProfiles, talScope, toProfileDto,
  type ProfileDoc, type TalDoc, type UniverseEntry,
} from "@/lib/enterprise/data-building";
import { buildTal, companyOwners, filterTal, fitReasonOf, sortTal, talKpis, talOptions, talRowOf, type TalFilters } from "@/lib/enterprise/data-building-tal";
import Notification from "@/lib/models/notification";
import { BuildAccount, BuildContext, BuildLead, BuildRun, ClientCompanyProfile } from "@/lib/models/build-run";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { EXCLUSION_KINDS, Exclusion, ExclusionRule, RULE_FIELDS, RULE_OPS, type ExclusionKind } from "@/lib/models/exclusion";
import Opportunity from "@/lib/models/opportunity";
import { describeRule, entryKey, loadExclusions, nameKey } from "@/lib/enterprise/exclusions";
import { domainsForNames } from "@/lib/enterprise/name-domain";
import { seniorityOf } from "@/lib/enterprise/inbound/fields";
import {
  ATTRIBUTE_ORDER, businessModels, CONDITIONS_FOR, TAL_LIMIT, priorityFor, rulesFromBasics, scoreAccount, splitLocations, staffMinPct,
  type IcpBasics, type IcpRule, type TalPriority, type TalState,
} from "@/lib/enterprise/data-building-rules";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Item = { projectId: string; domain: string; name?: string };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

const IDENTITY = new Map<string, { at: number; value: Promise<SdrIdentity | null> }>();
const IDENTITY_MS = 3000;

function identity(actor: string, workspace = ""): Promise<SdrIdentity | null> {
  const key = `${String(actor || "").trim().toLowerCase()}|${workspace}`;
  const hit = IDENTITY.get(key);
  if (hit && Date.now() - hit.at < IDENTITY_MS) return hit.value;
  const value = sdrIdentity(actor, { allowHead: true }).then((me) => (!me || !me.companyId ? null : workspace ? narrowToWorkspace(me, workspace) : me));
  IDENTITY.set(key, { at: Date.now(), value });
  value.catch(() => { if (IDENTITY.get(key)?.value === value) IDENTITY.delete(key); });
  if (IDENTITY.size > 500) { const first = IDENTITY.keys().next().value; if (first) IDENTITY.delete(first); }
  return value;
}

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? t.toISOString() : null;
}

function clampPage(total: number, page: number, per: number) {
  const pages = Math.max(1, Math.ceil(total / per));
  const p = Math.min(Math.max(1, page), pages);
  return { pages, page: p, from: (p - 1) * per };
}

function cleanItems(raw: unknown, me: SdrIdentity): Item[] {
  if (!Array.isArray(raw)) return [];
  const out: Item[] = [];
  const seen = new Set<string>();
  for (const it of raw as Array<Record<string, unknown>>) {
    const projectId = String(it?.projectId || "");
    const domain = normalizeDomain(String(it?.domain || ""));
    if (!projectId || !domain || !me.projectIds.includes(projectId)) continue;
    const k = keyOf(projectId, domain);
    if (seen.has(k)) continue;
    seen.add(k);
    const name = String(it?.name || "").trim().slice(0, 200);
    out.push(name ? { projectId, domain, name } : { projectId, domain });
  }
  return out;
}

function sanitizeRules(raw: unknown): IcpRule[] {
  if (!Array.isArray(raw)) return [];
  const out: IcpRule[] = [];
  for (const r of raw as Array<Record<string, unknown>>) {
    const attribute = String(r?.attribute || "") as IcpRule["attribute"];
    if (!ATTRIBUTE_ORDER.includes(attribute)) continue;
    const condition = String(r?.condition || "") as IcpRule["condition"];
    const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
    out.push({
      id: String(r?.id || Math.random().toString(36).slice(2, 10)).slice(0, 24),
      attribute,
      condition: CONDITIONS_FOR[attribute].includes(condition) ? condition : CONDITIONS_FOR[attribute][0],
      values: Array.isArray(r?.values) ? (r.values as unknown[]).map((v) => String(v || "").trim()).filter(Boolean).slice(0, 50) : [],
      min: num(r?.min),
      max: num(r?.max),
      priority: r?.priority === "preferred" ? "preferred" : "required",
      missing: (["research", "exclude", "review", "ignore"] as const).includes(r?.missing as "research") ? (r.missing as IcpRule["missing"]) : "research",
    });
  }
  return out.slice(0, 30);
}

const strList = (v: unknown, max = 50) => (Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean).slice(0, max) : []);
const numOrNull = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

async function listScope(me: SdrIdentity, buildId: string, profileId = "") {
  const runs = await BuildRun.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, status: { $in: ["done", "partial", "running"] } })
    .sort({ createdAt: -1 }).limit(40).select("id name projectId journey createdAt startedAt uploads counts").lean<Array<{ id: string; name?: string; projectId: string; journey?: string; createdAt?: Date; startedAt?: Date | null; uploads?: { accounts?: { fileName?: string } | null; leads?: { fileName?: string } | null }; counts?: Record<string, number> }>>();
  const latestRun = runs[0];
  const since = latestRun ? new Date(latestRun.startedAt || latestRun.createdAt || Date.now()) : null;
  let keys: Set<string> | null = null;
  if (buildId) {
    const run = runs.find((r) => r.id === buildId);
    keys = new Set();
    if (run) for (const d of await BuildAccount.distinct("domain", { runId: run.id })) keys.add(keyOf(run.projectId, String(d)));
  }
  if (profileId) {
    const own = profileId === "own";
    const forProfile = await BuildRun.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, ...(own ? { $or: [{ "context.companyProfileId": "own" }, { "context.companyProfileId": { $exists: false } }, { "context.companyProfileId": "" }] } : { "context.companyProfileId": profileId }) })
      .select("id projectId").lean<Array<{ id: string; projectId: string }>>();
    const pk = new Set<string>();
    const projectOf = new Map(forProfile.map((r) => [r.id, r.projectId]));
    if (forProfile.length) {
      const rows = await BuildAccount.find({ runId: { $in: forProfile.map((r) => r.id) } }).select("runId domain").lean<Array<{ runId: string; domain: string }>>();
      for (const r of rows) pk.add(keyOf(projectOf.get(r.runId) || "", String(r.domain)));
    }
    keys = keys ? new Set(Array.from(keys).filter((k) => pk.has(k))) : pk;
  }
  const label = (r: (typeof runs)[number]) => r.uploads?.accounts?.fileName || r.uploads?.leads?.fileName || r.name || "Build";
  return {
    since, keys,
    latest: latestRun ? { id: latestRun.id, name: label(latestRun), at: iso(since) } : null,
    builds: runs.map((r) => ({ value: r.id, label: `${label(r)} · ${new Date(r.createdAt || Date.now()).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`, count: r.counts?.resultAccounts || r.counts?.accounts || 0 })),
  };
}

async function activeCount(me: SdrIdentity): Promise<number> {
  return TalAccount.countDocuments({ companyId: me.companyId, state: "active" });
}

async function summary(me: SdrIdentity, universe: Map<string, UniverseEntry>) {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [profiles, recs, companyActive] = await Promise.all([
    IcpProfile.find({ companyId: me.companyId }).select("id status").lean<Array<{ id: string; status?: string }>>(),
    talRecs(me),
    activeCount(me),
  ]);
  let discovered = 0, relevant = 0, scored = 0, active = 0;
  for (const r of recs) {
    if (!universe.has(keyOf(r.projectId, r.domain))) continue;
    scored += 1;
    if (r.state === "active") active += 1;
    if (r.status === "relevant") relevant += 1;
    if (r.createdAt && new Date(r.createdAt) >= since) discovered += 1;
  }
  return {
    profiles: profiles.length,
    activeProfiles: profiles.filter((p) => (p.status || "active") === "active").length,
    accounts: universe.size,
    discovered30: discovered,
    scored,
    relevant,
    fitRate: scored ? Math.round((relevant / scored) * 100) : 0,
    tal: active,
    talCompany: companyActive,
    limit: TAL_LIMIT,
  };
}

function rowOut(u: UniverseEntry, r: TalDoc | undefined, profileName: Map<string, string>) {
  return {
    projectId: u.row.projectId,
    domain: u.row.domain,
    name: u.row.name,
    owner: u.row.clientName,
    assignedTo: r?.ownerName || "",
    industry: u.row.industry,
    location: u.row.location,
    country: u.row.country,
    employees: u.row.employees,
    revenue: u.row.revenue,
    tech: u.row.tech,
    leads: u.row.leads,
    stage: u.row.stage,
    score: r ? r.score ?? 0 : null,
    confidence: r?.confidence || null,
    reason: fitReasonOf(u, r),
    status: r?.status || null,
    missing: r?.missing || [],
    state: r?.state || null,
    priority: r?.priority || null,
    profileId: r?.profileId || "",
    profileName: r?.profileId ? profileName.get(r.profileId) || "Deleted profile" : "",
    updatedAt: iso(r?.updatedAt) || u.row.addedAt,
    addedToTalAt: iso(r?.addedToTalAt),
  };
}

type FormatCol = { key: string; label: string };

const slug = (v: string) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const SHOWN_ELSEWHERE = new Set(["company_name", "company", "domain", "website", "account_name"]);

const FORMAT_COLS = new Map<string, { at: number; value: Promise<FormatCol[]> }>();
const FORMAT_COLS_MS = 60_000;

function formatColumnsFor(me: SdrIdentity): Promise<FormatCol[]> {
  const key = me.projects.map((p) => `${p.id}:${p.clientName}`).join(",");
  const hit = FORMAT_COLS.get(key);
  if (hit && Date.now() - hit.at < FORMAT_COLS_MS) return hit.value;
  const value = loadFormatColumns(me);
  FORMAT_COLS.set(key, { at: Date.now(), value });
  value.catch(() => { if (FORMAT_COLS.get(key)?.value === value) FORMAT_COLS.delete(key); });
  if (FORMAT_COLS.size > 100) { const first = FORMAT_COLS.keys().next().value; if (first) FORMAT_COLS.delete(first); }
  return value;
}

async function loadFormatColumns(me: SdrIdentity): Promise<FormatCol[]> {
  const out: FormatCol[] = [];
  const seen = new Set<string>();
  const all = await Promise.all(me.projects.map((p) => requiredFormatColumns(p.id, p.clientName, "accounts").catch(() => [])));
  for (const cols of all) {
    for (const c of cols) {
      const k = slug(c.label) || c.key;
      if (SHOWN_ELSEWHERE.has(k) || SHOWN_ELSEWHERE.has(c.key) || seen.has(k)) continue;
      seen.add(k);
      out.push({ key: c.key, label: c.label });
    }
  }
  return out;
}

function fieldsOf(raw: Record<string, unknown>, cols: FormatCol[]): Record<string, string> {
  const bySlug = new Map<string, string>();
  for (const [k, v] of Object.entries(raw || {})) {
    const s = String(v ?? "").trim();
    if (s) bySlug.set(slug(k), s);
  }
  const out: Record<string, string> = {};
  for (const c of cols) out[c.key] = bySlug.get(slug(c.key)) || bySlug.get(slug(c.label)) || "";
  return out;
}

type ExtraCol = { key: string; label: string };
const ACCT_EXTRA = ACCOUNT_FIELDS.filter((f) => !["company_name", "domain", "company_linkedin_url"].includes(f.key));
const LEAD_EXTRA = LEAD_FIELDS.filter((f) => !["full_name", "first_name", "last_name", "company_name", "company_domain", "linkedin_url", "email", "phone", "job_title"].includes(f.key));
const docValues = (d: { input?: Record<string, unknown>; enriched?: Record<string, unknown>; estimated?: Record<string, unknown> }) => {
  const out: Record<string, string> = {};
  for (const src of [d.estimated, d.enriched, d.input]) for (const [k, v] of Object.entries(src || {})) { const t = String(v ?? "").trim(); if (t) out[k] = t; }
  return out;
};

function accountExtraCols(formatCols: FormatCol[]): ExtraCol[] {
  const taken = new Set<string>();
  for (const f of ACCT_EXTRA) { taken.add(slug(f.key)); taken.add(slug(f.label)); for (const a of f.aliases) taken.add(slug(a)); }
  return [...ACCT_EXTRA.map((f) => ({ key: f.key, label: f.label })), ...formatCols.filter((c) => !taken.has(slug(c.label)) && !taken.has(slug(c.key)))];
}

async function companyRunIds(companyId: string) {
  return (await BuildRun.find({ companyId }).select("id").lean<Array<{ id: string }>>()).map((r) => r.id);
}

async function accountExtras(companyId: string, items: UniverseEntry[], cols: ExtraCol[]): Promise<Map<string, Record<string, string>>> {
  const runIds = await companyRunIds(companyId);
  const domains = Array.from(new Set(items.map((u) => u.row.domain)));
  const built = new Map<string, Record<string, string>>();
  if (runIds.length && domains.length) {
    const docs = await BuildAccount.find({ runId: { $in: runIds }, domain: { $in: domains } }).sort({ updatedAt: 1 }).select("domain input enriched estimated")
      .lean<Array<{ domain: string; input?: Record<string, unknown>; enriched?: Record<string, unknown>; estimated?: Record<string, unknown> }>>();
    for (const d of docs) built.set(d.domain, { ...(built.get(d.domain) || {}), ...docValues(d) });
  }
  const fieldBy = new Map(ACCOUNT_FIELDS.map((f) => [f.key, f]));
  const out = new Map<string, Record<string, string>>();
  for (const u of items) {
    const bySlug = new Map<string, string>();
    for (const [k, v] of Object.entries(u.raw || {})) { const t = String(v ?? "").trim(); if (t) bySlug.set(slug(k), t); }
    const b = built.get(u.row.domain) || {};
    const vals: Record<string, string> = {};
    for (const c of cols) {
      const f = fieldBy.get(c.key);
      const names = [c.key, c.label, ...(f?.aliases || [])].map(slug);
      vals[c.key] = b[c.key] || names.map((n) => bySlug.get(n)).find(Boolean) || "";
    }
    out.set(keyOf(u.row.projectId, u.row.domain), vals);
  }
  return out;
}

const DISCOVER_KEYS = ["business_type", "mau", "store_count", "funding_stage", "category"];

function discoverBuilt(companyId: string, fresh: boolean): Promise<Map<string, Record<string, string>>> {
  return cachedBook(`dv:${companyId}`, fresh, async () => {
    const runIds = await companyRunIds(companyId);
    const built = new Map<string, Record<string, string>>();
    if (!runIds.length) return built;
    const sel: Record<string, 1> = { domain: 1 };
    for (const k of DISCOVER_KEYS) for (const src of ["input", "enriched", "estimated"]) sel[`${src}.${k}`] = 1;
    const docs = await BuildAccount.find({ runId: { $in: runIds } }).sort({ updatedAt: 1 }).select(sel)
      .lean<Array<{ domain: string; input?: Record<string, unknown>; enriched?: Record<string, unknown>; estimated?: Record<string, unknown> }>>();
    for (const d of docs) {
      const v = Object.fromEntries(Object.entries(docValues(d)).filter(([k, x]) => DISCOVER_KEYS.includes(k) && x));
      if (Object.keys(v).length) built.set(d.domain, { ...(built.get(d.domain) || {}), ...v });
    }
    return built;
  }, true);
}

async function discoverValues(companyId: string, items: UniverseEntry[], fresh = false): Promise<Map<string, Record<string, string>>> {
  const built = await discoverBuilt(companyId, fresh);
  const fieldBy = new Map(ACCOUNT_FIELDS.map((f) => [f.key, f]));
  const out = new Map<string, Record<string, string>>();
  for (const u of items) {
    const bySlug = new Map<string, string>();
    for (const [k, v] of Object.entries(u.raw || {})) { const t = String(v ?? "").trim(); if (t) bySlug.set(slug(k), t); }
    const b = built.get(u.row.domain) || {};
    const vals: Record<string, string> = {};
    for (const k of DISCOVER_KEYS) {
      const f = fieldBy.get(k);
      const names = [k, f?.label || "", ...(f?.aliases || [])].filter(Boolean).map(slug);
      vals[k] = b[k] || names.map((n) => bySlug.get(n)).find(Boolean) || "";
    }
    out.set(keyOf(u.row.projectId, u.row.domain), vals);
  }
  return out;
}

type ExtraIndex = { byLi: Map<string, Record<string, string>>; byName: Map<string, Record<string, string>> };
const EXTRA_INDEX_MS = 5 * 60_000;
const EXTRA_KEYS = ["linkedin_url", "full_name", "first_name", "last_name", ...LEAD_EXTRA.map((f) => f.key)];
const liKey = (s: string) => String(s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
const personKey = (s: string) => String(s || "").toLowerCase().replace(/[^a-z]+/g, "");
const NO_EXTRA: Record<string, string> = {};

async function loadExtraIndex(companyId: string): Promise<ExtraIndex> {
  const runIds = await companyRunIds(companyId);
  const byLi = new Map<string, Record<string, string>>();
  const byName = new Map<string, Record<string, string>>();
  if (!runIds.length) return { byLi, byName };
  const sel: Record<string, 1> = { accountDomain: 1 };
  for (const k of EXTRA_KEYS) { sel[`input.${k}`] = 1; sel[`enriched.${k}`] = 1; }
  const docs = await BuildLead.find({ runId: { $in: runIds } }).sort({ updatedAt: 1 }).select(sel)
    .lean<Array<{ accountDomain: string; input?: Record<string, unknown>; enriched?: Record<string, unknown> }>>();
  for (const d of docs) {
    const v = docValues(d);
    const l = liKey(v.linkedin_url || "");
    if (l) byLi.set(l, { ...(byLi.get(l) || {}), ...v });
    const n = personKey(v.full_name || `${v.first_name || ""}${v.last_name || ""}`);
    if (n) byName.set(`${d.accountDomain}|${n}`, { ...(byName.get(`${d.accountDomain}|${n}`) || {}), ...v });
  }
  return { byLi, byName };
}

function extraIndex(companyId: string, fresh = false): Promise<ExtraIndex> {
  return cachedBook(`xi:${companyId}`, fresh, () => loadExtraIndex(companyId), true, EXTRA_INDEX_MS);
}

function extraOf(idx: ExtraIndex, l: { name: string; linkedin: string; accountDomain: string }): Record<string, string> {
  return (l.linkedin && idx.byLi.get(liKey(l.linkedin))) || idx.byName.get(`${l.accountDomain}|${personKey(l.name)}`) || NO_EXTRA;
}

async function leadExtras(companyId: string, leads: Array<{ id: string; name: string; linkedin: string; accountDomain: string }>): Promise<Map<string, Record<string, string>>> {
  const idx = await extraIndex(companyId);
  return new Map(leads.map((l) => { const v = extraOf(idx, l); return [l.id, Object.fromEntries(LEAD_EXTRA.map((f) => [f.key, v[f.key] || ""]))]; }));
}

type FitBucket = "strong" | "medium" | "low";

function fitBucketOf(r: { status?: string | null; score?: number | null }): FitBucket {
  if (r.status === "relevant") return "strong";
  if (r.status === "not_relevant") return "low";
  const s = r.score || 0;
  return s > 0 && s < 40 ? "low" : "medium";
}

function fitParam(v: string): FitBucket | "" {
  if (v === "strong" || v === "relevant") return "strong";
  if (v === "medium" || v === "review") return "medium";
  if (v === "low" || v === "not_relevant") return "low";
  return "";
}

const NUM_SORT: Record<string, [keyof FilterRow, NumKind]> = {
  employees: ["employee_count", "employees"], revenue: ["annual_revenue", "revenue"], mau: ["mau", "mau"], stores: ["store_count", "stores"],
};
const TEXT_SORT: Record<string, keyof FilterRow> = {
  industry: "industry", country: "country", category: "category", business_model: "business_type", funding: "funding_stage",
};

function cmpLoose(a: string | number | null | undefined, b: string | number | null | undefined, dir: number): number {
  const ea = a === null || a === undefined || a === "";
  const eb = b === null || b === undefined || b === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return dir * (a - b);
  return dir * String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function rowSortValue(key: string, row: FilterRow): string | number | null {
  const num = NUM_SORT[key];
  if (num) return numericOf(row[num[0]], num[1]);
  const text = TEXT_SORT[key];
  if (!text) return null;
  const v = row[text];
  return Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : null;
}

function companyCols(row: FilterRow): Record<string, string> {
  const t = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? "")).trim();
  return { store_count: t(row.store_count), mau: t(row.mau), annual_revenue: t(row.annual_revenue), employee_count: t(row.employee_count), funding_stage: t(row.funding_stage), business_type: t(row.business_type), category: t(row.category), industry: t(row.industry), location: t(row.location), technologies: t(row.technologies) };
}

function metricsOf(row: FilterRow) {
  const t = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? "")).trim();
  return { category: t(row.category), business_type: t(row.business_type), mau: t(row.mau), store_count: t(row.store_count), funding_stage: t(row.funding_stage) };
}

function accountFilterRow(u: UniverseEntry, x: Record<string, string>, fit: FitBucket | null): FilterRow {
  return {
    name: u.row.name, domain: u.row.domain, industry: u.row.industry, country: u.row.country, location: [u.hq, u.row.location].filter(Boolean).join(" · "),
    category: u.category || x.category, business_type: x.business_type, technologies: u.row.tech, funding_stage: u.funding || x.funding_stage,
    employee_count: u.row.employees, annual_revenue: u.row.revenue, mau: x.mau, store_count: x.store_count, fit, leads: u.row.leads,
  };
}

type LeadLike = { projectId: string; accountDomain: string; accountName: string; name: string; title: string; email: string; phone: string; linkedin: string; country?: string; location?: string; status: string; owner?: string };

function leadMatcher(sp: URLSearchParams, q: string, universe: Map<string, UniverseEntry>, scoreBy: Map<string, number>) {
  const ql = q.toLowerCase();
  const lst = (k: string) => (sp.get(k) || "").split("|").map((x) => x.trim()).filter(Boolean);
  const nm = (k: string) => { const v = sp.get(k); return v && Number.isFinite(Number(v)) ? Number(v) : null; };
  const titleOk = titleMatcher(splitTitles(sp.get("title")));
  const companyQ = (sp.get("company") || "").toLowerCase().trim();
  const seniors = lst("seniority"), countries = lst("country"), industries = lst("acctIndustry"), statuses = lst("leadStatus"), contacts = lst("has");
  const cities = lst("city").map((x) => x.toLowerCase()), states = lst("state").map((x) => x.toLowerCase());
  const sizeMin = nm("sizeMin"), sizeMax = nm("sizeMax"), fitMin = nm("fitMin");
  const empNum = (v: string) => { const m = String(v || "").replace(/,/g, "").match(/\d+/g); return m ? Math.max(...m.map(Number)) : null; };
  return (l: LeadLike) => {
    if (contacts.length && !contacts.every((c) => (c === "email" ? !!l.email : c === "phone" ? !!l.phone : c === "linkedin" ? !!l.linkedin : c === "noemail" ? !l.email : c === "nophone" ? !l.phone : true))) return false;
    if (ql && ![l.name, l.email, l.title, l.accountName, l.accountDomain].some((v) => (v || "").toLowerCase().includes(ql))) return false;
    if (!titleOk(l.title || "")) return false;
    if (companyQ && ![l.accountName, l.accountDomain].some((v) => (v || "").toLowerCase().includes(companyQ))) return false;
    if (seniors.length && !seniors.includes(seniorityOf(l.title || ""))) return false;
    if (countries.length && !countries.includes(l.country || l.location || "")) return false;
    if (cities.length || states.length) {
      const pl = placeOf(l.location, l.country);
      if (cities.length && !cities.includes(pl.city.toLowerCase())) return false;
      if (states.length && !states.includes(pl.state.toLowerCase())) return false;
    }
    if (statuses.length && !statuses.includes(l.status)) return false;
    const a = universe.get(keyOf(l.projectId, l.accountDomain));
    if (industries.length && !industries.includes(a?.row.industry || "")) return false;
    if (sizeMin != null || sizeMax != null) { const n = empNum(a?.row.employees || ""); if (n == null || (sizeMin != null && n < sizeMin) || (sizeMax != null && n > sizeMax)) return false; }
    if (fitMin != null && (scoreBy.get(keyOf(l.projectId, l.accountDomain)) ?? 0) < fitMin) return false;
    return true;
  };
}

const LEAD_ACCOUNT_ROWS = guardMap("leadAccountRows", new Map<string, { at: number; rowBy: Map<string, FilterRow>; facets: ReturnType<typeof facetsExcludingSelf> }>());
const LEAD_ACCOUNT_ROWS_MS = 30_000;
const LEAD_ROWS_REFRESHING = new Set<string>();

async function leadAccountFilter(me: SdrIdentity, universe: Map<string, UniverseEntry>, sp: URLSearchParams, leads: LeadLike[], fitBy: Map<string, FitBucket | null>, fresh: boolean) {
  const af = parseFilters(sp.get("f"));
  const keys = Array.from(new Set(leads.map((l) => keyOf(l.projectId, l.accountDomain))));
  const fitSig = keys.reduce((n, k) => n + (fitBy.get(k) === "strong" ? 3 : fitBy.get(k) === "low" ? 1 : 2), 0);
  const memoKey = `${me.companyId}|${me.email}|${me.projectIds.join(",")}|${keys.length}|${fitSig}`;
  const rebuild = async () => {
    const dv = await discoverValues(me.companyId, keys.map((k) => universe.get(k)).filter((u): u is UniverseEntry => !!u), fresh);
    const built = new Map<string, FilterRow>();
    for (const k of keys) { const u = universe.get(k); if (u) built.set(k, accountFilterRow(u, dv.get(k) || {}, fitBy.get(k) ?? null)); }
    const next = { at: Date.now(), rowBy: built, facets: facetsExcludingSelf(Array.from(built.values()), {}) };
    LEAD_ACCOUNT_ROWS.set(memoKey, next);
    capMap(LEAD_ACCOUNT_ROWS, 12); relieve();
    return next;
  };
  let memo = fresh ? undefined : LEAD_ACCOUNT_ROWS.get(memoKey);
  if (!memo) memo = await rebuild();
  else if (Date.now() - memo.at > LEAD_ACCOUNT_ROWS_MS && !LEAD_ROWS_REFRESHING.has(memoKey)) {
    LEAD_ROWS_REFRESHING.add(memoKey);
    rebuild().catch(() => undefined).finally(() => LEAD_ROWS_REFRESHING.delete(memoKey));
  }
  const rowBy = memo.rowBy;
  const allFacets = memo.facets;
  const rowOf = (l: LeadLike) => rowBy.get(keyOf(l.projectId, l.accountDomain)) || {};
  const afFacets = onlyKeys(af, FACET_FILTER_KEYS);
  const afRest = withoutKeys(af, FACET_FILTER_KEYS);
  const restOk = (l: LeadLike) => !countActive(afRest) || matchesFilters(rowOf(l), afRest);
  const facetOk = (l: LeadLike) => !countActive(afFacets) || matchesFilters(rowOf(l), afFacets);
  return {
    companyOf: (l: LeadLike) => companyCols(rowOf(l)),
    apply: <T extends LeadLike>(rows: T[]) => {
      if (!countActive(af)) return { rows, facets: allFacets };
      const baseSet = rows.filter(restOk);
      const facetKeys = Array.from(new Set(baseSet.map((l) => keyOf(l.projectId, l.accountDomain))));
      return { rows: baseSet.filter(facetOk), facets: facetsExcludingSelf(facetKeys.map((k) => rowBy.get(k) || {}), afFacets) };
    },
  };
}

function leadOptions<T extends LeadLike>(rows: T[], universe: Map<string, UniverseEntry>) {
  return {
    seniority: countBy(rows, (l) => seniorityOf(l.title || "")).filter((o) => o.value).sort((a, b) => b.count - a.count),
    countries: countBy(rows, (l) => l.country || l.location || "").filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 200),
    cities: countBy(rows, (l) => placeOf(l.location, l.country).city).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 200),
    states: countBy(rows, (l) => placeOf(l.location, l.country).state).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 200),
    industries: countBy(rows, (l) => universe.get(keyOf(l.projectId, l.accountDomain))?.row.industry || "").filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 200),
    statuses: countBy(rows, (l) => l.status).filter((o) => o.value).sort((a, b) => b.count - a.count),
  };
}

function sortLeads<T extends LeadLike>(rows: T[], sort: string) {
  const dir = sort.startsWith("-") ? -1 : 1;
  const key = sort.replace(/^-/, "");
  const pick: Record<string, (l: T) => string> = {
    name: (l) => l.name, company: (l) => l.accountName || l.accountDomain, title: (l) => l.title, email: (l) => l.email, phone: (l) => l.phone,
    location: (l) => l.location || l.country || "", owner: (l) => l.owner || "", status: (l) => l.status,
  };
  const get = pick[key];
  if (!get) { rows.sort((a, b) => a.accountName.localeCompare(b.accountName) || a.name.localeCompare(b.name)); return; }
  rows.sort((a, b) => cmpLoose(get(a), get(b), dir) || a.name.localeCompare(b.name));
}

function peoplePreview(leads: Array<{ name: string; linkedin: string; email?: string; phone?: string }>): Array<{ name: string; linkedin: string }> {
  return [...leads].sort((a, b) => Number(!!(b.email || b.phone)) - Number(!!(a.email || a.phone))).slice(0, 3).map((l) => ({ name: l.name, linkedin: l.linkedin }));
}

async function outcomesFor(companyId: string, rows: Item[]): Promise<Map<string, TalDoc["outcomes"]>> {
  if (rows.length === 0) return new Map();
  const docs = await TalAccount.find({ companyId, domain: { $in: Array.from(new Set(rows.map((r) => r.domain))) } }).select("projectId domain outcomes").lean<Array<Item & { outcomes?: TalDoc["outcomes"] }>>();
  return new Map(docs.map((d) => [keyOf(d.projectId, d.domain), d.outcomes || []]));
}

type CandidateBase = {
  pool: Array<{ u: UniverseEntry; r: TalDoc }>;
  talRows: ReturnType<typeof talRowOf>[];
  filterRows: Map<string, FilterRow>;
  peopleBy: Map<string, Array<{ name: string; linkedin: string }>>;
  recsInUniverse: number;
  stats: Record<string, number>;
  options: Record<string, unknown>;
  facets: ReturnType<typeof facetsExcludingSelf>;
  summary: Awaited<ReturnType<typeof summary>>;
};

const CANDIDATE_BASE = guardMap("candidateBase", new Map<string, { at: number; fp: string; value: Promise<CandidateBase>; refreshing?: boolean }>());
const CANDIDATE_FRESH_MS = 30_000;
const CANDIDATE_STALE_MS = 24 * 60 * 60_000;

type LeadRec = Item & { state?: string; score?: number; status?: string };
type TalRec = TalDoc & { stakeholdersFollow?: boolean };
const TAL_RECS = guardMap("talRecs", new Map<string, { fp: string; value: Promise<TalRec[]> }>());

async function talRecs(me: SdrIdentity, fresh = false): Promise<TalRec[]> {
  const key = `${me.companyId}|${me.projectIds.join(",")}`;
  const fp = await talFingerprint(me, fresh);
  const hit = TAL_RECS.get(key);
  if (!fresh && hit && hit.fp === fp) return hit.value;
  const value = TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds } }).select("-outcomes").lean<TalRec[]>().exec();
  TAL_RECS.set(key, { fp, value });
  value.catch(() => { if (TAL_RECS.get(key)?.value === value) TAL_RECS.delete(key); });
  capMap(TAL_RECS, 10); relieve();
  return value;
}

const leadRecs = (me: SdrIdentity, fresh: boolean): Promise<LeadRec[]> => talRecs(me, fresh);

const SUMMARY_CACHE = new Map<string, { at: number; fp: string; value: Awaited<ReturnType<typeof summary>>; refreshing?: boolean }>();

async function cachedSummary(me: SdrIdentity, universe: Map<string, UniverseEntry>) {
  const key = `${me.companyId}|${me.email}|${me.projectIds.join(",")}`;
  const fp = `${await talFingerprint(me)}|${universe.size}`;
  const hit = SUMMARY_CACHE.get(key);
  const store = (value: Awaited<ReturnType<typeof summary>>) => {
    SUMMARY_CACHE.set(key, { at: Date.now(), fp, value });
    if (SUMMARY_CACHE.size > 100) { const first = SUMMARY_CACHE.keys().next().value; if (first) SUMMARY_CACHE.delete(first); }
    return value;
  };
  if (hit && hit.fp === fp) {
    if (Date.now() - hit.at < CANDIDATE_FRESH_MS) return hit.value;
    markStale();
    if (!hit.refreshing) { hit.refreshing = true; summary(me, universe).then(store).catch(() => { hit.refreshing = false; }); }
    return hit.value;
  }
  return store(await summary(me, universe));
}

const TAL_FP = new Map<string, { at: number; value: Promise<string> }>();
const TAL_FP_MS = 1500;

function talFingerprint(me: SdrIdentity, fresh = false): Promise<string> {
  const hit = TAL_FP.get(me.companyId);
  if (!fresh && hit && Date.now() - hit.at < TAL_FP_MS) return hit.value;
  const value = Promise.all([
    TalAccount.countDocuments({ companyId: me.companyId }),
    TalAccount.findOne({ companyId: me.companyId }).sort({ updatedAt: -1 }).select("updatedAt").lean<{ updatedAt?: Date } | null>(),
  ]).then(([n, last]) => `${n}:${last?.updatedAt ? new Date(last.updatedAt).getTime() : 0}`);
  TAL_FP.set(me.companyId, { at: Date.now(), value });
  value.catch(() => { if (TAL_FP.get(me.companyId)?.value === value) TAL_FP.delete(me.companyId); });
  if (TAL_FP.size > 200) { const first = TAL_FP.keys().next().value; if (first) TAL_FP.delete(first); }
  return value;
}

function candidateBase(key: string, fp: string, fresh: boolean, build: () => Promise<CandidateBase>): Promise<CandidateBase> {
  const hit = CANDIDATE_BASE.get(key);
  const now = Date.now();
  if (!fresh && hit && now - hit.at < CANDIDATE_STALE_MS) {
    const old = hit.fp !== fp || now - hit.at > CANDIDATE_FRESH_MS;
    if (old) markStale();
    if (old && !hit.refreshing) {
      hit.refreshing = true;
      build().then((v) => { CANDIDATE_BASE.set(key, { at: Date.now(), fp, value: Promise.resolve(v) }); relieve(); }).catch(() => { hit.refreshing = false; });
    }
    return hit.value;
  }
  const value = build();
  CANDIDATE_BASE.set(key, { at: now, fp, value });
  value.catch(() => { if (CANDIDATE_BASE.get(key)?.value === value) CANDIDATE_BASE.delete(key); });
  capMap(CANDIDATE_BASE, 6); relieve();
  return value;
}

type CoreEntry = { u: UniverseEntry; r: TalDoc; k: string; live: boolean; hidden: boolean; isNew: boolean };
type CandidateCore = {
  entries: CoreEntry[];
  talRowBy: Map<string, ReturnType<typeof talRowOf>>;
  filterRowBy: Map<string, FilterRow>;
  peopleBy: Map<string, Array<{ name: string; linkedin: string }>>;
  recsInUniverse: number; rejected: number; archived: number; everything: number; netNew: number;
  owners: Awaited<ReturnType<typeof companyOwners>>["owners"];
};
const CANDIDATE_CORE = guardMap("candidateCore", new Map<string, { at: number; fp: string; value: Promise<CandidateCore> }>());

function candidateCore(key: string, fp: string, fresh: boolean, build: () => Promise<CandidateCore>): Promise<CandidateCore> {
  const hit = CANDIDATE_CORE.get(key);
  if (!fresh && hit && hit.fp === fp && Date.now() - hit.at < CANDIDATE_FRESH_MS) return hit.value;
  const value = build();
  CANDIDATE_CORE.set(key, { at: Date.now(), fp, value });
  value.catch(() => { if (CANDIDATE_CORE.get(key)?.value === value) CANDIDATE_CORE.delete(key); });
  capMap(CANDIDATE_CORE, 6); relieve();
  return value;
}

async function buildCandidateCore(me: SdrIdentity, universe: Map<string, UniverseEntry>, lists: Awaited<ReturnType<typeof listScope>>, profileName: Map<string, string>, fresh: boolean): Promise<CandidateCore> {
  const [recs, excl, leadBook, own] = await Promise.all([
    talRecs(me, fresh),
    loadExclusions(me.companyId),
    loadLeadBook(me, fresh, true),
    companyOwners(me),
  ]);
  const since = lists.since;
  const handedTo = (r: TalDoc) => !me.head && !!r.assignedAt && r.ownerEmail === me.email && (!since || new Date(r.assignedAt) >= since);
  const isNewAcct = (r: TalDoc) => (!!since && !!r.createdAt && new Date(r.createdAt) >= since) || handedTo(r);
  const entries: CoreEntry[] = [];
  let rejected = 0, archived = 0, recsInUniverse = 0;
  const liveDomains = new Set<string>();
  const newDomains = new Set<string>();
  for (const r of recs) {
    if (r.state === "rejected") rejected += 1;
    if (r.state === "archived") archived += 1;
    const k = keyOf(r.projectId, r.domain);
    const u = universe.get(k);
    if (!u) continue;
    recsInUniverse += 1;
    if (lists.keys && !lists.keys.has(k)) continue;
    const live = r.state === "candidate" || r.state === "active";
    const hidden = !!excl.reasonFor({ domain: u.row.domain, name: u.row.name, industry: u.row.industry, country: u.row.country, employees: u.row.employees, revenue: u.row.revenue });
    const isNew = isNewAcct(r);
    if (live && !hidden) { const d = k.slice(k.indexOf("|") + 1); liveDomains.add(d); if (isNew) newDomains.add(d); }
    if (!(r.state === "rejected" || r.state === "archived") && hidden) continue;
    entries.push({ u, r, k, live, hidden, isNew });
  }
  const leadsByKey = new Map<string, typeof leadBook.rows>();
  for (const l of leadBook.rows) { const k = keyOf(l.projectId, l.accountDomain); const list = leadsByKey.get(k); if (list) list.push(l); else leadsByKey.set(k, [l]); }
  const talRowBy = new Map(entries.map(({ u, r, k }) => [k, talRowOf(u, r, leadsByKey.get(k) || [], own.byProject, profileName)]));
  const peopleBy = new Map(entries.map(({ k }) => [k, peoplePreview(leadsByKey.get(k) || [])]));
  const dv = await discoverValues(me.companyId, entries.map((x) => x.u), fresh);
  const filterRowBy = new Map<string, FilterRow>(entries.map(({ u, r, k }) => [k, accountFilterRow(u, dv.get(k) || {}, fitBucketOf(r))]));
  return { entries, talRowBy, filterRowBy, peopleBy, recsInUniverse, rejected, archived, everything: liveDomains.size, netNew: newDomains.size, owners: own.owners };
}

function oneRowPerCompany(entries: CoreEntry[]): CoreEntry[] {
  const rank = (e: CoreEntry) => (e.r.state === "active" ? 0 : e.k.split("|")[0].endsWith("__pool") ? 2 : 1);
  const best = new Map<string, CoreEntry>();
  for (const e of entries) {
    const d = e.k.slice(e.k.indexOf("|") + 1);
    const cur = best.get(d);
    if (!cur || rank(e) < rank(cur)) best.set(d, e);
  }
  if (best.size === entries.length) return entries;
  const keep = new Set(Array.from(best.values()));
  return entries.filter((e) => keep.has(e));
}

async function buildCandidateBase(me: SdrIdentity, universe: Map<string, UniverseEntry>, core: CandidateCore, state: string): Promise<CandidateBase> {
  const inState = (e: CoreEntry) => (state === "all" ? e.live : state ? e.r.state === state : e.live && e.isNew);
  const chosen = oneRowPerCompany(core.entries.filter(inState));
  const pool = chosen.map(({ u, r }) => ({ u, r }));
  const stat = { total: pool.length, relevant: 0, review: 0, notRelevant: 0, strong: 0, medium: 0, low: 0, rejected: core.rejected, archived: core.archived };
  for (const { r } of pool) {
    if (r.status === "relevant") stat.relevant += 1;
    else if (r.status === "review") stat.review += 1;
    else stat.notRelevant += 1;
    stat[fitBucketOf(r)] += 1;
  }
  const talRows = chosen.map((e) => core.talRowBy.get(e.k)!);
  const filterRows = new Map<string, FilterRow>(chosen.map((e) => [e.k, core.filterRowBy.get(e.k) || {}]));
  const t = talOptions(talRows);
  return {
    pool, talRows, filterRows, peopleBy: core.peopleBy, recsInUniverse: core.recsInUniverse,
    stats: { ...stat, all: core.everything, netNew: core.netNew },
    options: {
      industries: countBy(pool, (x) => x.u.row.industry).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 60),
      countries: countBy(pool, (x) => x.u.row.country).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 60),
      missing: countBy(pool.map((x) => x.r), (r) => r.missing || []).filter((o) => o.value).sort((a, b) => b.count - a.count),
      categories: t.categories, tech: t.tech, funding: t.funding, territories: t.territories, locations: t.countries,
      owners: core.owners,
    },
    facets: facetsExcludingSelf(Array.from(filterRows.values()), {}),
    summary: await cachedSummary(me, universe),
  };
}

const NO_LEADS_TO_EXPORT = "There are no leads to export.";

const STATUS_LABEL: Record<string, string> = { relevant: "Relevant", review: "Review", not_relevant: "Not Relevant" };
const STATE_LABEL: Record<string, string> = { candidate: "Candidate", active: "In Target List", rejected: "Rejected", archived: "Archived" };
const FIT_LABEL: Record<FitBucket, string> = { strong: "High", medium: "Medium", low: "Low" };

const ACCOUNT_META: Col[] = [
  { key: "territory", label: "Territory" }, { key: "signals", label: "Signals" }, { key: "target_profile", label: "Target Profile" },
  { key: "fit_score", label: "Fit Score" }, { key: "fit", label: "Fit" }, { key: "confidence", label: "Confidence" }, { key: "fit_reason", label: "Fit Reason" },
  { key: "priority", label: "Priority" }, { key: "fit_status", label: "Status" }, { key: "missing_info", label: "Missing Info" },
  { key: "people", label: "People" }, { key: "contactable", label: "Contactable People" }, { key: "sdr", label: "SDR" }, { key: "account_owner", label: "Owner" },
  { key: "last_activity", label: "Last Activity" }, { key: "last_activity_detail", label: "Last Activity Detail" },
  { key: "date_added", label: "Date Added" }, { key: "added_to_tal", label: "Added to Target List" },
];
const PEOPLE_META: Col[] = [
  { key: "status", label: "Status" }, { key: "owner", label: "Owner" }, { key: "source", label: "Source" },
  { key: "in_tal", label: "In Target List" }, { key: "added_at", label: "Date Added" },
];
const PEOPLE_FIT: Col[] = [{ key: "account_fit_score", label: "Account Fit Score" }, { key: "account_fit", label: "Account Fit" }];
const LEAD_IN_ACCOUNT: Col[] = prefixLabels([...PERSON_CORE, ...PERSON_CONTACT], "Lead", ["full_name", "first_name", "last_name", "linkedin_url"]);
const LEAD_META_IN_ACCOUNT: Col[] = [
  { key: "status", label: "Lead Status" }, { key: "owner", label: "Lead Owner" }, { key: "source", label: "Lead Source" },
  { key: "added_at", label: "Lead Added" },
];
const ACCT_EXTRA_KEYS = new Set(ACCT_EXTRA.map((f) => f.key));

type AccountCtx = { extras: Map<string, Record<string, string>>; dv: Map<string, Record<string, string>>; custom: Col[] };

async function accountCtx(me: SdrIdentity, us: UniverseEntry[]): Promise<AccountCtx> {
  const all = accountExtraCols(await formatColumnsFor(me));
  const [extras, dv] = await Promise.all([accountExtras(me.companyId, us, all), discoverValues(me.companyId, us)]);
  const taken = takenSlugs(ACCOUNT_CORE, ACCOUNT_ENRICH);
  return { extras, dv, custom: all.filter((c) => !ACCT_EXTRA_KEYS.has(c.key) && !taken.has(slug(c.key)) && !taken.has(slug(c.label))).map((c) => ({ key: `c:${c.key}`, label: c.label })) };
}

function accountRec(u: UniverseEntry | undefined, ctx: AccountCtx): Rec {
  if (!u) return {};
  const x = ctx.extras.get(u.key) || {};
  const d = ctx.dv.get(u.key) || {};
  const first = (...v: Array<string | undefined>) => v.find((s) => !!String(s || "").trim()) || "";
  const out: Rec = {};
  for (const [k, v] of Object.entries(x)) out[ACCT_EXTRA_KEYS.has(k) ? k : `c:${k}`] = v;
  return {
    ...out,
    company_name: u.row.name, domain: u.row.domain,
    website: u.extra.website && u.extra.website !== u.row.domain ? u.extra.website : "",
    company_linkedin_url: first(u.extra.linkedin, x.company_linkedin_url, x.linkedin, x.linkedin_url, x.company_linkedin),
    industry: first(u.row.industry, x.industry), category: first(u.category, d.category, x.category), business_type: first(d.business_type, x.business_type),
    employee_count: first(u.row.employees, x.employee_count), annual_revenue: first(u.row.revenue, x.annual_revenue),
    location: first(u.hq, u.row.location, x.location), country: first(u.row.country, x.country),
    technologies: u.row.tech.length ? u.row.tech.join("; ") : x.technologies || "",
    funding_stage: first(u.funding, d.funding_stage, x.funding_stage), mau: first(d.mau, x.mau), store_count: first(d.store_count, x.store_count),
    description: first(x.description, u.extra.description), founded_year: first(x.founded_year, u.extra.founded),
  };
}

function leadRec(l: SdrLeadRow, e: Record<string, string>): Rec {
  const n = nameParts(l.name);
  return {
    ...e,
    full_name: n.full, first_name: n.first, last_name: n.last, job_title: l.title, seniority: seniorityOf(l.title || ""),
    email: l.email, phone: l.phone, linkedin_url: l.linkedin,
    person_location: e.person_location || l.location || l.country, person_country: e.person_country || l.country,
    status: l.status, owner: l.owner, source: cellOf(l.source, true), in_campaign: l.inCampaign ? "Yes" : "No", added_at: l.addedAt || "",
  };
}

type LeadExportCtx = {
  inTal: (l: SdrLeadRow) => boolean;
  accountOf: (l: SdrLeadRow) => UniverseEntry | undefined;
  recOf: (l: SdrLeadRow) => { score?: number | null; status?: string | null } | undefined;
};

async function leadsExportCsv(me: SdrIdentity, rows: SdrLeadRow[], ctx: LeadExportCtx, partial: boolean, fileName: string) {
  if (rows.length === 0) return bad(NO_LEADS_TO_EXPORT);
  const paid = await chargeLeadExport(me.companyId, me.email, rows.map((l) => ({ linkedin: l.linkedin, name: l.name, domain: l.accountDomain, company: l.accountName, email: l.email, phone: l.phone })), { partial, source: "Leads" });
  if (paid.denied) return paid.denied;
  const out = paid.skipped ? rows.filter((_, i) => paid.keep[i]) : rows;
  const accts = Array.from(new Map(out.map((l) => ctx.accountOf(l)).filter((u): u is UniverseEntry => !!u).map((u) => [u.key, u])).values());
  const [extras, ac, raws] = await Promise.all([leadExtras(me.companyId, out), accountCtx(me, accts), leadSheetExtras(out)]);
  const acctTaken = takenSlugs(ACCOUNT_CORE, ACCOUNT_ENRICH, ac.custom);
  const leadRaw = extraColsOf(out.map((l) => raws.get(l.id)), takenSlugs(PERSON_CORE, PERSON_CONTACT, PERSON_PROFILE, ACCOUNT_CORE, ACCOUNT_ENRICH, ac.custom, PEOPLE_META, PEOPLE_FIT), "l:");
  const acctRaw = companyLabels(extraColsOf(accts.map((u) => u.raw), acctTaken, "a:"));
  const cols = [...PERSON_CORE, ...PERSON_CONTACT, ...ACCOUNT_CORE, ...PERSON_PROFILE, ...PEOPLE_META, ...companyLabels(ACCOUNT_ENRICH), ...PEOPLE_FIT, ...leadRaw, ...companyLabels(ac.custom), ...acctRaw];
  const body = out.map((l) => {
    const u = ctx.accountOf(l);
    const r = ctx.recOf(l);
    return cellsOf(cols, {
      ...(u ? extraValues(u.raw, "a:") : {}), ...accountRec(u, ac),
      company_name: u?.row.name || l.accountName, domain: u?.row.domain || l.accountDomain,
      ...extraValues(raws.get(l.id), "l:"), ...leadRec(l, extras.get(l.id) || {}),
      in_tal: ctx.inTal(l) ? "Yes" : "No",
      account_fit_score: r?.score ?? "", account_fit: r ? FIT_LABEL[fitBucketOf(r)] : "",
    });
  });
  return new NextResponse(csvOf(headOf(cols), body), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName}"`, "X-Export-Count": String(out.length), "X-Export-Total": String(rows.length) } });
}

type AccountExportRow = { u: UniverseEntry; r: TalDoc; leads: SdrLeadRow[]; reason?: string; owner?: string; contactable?: number };

async function accountsSheet(me: SdrIdentity, rows: AccountExportRow[], profileName: Map<string, string>, withLeads: boolean): Promise<{ head: string[]; body: Cell[][] }> {
  const us = rows.map((x) => x.u);
  const leads = withLeads ? rows.flatMap((x) => x.leads) : [];
  const [ac, lx, raws] = await Promise.all([
    accountCtx(me, us),
    withLeads ? leadExtras(me.companyId, leads) : Promise.resolve(new Map<string, Record<string, string>>()),
    withLeads ? leadSheetExtras(leads) : Promise.resolve(new Map<string, Record<string, unknown>>()),
  ]);
  const meta = rows.some((x) => x.contactable !== undefined) ? ACCOUNT_META : ACCOUNT_META.filter((c) => c.key !== "contactable");
  const acctRaw = extraColsOf(us.map((u) => u.raw), takenSlugs(ACCOUNT_CORE, ACCOUNT_ENRICH, ac.custom, meta), "a:");
  const acols = [...ACCOUNT_CORE, ...ACCOUNT_ENRICH, ...meta, ...ac.custom, ...acctRaw];
  const lbase = [...LEAD_IN_ACCOUNT, ...PERSON_PROFILE, ...LEAD_META_IN_ACCOUNT];
  const lcols = withLeads ? [...lbase, ...extraColsOf(leads.map((l) => raws.get(l.id)), takenSlugs(acols, lbase), "l:")] : [];
  const body: Cell[][] = [];
  for (const { u, r, leads: people, reason, owner, contactable } of rows) {
    const acct = cellsOf(acols, {
      ...extraValues(u.raw, "a:"), ...accountRec(u, ac),
      territory: u.territory, signals: u.signals, target_profile: r.profileId ? profileName.get(r.profileId) || "" : "",
      fit_score: r.score ?? "", fit: FIT_LABEL[fitBucketOf(r)], confidence: r.confidence || "", fit_reason: reason ?? fitReasonOf(u, r),
      priority: r.priority ? r.priority.charAt(0).toUpperCase() + r.priority.slice(1) : "", fit_status: STATUS_LABEL[r.status || ""] || r.status || "",
      list_stage: STATE_LABEL[r.state || ""] || "", missing_info: (r.missing || []).join("; "),
      people: u.row.leads, contactable: contactable ?? "", sdr: u.row.clientName, account_owner: owner ?? r.ownerName ?? "",
      outreach: outreachOf(u.row.stage), last_activity: u.row.activity.at || "", last_activity_detail: u.row.activity.text || "",
      date_added: u.row.addedAt || "", added_to_tal: iso(r.addedToTalAt) || "",
    });
    if (!withLeads) { body.push(acct); continue; }
    if (people.length === 0) { body.push([...acct, ...lcols.map(() => "")]); continue; }
    for (const l of people) body.push([...acct, ...cellsOf(lcols, { ...extraValues(raws.get(l.id), "l:"), ...leadRec(l, lx.get(l.id) || {}) })]);
  }
  return { head: [...headOf(acols), ...headOf(lcols)], body };
}

async function accountsExport(me: SdrIdentity, rows: Array<{ u: UniverseEntry; r: TalDoc }>, profileName: Map<string, string>, opts: { withLeads: boolean; partial: boolean; confirmed: boolean; fileName: string }): Promise<NextResponse> {
  if (rows.length === 0) return bad("There are no accounts to export.");
  const leadsBy = new Map<string, SdrLeadRow[]>();
  if (opts.withLeads) {
    const book = await loadLeadBook(me, false, true);
    for (const l of book.rows) { const k = keyOf(l.projectId, l.accountDomain); const list = leadsBy.get(k); if (list) list.push(l); else leadsBy.set(k, [l]); }
  }
  const groups = rows.map(({ u }) => ({ u, leads: opts.withLeads ? leadsBy.get(u.key) || [] : [] }));
  const paid = await chargeExport(me.companyId, me.email, groups.map((g) => ({ domain: g.u.row.domain, company: g.u.row.name, leads: g.leads.map((l) => ({ linkedin: l.linkedin, name: l.name, domain: l.accountDomain, company: l.accountName, email: l.email, phone: l.phone })) })), { partial: opts.partial, confirmed: opts.confirmed, withLeads: opts.withLeads, source: "Discover" });
  if (paid.denied) return paid.denied;
  const kept = rows.map((x, i) => ({ ...x, leads: groups[i].leads.filter((_, j) => paid.keepLead[i][j]) })).filter((_, i) => paid.keepAccount[i]);
  const sheet = await accountsSheet(me, kept, profileName, opts.withLeads);
  return new NextResponse(csvOf(sheet.head, sheet.body), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${opts.fileName}"`, "X-Export-Count": String(kept.length), "X-Export-Total": String(rows.length) } });
}

function matchesQ(u: UniverseEntry, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return u.row.name.toLowerCase().includes(s) || u.row.domain.includes(s) || u.row.industry.toLowerCase().includes(s)
    || u.row.location.toLowerCase().includes(s) || u.row.tech.some((t) => t.toLowerCase().includes(s));
}

const WARM_VIEWS: Array<Record<string, string>> = [
  { view: "overview" }, { view: "candidates" }, { view: "candidates", state: "all" }, { view: "dbleads" }, { view: "tal" }, { view: "leads" },
];
const WARM_EVERY_MS = 4 * 60_000;
let warmTimer: ReturnType<typeof setInterval> | null = null;
let warming = false;
const WARMED = new Map<string, number>();
const REWARM_MS = 6 * 60 * 60_000;

async function warmOnce() {
  if (warming) return;
  warming = true;
  try {
    for (const { actor, workspace } of await activeActors()) {
      const who = `${actor}\t${workspace}`;
      if (Date.now() - (WARMED.get(who) || 0) < REWARM_MS) continue;
      WARMED.set(who, Date.now());
      const who0 = await identity(actor, workspace).catch(() => null);
      if (!who0) continue;
      for (const params of WARM_VIEWS) {
        const sp = new URLSearchParams({ actor, ...(workspace ? { workspace } : {}), ...params });
        await refreshResponse(who0.companyId, sp, () => runGet(new NextRequest(`http://localhost/api/data-building?${sp.toString()}`, { headers: { "x-db-warm": "1" } }))).catch(() => null);
      }
    }
  } finally {
    warming = false;
  }
}

function startWarm() {
  if (warmTimer || process.env.APP_ROLE !== "web") return;
  warmTimer = setInterval(() => { void warmOnce(); }, WARM_EVERY_MS);
  warmTimer.unref?.();
  setTimeout(() => { void warmOnce(); }, 1000).unref?.();
}

async function runGet(req: NextRequest): Promise<NextResponse> {
  const { value, stale } = await trackStale(() => handleGet(req));
  if (stale) value.headers.set("X-Stale", "1");
  return value;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  if (sp.get("view") === "warm") { startWarm(); return NextResponse.json({ ok: true }); }
  startWarm();
  if (!cacheable(sp)) return runGet(req);
  const me = await identity(sp.get("actor") || "", sp.get("workspace") || "");
  if (!me) return runGet(req);
  noteActive(sp.get("actor") || "", sp.get("workspace") || "");
  const keyed = new URLSearchParams(sp);
  keyed.set("who", me.email);
  return sharedResponse(me.companyId, keyed, () => runGet(req));
}

async function handleGet(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me0 = await identity(sp.get("actor") || "", sp.get("workspace") || "");
  if (!me0) return bad("Unauthorized", 403);
  if (!req.headers.get("x-db-warm")) noteActive(sp.get("actor") || "", sp.get("workspace") || "");
  await connectDB();
  const scope = await talScope(me0);
  const me = scope.me;
  const seen = me.head ? {} : { projectIds: { $in: scope.base.projectIds } };
  const leadBook = async (f: boolean, light?: boolean) => {
    const b = await loadLeadBook(me, f, light);
    return me.head ? b : { ...b, rows: b.rows.filter((l) => inScope(scope, l.projectId, normalizeDomain(l.accountDomain))) };
  };
  const view = sp.get("view") || "overview";
  const fresh = sp.get("fresh") === "1";
  const q = (sp.get("q") || "").trim();
  const gate = ["candidates", "dbleads", "leads", "tal"].includes(view) ? await freeGate(me.companyId) : null;
  if (gate && (Number(sp.get("page")) > 1 || sp.get("format") === "csv")) return upgradeRequired();
  const per = gate ? gate.per : sp.get("all") === "1" && (view === "tal" || view === "leads") ? 5000 : Math.min(100, Math.max(5, Number(sp.get("per")) || 10));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const unlocked = <T,>(rows: T[], domainOf: (r: T) => string, from: number, size: number, people = false) => gate ? rows.filter((r) => gate.domains.has(normalizeDomain(domainOf(r)))).slice(0, people ? 500 : gate.per) : rows.slice(from, from + size);

  if (view === "titles") {
    const book = await leadBook(false, true);
    return NextResponse.json({ items: titleSuggestions(book.rows.map((l) => l.title), q) });
  }

  if (view === "owner") {
    const projectId = sp.get("projectId") || "";
    const domain = normalizeDomain(sp.get("domain") || "");
    if (!projectId || !domain || !inScope(scope, projectId, domain)) return NextResponse.json({ head: !!me.head, owner: null });
    const t = await TalAccount.findOne({ companyId: me.companyId, projectId, domain }).select("ownerEmail ownerName").lean<{ ownerEmail?: string; ownerName?: string } | null>();
    const finder = projectId.endsWith("__pool") ? null : (await companyOwners(me)).byProject.get(projectId) || null;
    const owner = t?.ownerEmail ? { email: t.ownerEmail, name: t.ownerName || t.ownerEmail } : finder ? { email: finder.email, name: finder.name } : null;
    return NextResponse.json({ head: !!me.head, owner });
  }

  if (view === "activity") {
    const GROUPS: Record<string, string[]> = { lists: ["generate", "enrich", "icp"], exports: ["export"], reveals: ["reveal"], target: ["tal_add", "tal_remove", "archive", "reject", "assign", "dnc"], uploads: ["upload"] };
    const visibleTo = me.head ? { companyId: me.companyId } : { companyId: me.companyId, $or: [{ projectIds: { $in: scope.base.projectIds } }, { actor: me.email }] };
    const group = sp.get("group") || "";
    const who = (sp.get("who") || "").toLowerCase();
    const days = Math.min(365, Math.max(0, Number(sp.get("days")) || 0));
    const since = days ? new Date(Date.now() - days * 86400000) : null;
    const filter: Record<string, unknown> = { ...visibleTo, ...(GROUPS[group] ? { kind: { $in: GROUPS[group] } } : {}), ...(who ? { actor: who } : {}), ...(since ? { createdAt: { $gte: since } } : {}) };
    const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    if (q) filter.$and = [{ $or: [{ title: rx }, { detail: rx }, { actorName: rx }] }];
    const statsMatch: Record<string, unknown> = { ...visibleTo, ...(since ? { createdAt: { $gte: since } } : {}), ...(who ? { actor: who } : {}) };
    const [total, byKind, people] = await Promise.all([
      DataBuildingActivity.countDocuments(filter),
      DataBuildingActivity.aggregate<{ _id: string; n: number; count: number; credits: number }>([{ $match: statsMatch }, { $group: { _id: "$kind", n: { $sum: 1 }, count: { $sum: "$count" }, credits: { $sum: "$credits" } } }]),
      DataBuildingActivity.aggregate<{ _id: string; name: string; n: number; last: Date }>([{ $match: { ...visibleTo, ...(since ? { createdAt: { $gte: since } } : {}) } }, { $match: { actor: { $ne: "" } } }, { $group: { _id: "$actor", name: { $last: "$actorName" }, n: { $sum: 1 }, last: { $max: "$createdAt" } } }, { $sort: { n: -1 } }, { $limit: 50 }]),
    ]);
    const { pages, page: p, from } = clampPage(total, page, per);
    const items = await DataBuildingActivity.find(filter).sort({ createdAt: -1 }).skip(from).limit(per).lean<Array<{ kind: string; title: string; detail?: string; actor?: string; actorName?: string; count?: number; credits?: number; createdAt?: Date }>>();
    const kindStat = (ks: string[]) => byKind.filter((k) => ks.includes(k._id)).reduce((o, k) => ({ events: o.events + k.n, count: o.count + (k.count || 0), credits: o.credits + (k.credits || 0) }), { events: 0, count: 0, credits: 0 });
    const groups = Object.fromEntries(Object.entries(GROUPS).map(([g, ks]) => [g, kindStat(ks)]));
    const allEvents = byKind.reduce((n, k) => n + k.n, 0);
    return NextResponse.json({
      head: !!me.head, total, page: p, pages, per,
      items: items.map((a) => ({ kind: a.kind, title: a.title, detail: a.detail || "", actor: a.actorName || "", actorEmail: a.actor || "", count: a.count || 0, credits: a.credits || 0, at: iso(a.createdAt) })),
      groups, allEvents, people: people.map((x) => ({ email: x._id, name: x.name || x._id.split("@")[0], events: x.n, last: iso(x.last) })),
    });
  }

  const universe = await loadUniverse(me, fresh, { only: (p, d) => inScope(scope, p, d), stale: true });
  const profilesRaw = await IcpProfile.find({ companyId: me.companyId }).sort({ createdAt: -1 }).lean<ProfileDoc[]>();
  const profileName = new Map(profilesRaw.map((p) => [p.id, p.name]));
  const base = { locked: !!gate, head: !!me.head, projects: me.projects, profileOptions: profilesRaw.map((p) => ({ id: p.id, name: p.name, status: p.status || "active" })) };

  if (view === "overview") {
    const [s, activity, tal, changes, recs] = await Promise.all([
      cachedSummary(me, universe),
      DataBuildingActivity.find({ companyId: me.companyId, ...seen }).sort({ createdAt: -1 }).limit(6).lean<Array<{ kind: string; title: string; detail?: string; actorName?: string; createdAt?: Date }>>(),
      buildTal(me, universe, profileName, fresh, true),
      monthlyChanges(me),
      talRecs(me, fresh).then((all) => all.filter((r) => r.state === "candidate" && r.status === "relevant")),
    ]);
    const k = talKpis(tal.rows);
    const stakeholders = tal.rows.reduce((n, r) => n + r.stakeholders, 0);
    const contactable = tal.rows.reduce((n, r) => n + r.contactable, 0);
    const newRecs = recs.filter((r) => universe.has(keyOf(r.projectId, r.domain))).length;
    return NextResponse.json({
      ...base, summary: s,
      metrics: {
        active: tal.rows.length, available: Math.max(0, TAL_LIMIT - s.talCompany),
        newRecommendations: newRecs,
        stakeholders, perAccount: tal.rows.length ? Math.round((stakeholders / tal.rows.length) * 10) / 10 : 0,
        contactable, contactablePct: stakeholders ? Math.round((contactable / stakeholders) * 100) : 0,
        changes, changeLimit: TAL_CHANGE_LIMIT,
      },
      attention: { recommendations: newRecs, review: k.review, noStakeholders: k.noStakeholders, slots: Math.max(0, TAL_LIMIT - s.talCompany) },
      activity: activity.map((a) => ({ kind: a.kind, title: a.title, detail: a.detail || "", actor: a.actorName || "", at: iso(a.createdAt) })),
    });
  }

  if (view === "tal") {
    const tal = await buildTal(me, universe, profileName, fresh, true);
    const f: TalFilters = Object.fromEntries(sp.entries());
    const dv = await discoverValues(me.companyId, tal.rows.map((r) => universe.get(keyOf(r.projectId, r.domain))).filter((u): u is UniverseEntry => !!u), fresh);
    const filterRows = new Map<string, FilterRow>();
    for (const r of tal.rows) {
      const k = keyOf(r.projectId, r.domain);
      const u = universe.get(k);
      if (u) filterRows.set(k, accountFilterRow(u, dv.get(k) || {}, fitParam(r.status) || null));
    }
    const rowOf = (r: { projectId: string; domain: string }) => filterRows.get(keyOf(r.projectId, r.domain)) || {};
    const af = parseFilters(sp.get("f"));
    const afFacets = onlyKeys(af, FACET_FILTER_KEYS);
    const afRest = withoutKeys(af, FACET_FILTER_KEYS);
    const baseSet = filterTal(tal.rows, f).filter((r) => !countActive(afRest) || matchesFilters(rowOf(r), afRest));
    const matched = countActive(afFacets) ? baseSet.filter((r) => matchesFilters(rowOf(r), afFacets)) : baseSet;
    const sort = sp.get("sort") || "-score";
    const sortKey = sort.replace(/^-/, "");
    const sortDir = sort.startsWith("-") ? -1 : 1;
    const filtered = NUM_SORT[sortKey] || TEXT_SORT[sortKey]
      ? [...matched].sort((a, b) => cmpLoose(rowSortValue(sortKey, rowOf(a)), rowSortValue(sortKey, rowOf(b)), sortDir) || a.name.localeCompare(b.name))
      : sortKey === "territory" || sortKey === "profile" || sortKey === "outreach" || sortKey === "hq"
        ? [...matched].sort((a, b) => cmpLoose(sortKey === "profile" ? a.profileName : sortKey === "hq" ? a.hq || a.location : a[sortKey], sortKey === "profile" ? b.profileName : sortKey === "hq" ? b.hq || b.location : b[sortKey], sortDir) || a.name.localeCompare(b.name))
        : sortTal(matched, sort);
    const s = await cachedSummary(me, universe);
    const formatCols = await formatColumnsFor(me);
    const extraCols = accountExtraCols(formatCols);
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    return NextResponse.json({
      ...base, summary: s,
      kpis: talKpis(f.card ? filterTal(tal.rows, { ...f, card: "" }).filter((r) => !countActive(af) || matchesFilters(rowOf(r), af)) : matched),
      options: { ...talOptions(tal.rows), owners: tal.owners },
      facets: facetsExcludingSelf(baseSet.map((r) => rowOf(r)), afFacets),
      total: filtered.length, page: p, pages, per,
      extraColumns: extraCols,
      items: await (async () => {
        const pageRows = unlocked(filtered, (r) => r.domain, from, per);
        const previews = pageRows.map((r) => peoplePreview(tal.leadsByKey.get(keyOf(r.projectId, r.domain)) || []));
        const pageUs = pageRows.map((r) => universe.get(keyOf(r.projectId, r.domain))).filter((u): u is UniverseEntry => !!u);
        const [outcomes, photos, extras] = await Promise.all([outcomesFor(me.companyId, pageRows), photosFor(previews.flat().map((p) => p.linkedin)), accountExtras(me.companyId, pageUs, extraCols)]);
        return pageRows.map((r, i) => {
          const u = universe.get(keyOf(r.projectId, r.domain));
          const reason = u ? fitReasonOf(u, { outcomes: outcomes.get(keyOf(r.projectId, r.domain)) || [] } as TalDoc) : r.reason;
          return { ...r, reason, metrics: metricsOf(rowOf(r)), extra: extras.get(keyOf(r.projectId, r.domain)) || {}, fields: u ? fieldsOf(u.raw, formatCols) : {}, peoplePreview: previews[i].map((p) => ({ name: p.name, photo: photoOf(photos, p.linkedin) })) };
        });
      })(),
    });
  }

  if (view === "exclusions") {
    const tab = sp.get("tab") || "customers";
    const ws = new Map(me.projects.map((x) => [x.id, x.clientName]));
    const tokens = (t?: string) => String(t || "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
    const wantAll = sp.get("all") === "1";
    const cprofile = wantAll ? "all" : sp.get("cprofile") || "own";
    const [entries, rules, ctxDoc, opps, recs, dnc, clientProfiles] = await Promise.all([
      Exclusion.find({ companyId: me.companyId }).sort({ createdAt: -1 }).lean<Array<{ _id: unknown; kind: ExclusionKind; domain: string; name: string; note?: string; addedBy?: string; createdAt?: Date }>>(),
      ExclusionRule.find({ companyId: me.companyId }).sort({ createdAt: -1 }).lean<Array<{ id: string; field: string; op: string; value: string; active: boolean; createdBy?: string; createdAt?: Date }>>(),
      BuildContext.findOne({ companyId: me.companyId }).select("clients dnc").lean<{ clients?: string; dnc?: string } | null>(),
      Opportunity.find({ companyId: me.companyId, stage: { $nin: ["closed_won", "closed_lost"] } }).select("company domain stage updatedAt").lean<Array<{ company?: string; domain?: string; stage?: string; updatedAt?: Date }>>().catch(() => []),
      talRecs(me, fresh).then((all) => all.filter((r) => r.state === "rejected" || r.state === "archived")),
      ProjectAccount.find({ projectId: { $in: me0.projectIds }, $or: [{ dnc: true }, { junk: true }] }).select("projectId domain company dnc junk updatedAt").lean<Array<{ projectId: string; domain: string; company?: string; dnc?: boolean; junk?: boolean; updatedAt?: Date }>>(),
      ClientCompanyProfile.find({ companyId: me.companyId }).select("id name clients dnc").lean<Array<{ id: string; name?: string; clients?: string; dnc?: string }>>(),
    ]);
    type X = { id: string; domain: string; name: string; source: string; note: string; at: string | null; removable: boolean; restorable?: boolean; projectId?: string; score?: number | null; logoDomain?: string; profile?: string };
    const manual = (k: ExclusionKind): X[] => entries.filter((e) => e.kind === k).map((e) => ({ id: String(e._id), domain: e.domain, name: e.name || e.domain, source: `Added${e.addedBy ? ` by ${e.addedBy}` : ""}`, note: e.note || (k === "customer" || k === "dnc" ? "Applies to every company profile" : ""), at: iso(e.createdAt), removable: true }));
    const ownName = (await EnterpriseCompany.findOne({ companyId: me.companyId }).select("name").lean<{ name?: string } | null>())?.name || "Your company";
    const profileSrc = [{ id: "own", name: ownName, clients: ctxDoc?.clients, dnc: ctxDoc?.dnc }, ...clientProfiles.map((p) => ({ id: String(p.id), name: p.name || "Untitled company", clients: p.clients, dnc: p.dnc }))]
      .filter((p) => cprofile === "all" || p.id === cprofile);
    const fromProfile = (field: "clients" | "dnc"): X[] => profileSrc.flatMap((p) => tokens(p[field]).map((v, i) => { const k = entryKey(v); return { id: `p${p.id}-${field}-${i}`, domain: k?.domain || "", name: v, source: `Company profile · ${p.name}`, note: "Edit in Company profile", at: null, removable: false, profile: p.id }; }));
    const lists: Record<string, X[]> = {
      customers: [...fromProfile("clients"), ...manual("customer")],
      existing: manual("existing"),
      opportunities: [...manual("opportunity"), ...opps.map((o, i) => ({ id: `o${i}`, domain: normalizeDomain(o.domain || ""), name: cleanCompanyName(o.company || "") || o.domain || "", source: `Opportunity · ${String(o.stage || "").replace(/_/g, " ")}`, note: "", at: iso(o.updatedAt), removable: false }))],
      dnc: [...fromProfile("dnc"), ...manual("dnc"), ...dnc.map((d) => ({ id: `w${d.projectId}|${d.domain}`, domain: d.domain, name: cleanCompanyName(d.company || "") || d.domain, source: d.dnc ? `Workspace DNC${me.head ? ` · ${ws.get(d.projectId) || ""}` : ""}` : "Junk", note: "", at: iso(d.updatedAt), removable: false }))],
      competitors: manual("competitor"),
      rejected: [...manual("rejected"), ...recs.filter((r) => universe.has(keyOf(r.projectId, r.domain))).map((r) => ({
        id: `${r.projectId}|${r.domain}`, projectId: r.projectId, domain: r.domain, name: cleanCompanyName(r.name || "") || r.domain, source: r.state === "rejected" ? "Rejected" : r.stateNote === "Replaced" ? "Replaced" : "Archived",
        note: r.stateNote || "", at: iso(r.updatedAt), removable: false, restorable: true, score: r.score ?? null,
      }))],
    };
    const counts: Record<string, number> = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length]));
    counts.rules = rules.length;
    const ruleDtos = () => rules.map((r) => ({ id: r.id, field: r.field, op: r.op, value: r.value, active: r.active, label: describeRule(r), by: r.createdBy || "", at: iso(r.createdAt) }));
    if (wantAll) {
      const CAP = 15000;
      const out: Record<string, X[]> = {};
      const truncated: Record<string, boolean> = {};
      const shared: Record<string, number> = {};
      const byProfile: Record<string, Record<string, number>> = {};
      for (const [k, v] of Object.entries(lists)) {
        out[k] = v.slice(0, CAP);
        truncated[k] = v.length > CAP;
        const per: Record<string, number> = {};
        let common = 0;
        for (const i of v) { const pid = i.profile; if (pid) per[pid] = (per[pid] || 0) + 1; else common += 1; }
        shared[k] = common;
        byProfile[k] = per;
      }
      const nameless = Object.values(out).flat().filter((i) => !i.domain && i.name).slice(0, 2000);
      if (nameless.length) {
        const found = await domainsForNames(nameless.map((i) => i.name), me0.projectIds);
        for (const i of nameless) i.logoDomain = found.get(nameKey(i.name)) || "";
      }
      return NextResponse.json({ ...base, counts, lists: out, truncated, shared, byProfile, rules: ruleDtos(), fields: RULE_FIELDS, ops: RULE_OPS });
    }
    if (tab === "rules") return NextResponse.json({ ...base, counts, rules: rules.map((r) => ({ id: r.id, field: r.field, op: r.op, value: r.value, active: r.active, label: describeRule(r), by: r.createdBy || "", at: iso(r.createdAt) })), fields: RULE_FIELDS, ops: RULE_OPS });
    const ql = q.toLowerCase();
    const all = (lists[tab] || []).filter((i) => !ql || i.name.toLowerCase().includes(ql) || i.domain.includes(ql));
    const { pages, page: p, from } = clampPage(all.length, page, per);
    const pageItems = all.slice(from, from + per);
    const nameless = pageItems.filter((i) => !i.domain && i.name);
    if (nameless.length) {
      const found = await domainsForNames(nameless.map((i) => i.name), me0.projectIds);
      for (const i of nameless) i.logoDomain = found.get(nameKey(i.name)) || "";
    }
    return NextResponse.json({ ...base, counts, total: all.length, page: p, pages, per, items: pageItems });
  }

  if (view === "profiles") {
    const recs = await TalAccount.find({ companyId: me.companyId, state: "active" }).select("profileId").lean<Array<{ profileId?: string }>>();
    const activeBy = new Map<string, number>();
    for (const r of recs) if (r.profileId) activeBy.set(r.profileId, (activeBy.get(r.profileId) || 0) + 1);
    return NextResponse.json({ ...base, summary: await cachedSummary(me, universe), profiles: profilesRaw.map((p) => toProfileDto(p, activeBy.get(p.id) || 0)) });
  }

  if (view === "profile") {
    const p = profilesRaw.find((x) => x.id === sp.get("id"));
    if (!p) return bad("Profile not found", 404);
    return NextResponse.json({ ...base, profile: toProfileDto(p) });
  }

  if (view === "insights") {
    const rows = Array.from(universe.values());
    const won = rows.filter((u) => u.row.stage === "Engaged" || u.row.stage === "Meeting Booked");
    const lost = rows.filter((u) => u.row.stage === "In Campaign" || u.row.stage === "In Sequence");
    const excluded = await ProjectAccount.find({ projectId: { $in: me.projectIds }, $or: [{ dnc: true }, { junk: true }] })
      .select("domain company dnc junk").limit(500).lean<Array<{ domain: string; company?: string; dnc?: boolean; junk?: boolean }>>();
    const pattern = (list: UniverseEntry[]) => {
      const n = list.length;
      const pct = (c: number) => (n ? Math.round((c / n) * 100) : 0);
      const top = (vals: Array<{ value: string; count: number }>) => {
        const sorted = vals.filter((v) => v.value).sort((a, b) => b.count - a.count);
        const head = sorted.slice(0, 4).map((v) => ({ label: v.value, pct: pct(v.count), count: v.count }));
        const rest = sorted.slice(4).reduce((s, v) => s + v.count, 0);
        return rest ? [...head, { label: "Others", pct: pct(rest), count: rest }] : head;
      };
      const industries = top(countBy(list, (u) => u.row.industry));
      const tech = top(countBy(list, (u) => u.row.tech));
      const countries = top(countBy(list, (u) => u.row.country));
      const sized = list.filter((u) => u.facts.employees != null);
      const sizeBands = [[1, 50], [51, 200], [201, 2000], [2001, 10000], [10001, Infinity]] as const;
      const bandCounts = sizeBands.map(([lo, hi]) => ({ lo, hi, c: sized.filter((u) => (u.facts.employees || 0) >= lo && (u.facts.employees || 0) <= hi).length }));
      const bestBand = bandCounts.sort((a, b) => b.c - a.c)[0];
      const withRev = list.filter((u) => u.facts.revenue != null);
      const rev10 = withRev.filter((u) => (u.facts.revenue || 0) >= 10e6).length;
      const withMau = list.filter((u) => u.facts.mau != null);
      const avgMau = withMau.length ? Math.round(withMau.reduce((s, u) => s + (u.facts.mau || 0), 0) / withMau.length) : null;
      const traits: Array<{ icon: string; pct: number | null; text: string }> = [];
      if (industries[0]) traits.push({ icon: "industry", pct: industries[0].pct + (industries[1] && industries[1].label !== "Others" ? industries[1].pct : 0), text: `are in ${industries[0].label}${industries[1] && industries[1].label !== "Others" ? ` and ${industries[1].label}` : ""}` });
      if (bestBand && bestBand.c) traits.push({ icon: "size", pct: Math.round((bestBand.c / Math.max(1, sized.length)) * 100), text: `have ${bestBand.lo.toLocaleString()}${Number.isFinite(bestBand.hi) ? ` – ${bestBand.hi.toLocaleString()}` : "+"} employees` });
      if (withRev.length) traits.push({ icon: "revenue", pct: Math.round((rev10 / withRev.length) * 100), text: "have > $10M revenue" });
      if (countries[0]) traits.push({ icon: "location", pct: countries[0].pct, text: `are ${countries[0].label} headquartered` });
      if (tech[0]) traits.push({ icon: "tech", pct: tech.slice(0, 3).filter((t) => t.label !== "Others").length ? Math.min(100, tech[0].pct) : 0, text: `use ${tech.filter((t) => t.label !== "Others").slice(0, 3).map((t) => t.label).join(", ")}` });
      if (avgMau) traits.push({ icon: "mau", pct: null, text: `Avg. website traffic: ${avgMau >= 1e6 ? `${(avgMau / 1e6).toFixed(1)}M` : avgMau.toLocaleString()} (where available)` });
      return { count: n, traits, industries, tech, countries };
    };
    return NextResponse.json({
      ...base,
      total: rows.length,
      winning: pattern(won.length >= 3 ? won : rows),
      winningBasis: won.length >= 3 ? "engaged" : "all",
      lost: pattern(lost),
      excluded: { count: excluded.length, items: excluded.slice(0, 50).map((e) => ({ domain: e.domain, name: e.company || e.domain, reason: e.dnc ? "Do not contact" : "Junk" })) },
      options: {
        industries: countBy(rows, (u) => u.row.industry).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 40).map((o) => o.value),
        locations: countBy(rows, (u) => u.row.country).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 40).map((o) => o.value),
        tech: countBy(rows, (u) => u.row.tech).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 40).map((o) => o.value),
      },
    });
  }

  const inLists = view === "dbleads" ? await listDomains(me.companyId, scope.base.projectIds, sp.get("lists")) : null;
  const lists = view === "candidates" || view === "dbleads" ? await listScope(scope.base, sp.get("build") || "", sp.get("cprofile") || "") : null;

  if (view === "candidates") {
    const status = fitParam(sp.get("status") || "");
    const country = sp.get("country") || "";
    const missing = sp.get("missing") || "";
    const state = sp.get("state") || "";
    const fp = await talFingerprint(me);
    const coreKey = `${me.companyId}|${me.email}|${me.projectIds.join(",")}|${sp.get("build") || ""}|${sp.get("cprofile") || ""}`;
    const coreFp = `${fp}|${universe.size}`;
    const baseFor = (st: string) => candidateBase(`${coreKey}|${st}`, fp, fresh, async () => buildCandidateBase(me, universe, await candidateCore(coreKey, coreFp, fresh, () => buildCandidateCore(me, universe, lists!, profileName, fresh)), st));
    const cb = await baseFor(state);
    const { pool, filterRows, recsInUniverse } = cb;
    const panel: TalFilters = {};
    for (const k of ["industry", "category", "location", "hq", "tech", "funding", "fitMin", "fitMax", "confidence", "signalsMin", "owner", "territory", "stakeMin", "contactableMin", "outreach", "activityDays", "profile", "priority"]) { const v = sp.get(k); if (v) panel[k] = v; }
    if (!panel.location && country) panel.location = country;
    if (panel.signalsMin && !(await canUse(me.companyId, "signals"))) delete panel.signalsMin;
    if (sp.get("card") === "nostake") panel.card = "nostake";
    const panelOn = Object.keys(panel).length > 0;
    const af = parseFilters(sp.get("f"));
    const afRest = withoutKeys(af, FACET_FILTER_KEYS);
    const afFacets = onlyKeys(af, FACET_FILTER_KEYS);
    const rowOf = (r: { projectId: string; domain: string }) => filterRows.get(keyOf(r.projectId, r.domain)) || {};
    const selectFrom = (b: CandidateBase) => {
      const passing = panelOn ? new Set(filterTal(b.talRows, panel).map((t) => keyOf(t.projectId, t.domain))) : null;
      const rowIn = (r: { projectId: string; domain: string }) => b.filterRows.get(keyOf(r.projectId, r.domain)) || {};
      const set = b.pool.filter(({ u, r }) =>
        matchesQ(u, q)
        && (!passing || passing.has(keyOf(r.projectId, r.domain)))
        && (!countActive(afRest) || matchesFilters(rowIn(r), afRest))
        && (!status || fitBucketOf(r) === status)
        && (!missing || (missing === "any" ? (r.missing || []).length > 0 : missing === "none" ? (r.missing || []).length === 0 : (r.missing || []).includes(missing))));
      return { baseSet: set, filtered: countActive(afFacets) ? set.filter(({ r }) => matchesFilters(rowIn(r), afFacets)) : set.slice() };
    };
    const { baseSet, filtered } = selectFrom(cb);
    let stats = cb.stats;
    if (q || panelOn || countActive(af) || status || missing) {
      const hits = state === "all" ? filtered : selectFrom(await baseFor("all")).filtered;
      const since = lists!.since;
      stats = { ...cb.stats, all: hits.length, netNew: since ? hits.filter(({ r }) => !!r.createdAt && new Date(r.createdAt) >= since).length : 0 };
    }
    const sort = sp.get("sort") || "-score";
    const dir = sort.startsWith("-") ? -1 : 1;
    const key = sort.replace(/^-/, "");
    filtered.sort((a, b) => {
      if (key === "name") return dir * a.u.row.name.localeCompare(b.u.row.name);
      if (key === "updated") return dir * String(a.r.updatedAt || "").localeCompare(String(b.r.updatedAt || ""));
      if (key === "leads") return dir * (a.u.row.leads - b.u.row.leads) || a.u.row.name.localeCompare(b.u.row.name);
      if (key === "hq") return cmpLoose(a.u.hq || a.u.row.location, b.u.hq || b.u.row.location, dir) || a.u.row.name.localeCompare(b.u.row.name);
      if (key === "owner") return cmpLoose(a.u.row.clientName, b.u.row.clientName, dir) || a.u.row.name.localeCompare(b.u.row.name);
      if (NUM_SORT[key] || TEXT_SORT[key]) return cmpLoose(rowSortValue(key, rowOf(a.r)), rowSortValue(key, rowOf(b.r)), dir) || a.u.row.name.localeCompare(b.u.row.name);
      return dir * ((a.r.score || 0) - (b.r.score || 0)) || a.u.row.name.localeCompare(b.u.row.name);
    });
    const formatCols = await formatColumnsFor(me);
    if (sp.get("format") === "csv") {
      return accountsExport(me, filtered, profileName, { withLeads: sp.get("leads") === "1", partial: sp.get("partial") === "1", confirmed: sp.get("confirmed") === "1", fileName: "accounts.csv" });
    }
    if (sp.get("all") === "1") {
      return NextResponse.json({ items: unlocked(filtered, (x) => x.r.domain, 0, 5000).map(({ u, r }) => ({ ...rowOut(u, r, profileName), linkedin: u.extra.linkedin || "", category: u.category || "", hq: u.hq || "" })), total: filtered.length });
    }
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    return NextResponse.json({
      ...base, summary: cb.summary, stats, latest: lists!.latest, builds: lists!.builds,
      options: cb.options,
      facets: baseSet.length === pool.length && !countActive(afFacets) ? cb.facets : facetsExcludingSelf(baseSet.map(({ r }) => rowOf(r)), afFacets),
      total: filtered.length, page: p, pages, per,
      formatColumns: formatCols,
      extraColumns: accountExtraCols(formatCols),
      items: await (async () => {
        const pageRows = unlocked(filtered, (x) => x.r.domain, from, per);
        const cols = accountExtraCols(formatCols);
        const previews = pageRows.map(({ r }) => cb.peopleBy.get(keyOf(r.projectId, r.domain)) || []);
        const [extras, outcomes, photos] = await Promise.all([accountExtras(me.companyId, pageRows.map((x) => x.u), cols), outcomesFor(me.companyId, pageRows.map((x) => x.r)), photosFor(previews.flat().map((p) => p.linkedin))]);
        const ownerBy = new Map(cb.talRows.map((t) => [keyOf(t.projectId, t.domain), t.ownerName]));
        return pageRows.map(({ u, r }, i) => ({ ...rowOut(u, { ...r, outcomes: outcomes.get(keyOf(r.projectId, r.domain)) || [] }, profileName), assignedTo: ownerBy.get(keyOf(r.projectId, r.domain)) || "", people: previews[i].map((p) => ({ name: p.name, photo: photoOf(photos, p.linkedin) })), fields: fieldsOf(u.raw, formatCols), extra: extras.get(keyOf(u.row.projectId, u.row.domain)) || {}, metrics: metricsOf(rowOf(r)), linkedin: u.extra.linkedin || "", category: u.category || "", hq: u.hq || "" }));
      })(),
      unscored: Math.max(0, universe.size - recsInUniverse),
    });
  }

  if (view === "account") {
    const projectId = sp.get("projectId") || "";
    const domain = normalizeDomain(sp.get("domain") || "");
    const u = universe.get(keyOf(projectId, domain));
    if (!u) return bad("Account not found in your database", 404);
    const r = await TalAccount.findOne({ companyId: me.companyId, projectId, domain }).lean<TalDoc | null>();
    const leads = await leadBook(false);
    const stakeholders = leads.rows.filter((l) => l.projectId === projectId && l.accountDomain === domain).slice(0, 50)
      .map((l) => ({ id: l.id, name: l.name, title: l.title, email: l.email, linkedin: l.linkedin, phone: l.phone, status: l.status }));
    const similar = Array.from(universe.values()).filter((x) => x.key !== u.key && x.row.industry && x.row.industry === u.row.industry
      && (x.row.stage === "Engaged" || x.row.stage === "Meeting Booked")).length;
    return NextResponse.json({
      ...base,
      account: {
        ...rowOut(u, r || undefined, profileName),
        facts: u.facts, extra: u.extra, outcomes: r?.outcomes || [], similarEngaged: similar, stakeholders,
        stateNote: r?.stateNote || "",
      },
    });
  }

  if (view === "search") {
    const profileId = sp.get("profile") || profilesRaw.find((p) => (p.status || "active") === "active")?.id || "";
    const prof = profilesRaw.find((p) => p.id === profileId);
    const actives = (await talRecs(me, fresh)).filter((r) => r.state === "active");
    const activeKeys = new Set(actives.map((a) => keyOf(a.projectId, a.domain)));
    const hits = Array.from(universe.values()).filter((u) => !activeKeys.has(u.key) && matchesQ(u, q)).slice(0, 200)
      .map((u) => {
        const fit = prof ? scoreAccount((prof.rules || []) as IcpRule[], u.facts) : null;
        return { projectId: u.row.projectId, domain: u.row.domain, name: u.row.name, industry: u.row.industry, employees: u.row.employees, owner: u.row.clientName, score: fit ? fit.score : null };
      })
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return NextResponse.json({ ...base, profileId, items: hits.slice(0, 50), total: hits.length });
  }

  if (view === "dbleads") {
    const recs = await leadRecs(me, fresh);
    const stateBy = new Map(recs.map((r) => [keyOf(r.projectId, r.domain), r.state || "candidate"]));
    const book = await leadBook(fresh, true);
    const seg = sp.get("segment") || "all";
    const owner = sp.get("owner") || "";
    const contact = sp.get("contact") || "";
    const since = lists!.since;
    const inTal = (l: { projectId: string; accountDomain: string }) => stateBy.get(keyOf(l.projectId, l.accountDomain)) === "active";
    const isNew = (l: { addedAt?: string | null }) => !!since && !!l.addedAt && new Date(l.addedAt) >= since;
    const live = book.rows.filter((l) => { const st = stateBy.get(keyOf(l.projectId, l.accountDomain)); return st !== "rejected" && st !== "archived" && (!inLists || inLists.has(normalizeDomain(l.accountDomain))) && (!lists!.keys || lists!.keys.has(keyOf(l.projectId, l.accountDomain))); });
    const scoreBy = new Map(recs.map((r) => [keyOf(r.projectId, r.domain), r.score ?? 0]));
    const matches = leadMatcher(sp, q, universe, scoreBy);
    const idx = await extraIndex(me.companyId, fresh);
    const more = moreMatcher((k) => sp.get(k));
    const unsegmented = live.filter((l) => {
      if (more && !more((k) => extraOf(idx, l)[k] || "")) return false;
      if (owner && l.projectId !== owner) return false;
      if (contact && !(contact === "email" ? !!l.email : contact === "phone" ? !!l.phone : contact === "linkedin" ? !!l.linkedin : contact === "none" ? !l.email && !l.phone : true)) return false;
      return matches(l);
    });
    const acctFilter = await leadAccountFilter(me, universe, sp, live, new Map(recs.map((r) => [keyOf(r.projectId, r.domain), fitBucketOf(r as TalDoc)])), fresh);
    const narrowed = acctFilter.apply(unsegmented);
    const filtered = seg === "new" ? narrowed.rows.filter(isNew) : narrowed.rows.slice();
    sortLeads(filtered, sp.get("sort") || "");
    const leadOut = (l: (typeof filtered)[number]) => ({
      id: l.id, projectId: l.projectId, name: l.name, title: l.title, email: l.email, phone: l.phone, linkedin: l.linkedin,
      accountName: l.accountName, accountDomain: l.accountDomain, location: l.location || l.country, owner: l.owner, inTal: inTal(l),
      employees: universe.get(keyOf(l.projectId, l.accountDomain))?.row.employees || "",
      industry: l.industry || "", source: l.source || "", addedAt: l.addedAt || null, status: l.status || "", statusAt: l.statusAt || null,
    });
    if (sp.get("all") === "1") return NextResponse.json({ items: unlocked(filtered, (l) => l.accountDomain, 0, 10000, true).map(leadOut), total: filtered.length });
    if (sp.get("format") === "csv") {
      const recBy = new Map(recs.map((r) => [keyOf(r.projectId, r.domain), r]));
      return leadsExportCsv(me, filtered, { inTal, accountOf: (l) => universe.get(keyOf(l.projectId, l.accountDomain)), recOf: (l) => recBy.get(keyOf(l.projectId, l.accountDomain)) }, sp.get("partial") === "1", "leads.csv");
    }
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    return NextResponse.json({
      ...base,
      stats: { all: narrowed.rows.length, netNew: narrowed.rows.filter(isNew).length }, latest: lists!.latest, builds: lists!.builds,
      options: { ...leadOptions(live, universe), more: moreOptions(live, (l, k) => extraOf(idx, l)[k] || "") },
      facets: narrowed.facets,
      total: filtered.length, page: p, pages, per,
      extraColumns: LEAD_EXTRA.map((f) => ({ key: f.key, label: f.label })),
      items: await (async () => {
        const pageRows = unlocked(filtered, (l) => l.accountDomain, from, per, true);
        const [photos, extras] = await Promise.all([photosFor(pageRows.map((l) => l.linkedin)), leadExtras(me.companyId, pageRows)]);
        return pageRows.map((l) => ({ ...leadOut(l), photo: photoOf(photos, l.linkedin), extra: extras.get(l.id) || {}, company: acctFilter.companyOf(l) }));
      })(),
    });
  }

  if (view === "leads") {
    const [allRecs, book] = await Promise.all([talRecs(me, fresh), leadBook(fresh, true)]);
    const actives = allRecs.filter((r) => r.state === "active");
    const activeKeys = new Map(actives.map((a) => [keyOf(a.projectId, a.domain), a.profileId || ""]));
    const ownerRecs = actives.filter((r) => !!r.ownerEmail && r.stakeholdersFollow !== false);
    const ownerByKey = new Map(ownerRecs.map((o) => [keyOf(o.projectId, o.domain), o.ownerName || o.ownerEmail || ""]));
    const status = sp.get("status") || "";
    const rows = book.rows.filter((l) => activeKeys.has(keyOf(l.projectId, l.accountDomain)));
    const matches = leadMatcher(sp, q, universe, new Map(actives.map((r) => [keyOf(r.projectId, r.domain), r.score ?? 0])));
    const owned = rows.map((l) => ({ ...l, owner: ownerByKey.get(keyOf(l.projectId, l.accountDomain)) || l.owner }));
    const idx = await extraIndex(me.companyId, fresh);
    const more = moreMatcher((k) => sp.get(k));
    const anyStatus = owned.filter((l) => (!sp.get("owner") || l.projectId === sp.get("owner")) && matches(l) && (!more || more((k) => extraOf(idx, l)[k] || "")));
    const talFilter = await leadAccountFilter(me, universe, sp, owned, new Map(actives.map((r) => [keyOf(r.projectId, r.domain), fitBucketOf(r as TalDoc)])), fresh);
    const narrowed = talFilter.apply(anyStatus);
    const filtered = status ? narrowed.rows.filter((l) => l.status === status) : narrowed.rows.slice();
    if (sp.get("sort")) sortLeads(filtered, sp.get("sort") || "");
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    const accountsWithLeads = new Set(rows.map((l) => keyOf(l.projectId, l.accountDomain))).size;
    const pageLeads = unlocked(filtered, (l) => l.accountDomain, from, per, true);
    const photos = await photosFor(pageLeads.map((l) => l.linkedin));
    const DAY = 86_400_000;
    const end = Date.now();
    const at = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : NaN);
    const statusKpi = (st: string) => {
      const set = narrowed.rows.filter((l) => l.status === st);
      const cur = set.filter((l) => at(l.statusAt) >= end - 30 * DAY).length;
      const prev = set.filter((l) => { const t = at(l.statusAt); return t >= end - 60 * DAY && t < end - 30 * DAY; }).length;
      return { value: set.length, delta: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0 };
    };
    return NextResponse.json({
      ...base,
      stats: { leads: rows.length, accounts: activeKeys.size, accountsWithLeads, withEmail: rows.filter((l) => l.email).length, withPhone: rows.filter((l) => l.phone).length },
      kpis: { total: (() => {
        const cur = narrowed.rows.filter((l) => at(l.addedAt) >= end - 30 * DAY).length;
        const prev = narrowed.rows.filter((l) => { const t = at(l.addedAt); return t >= end - 60 * DAY && t < end - 30 * DAY; }).length;
        return { value: narrowed.rows.length, delta: prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0 };
      })(), engaged: statusKpi("Engaged"), interested: statusKpi("Interested"), notInterested: statusKpi("Not Interested"), meetings: statusKpi("Meeting Booked") },
      statuses: countBy(rows, (l) => l.status),
      options: { ...leadOptions(rows, universe), more: moreOptions(rows, (l, k) => extraOf(idx, l)[k] || "") },
      extraColumns: LEAD_EXTRA.map((f) => ({ key: f.key, label: f.label })),
      facets: narrowed.facets,
      total: filtered.length, page: p, pages, per,
      items: pageLeads.map((l) => ({
        id: l.id, projectId: l.projectId, name: l.name, title: l.title, email: l.email, phone: l.phone, linkedin: l.linkedin,
        accountName: l.accountName, accountDomain: l.accountDomain, status: l.status, owner: ownerByKey.get(keyOf(l.projectId, l.accountDomain)) || l.owner, location: l.location || l.country || "",
        employees: universe.get(keyOf(l.projectId, l.accountDomain))?.row.employees || "",
        profileName: profileName.get(activeKeys.get(keyOf(l.projectId, l.accountDomain)) || "") || "",
        photo: photoOf(photos, l.linkedin),
        company: talFilter.companyOf(l),
        extra: (() => { const v = extraOf(idx, l); return Object.fromEntries(LEAD_EXTRA.map((f) => [f.key, v[f.key] || ""])); })(),
      })),
    });
  }

  if (view === "activity_health") {
    const actives = (await talRecs(me, fresh)).filter((r) => r.state === "active");
    const talEntries = actives.map((a) => universe.get(keyOf(a.projectId, a.domain))).filter(Boolean) as UniverseEntry[];
    const gap = (fn: (u: UniverseEntry) => boolean) => talEntries.filter(fn).length;
    return NextResponse.json({
      ...base,
      enrichment: {
        tal: talEntries.length,
        aiScored: talEntries.filter((u) => !!u.extra.aiAt).length,
        withLeads: talEntries.filter((u) => u.row.leads > 0).length,
        gaps: [
          { field: "Industry", missing: gap((u) => !u.row.industry) },
          { field: "Company Size", missing: gap((u) => u.facts.employees == null) },
          { field: "Revenue", missing: gap((u) => u.facts.revenue == null) },
          { field: "Location", missing: gap((u) => !u.row.location && !u.row.country) },
          { field: "Technology", missing: gap((u) => u.row.tech.length === 0) },
          { field: "Business Model", missing: gap((u) => !u.facts.businessModel) },
          { field: "Stakeholders", missing: gap((u) => u.row.leads === 0) },
        ],
        talAccounts: talEntries.slice(0, 500).map((u) => ({ company_name: u.row.name, domain: u.row.domain, projectId: u.row.projectId })),
      },
    });
  }

  return bad("Unknown view");
}

async function setState(me: SdrIdentity, items: Item[], state: TalState, note = "") {
  if (items.length === 0) return { changed: 0, moved: 0 };
  const already = await TalAccount.countDocuments({ companyId: me.companyId, state: "active", $or: items.map((i) => ({ projectId: i.projectId, domain: i.domain })) });
  const moved = state === "active" ? items.length - already : already;
  const now = new Date();
  const set: Record<string, unknown> = { state, stateNote: note };
  if (state === "active") { set.addedToTalAt = now; set.addedToTalBy = me.email; }
  const universe = state === "active" ? await loadUniverse(me) : null;
  const ops = items.map((i) => ({
    updateOne: {
      filter: { companyId: me.companyId, projectId: i.projectId, domain: i.domain },
      update: { $set: set, $setOnInsert: { name: universe?.get(keyOf(i.projectId, i.domain))?.row.name || i.domain, source: "manual", status: "review", score: 0 } },
      upsert: true,
    },
  }));
  const res = await TalAccount.bulkWrite(ops as Parameters<typeof TalAccount.bulkWrite>[0], { ordered: false });
  return { changed: (res.modifiedCount || 0) + (res.upsertedCount || 0), moved };
}

export async function POST(req: NextRequest) {
  const peek = await req.clone().json().catch(() => ({})) as { actor?: unknown };
  const res = await handlePost(req);
  if (res.status < 400) {
    const who = await identity(String(peek.actor || "")).catch(() => null);
    if (who) await bumpResponses(who.companyId);
  }
  return res;
}

async function handlePost(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me0 = await identity(String(body.actor || ""));
  if (!me0) return bad("Unauthorized", 403);
  await connectDB();
  const me = (await talScope(me0)).me;
  const action = String(body.action || "");
  if (["export", "exportLeads", "exportAccounts"].includes(action) && await freeGate(me.companyId)) return upgradeRequired();
  const items = cleanItems(body.items, me);
  const n = items.length;
  const plural = (c: number, w = "account") => `${c.toLocaleString()} ${w}${c === 1 ? "" : "s"}`;

  if (action === "addExclusions") {
    const kind = String(body.kind || "") as ExclusionKind;
    if (!EXCLUSION_KINDS.includes(kind)) return bad("Choose where to add these accounts.");
    const raw = (Array.isArray(body.entries) ? body.entries : []).map((x) => String(x || "")).slice(0, 5000);
    const docs = new Map<string, { domain: string; name: string; note: string }>();
    let noDomain = 0;
    for (const line of raw) {
      const cells = line.split(/\t|,(?=\s*\S)/).map((x) => x.trim()).filter(Boolean);
      const domain = cells.map((x) => entryKey(x)?.domain || "").find(Boolean) || "";
      if (!domain) { if (cells.length) noDomain += 1; continue; }
      const k = entryKey(domain);
      if (!k || docs.has(k.key)) continue;
      const name = cells.find((x) => !entryKey(x)?.domain) || "";
      docs.set(k.key, { domain, name, note: "" });
    }
    if (docs.size === 0) return bad(noDomain ? "Add company domains (e.g. acme.com), not names. The same name can belong to many companies." : "Add at least one company domain.");
    const ops = Array.from(docs.entries()).map(([key, d]) => ({ updateOne: { filter: { companyId: me.companyId, kind, key }, update: { $set: { domain: d.domain, name: d.name }, $setOnInsert: { companyId: me.companyId, kind, key, addedBy: me.name || me.email } }, upsert: true } }));
    const res = await Exclusion.bulkWrite(ops as Parameters<typeof Exclusion.bulkWrite>[0], { ordered: false });
    const label = { customer: "Active customers", existing: "Existing domains", opportunity: "Active Opportunities", dnc: "Do Not Contact", competitor: "Competitors", rejected: "Rejected companies" }[kind];
    await logActivity(me, "dnc", `${plural(docs.size)} added to ${label}`, Array.from(docs.values()).slice(0, 3).map((d) => d.domain || d.name).join(", "));
    return NextResponse.json({ ok: true, added: res.upsertedCount || 0, message: `${plural(res.upsertedCount || 0)} added to ${label}.${docs.size - (res.upsertedCount || 0) ? ` ${docs.size - (res.upsertedCount || 0)} were already there.` : ""}${noDomain ? ` ${noDomain} line${noDomain === 1 ? "" : "s"} without a domain skipped.` : ""}` });
  }

  if (action === "removeExclusion") {
    const id = String(body.id || "");
    const r = await Exclusion.deleteOne({ _id: id, companyId: me.companyId }).catch(() => ({ deletedCount: 0 }));
    return r.deletedCount ? NextResponse.json({ ok: true, message: "Removed from exclusions." }) : bad("Not found", 404);
  }

  if (action === "saveRule") {
    const field = String(body.field || ""), op = String(body.op || ""), value = String(body.value || "").trim().slice(0, 200);
    if (!(RULE_FIELDS as readonly string[]).includes(field) || !(RULE_OPS as readonly string[]).includes(op) || !value) return bad("Pick a field, a condition and a value.");
    const id = String(body.id || "") || `xr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await ExclusionRule.updateOne({ id, companyId: me.companyId }, { $set: { field, op, value, active: body.active !== false }, $setOnInsert: { id, companyId: me.companyId, createdBy: me.name || me.email } }, { upsert: true });
    return NextResponse.json({ ok: true, message: "Rule saved. New builds skip matching accounts." });
  }

  if (action === "deleteRule") {
    await ExclusionRule.deleteOne({ id: String(body.id || ""), companyId: me.companyId });
    return NextResponse.json({ ok: true, message: "Rule deleted." });
  }

  if (action === "saveProfile") {
    const p = (body.profile || {}) as Record<string, unknown>;
    const name = String(p.name || "").trim().slice(0, 120);
    if (!name) return bad("Give the profile a name.");
    const industries = strList(p.industries);
    const { locations, excludeLocations } = splitLocations({ locations: strList(p.locations), excludeLocations: strList(p.excludeLocations), locationMode: p.locationMode });
    if (industries.length === 0) return bad("Pick at least one industry.");
    if (locations.length === 0 && excludeLocations.length === 0) return bad("Pick at least one location.");
    const bm = String(p.businessModel || "");
    const doc = {
      name,
      description: String(p.description || "").slice(0, 2000),
      industries, locations, excludeLocations, locationMode: "include", staffLocations: strList(p.staffLocations), excludeStaffLocations: strList(p.excludeStaffLocations), staffMinPct: staffMinPct(p.staffMinPct),
      sizeMin: numOrNull(p.sizeMin), sizeMax: numOrNull(p.sizeMax),
      revenueMin: numOrNull(p.revenueMin), revenueMax: numOrNull(p.revenueMax),
      technologies: strList(p.technologies),
      businessModel: businessModels(bm).join(","),
      storesMin: numOrNull(p.storesMin),
      storesMax: numOrNull(p.storesMax),
      rules: sanitizeRules(p.rules),
      titles: strList(p.titles, 25),
      customerProfile: String(p.customerProfile || "").slice(0, 2000),
      fundingStages: strList(p.fundingStages, 10),
      mauMin: numOrNull(p.mauMin),
      mauMax: numOrNull(p.mauMax),
      categories: strList(p.categories, 20),
    };
    if (doc.rules.length === 0) doc.rules = rulesFromBasics(doc as unknown as IcpBasics);
    const id = String(p.id || "");
    let saved: ProfileDoc | null;
    if (id) {
      saved = await IcpProfile.findOneAndUpdate({ id, companyId: me.companyId }, { $set: doc }, { new: true }).lean<ProfileDoc | null>();
      if (!saved) return bad("Profile not found", 404);
      await logActivity(me, "icp", `Target Profile updated: ${name}`, `${doc.rules.length} qualification rules`);
    } else {
      const newId = `icp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await IcpProfile.create({ ...doc, id: newId, companyId: me.companyId, status: "active", createdBy: me.email, createdByName: me.name });
      saved = await IcpProfile.findOne({ id: newId }).lean<ProfileDoc | null>();
      await logActivity(me, "icp", `Target Profile created: ${name}`, `${industries.join(", ")} · ${locations.join(", ")}`);
    }
    if (!saved) return bad("Could not save the profile", 500);
    let counts = null;
    if (body.generate) {
      counts = await generateForProfile(me, saved);
      await logActivity(me, "generate", `Accounts generated for ${name}`, `${plural(counts.analysed)} analysed · ${counts.relevant.toLocaleString()} relevant · ${counts.review.toLocaleString()} need review`);
    }
    return NextResponse.json({ ok: true, profile: toProfileDto(saved), counts });
  }

  if (action === "generate") {
    const p = await IcpProfile.findOne({ id: String(body.id || ""), companyId: me.companyId }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    const counts = await generateForProfile(me, p);
    await logActivity(me, "generate", `Accounts regenerated for ${p.name}`, `${plural(counts.analysed)} analysed · ${counts.relevant.toLocaleString()} relevant`);
    return NextResponse.json({ ok: true, counts });
  }

  if (action === "rescore") {
    const profiles = await rescoreActiveProfiles(me);
    return NextResponse.json({ ok: true, profiles });
  }

  if (action === "profileStatus") {
    const status = body.status === "paused" ? "paused" : "active";
    const r = await IcpProfile.findOneAndUpdate({ id: String(body.id || ""), companyId: me.companyId }, { $set: { status } }, { new: true }).lean<ProfileDoc | null>();
    if (!r) return bad("Profile not found", 404);
    await logActivity(me, "icp", `Target Profile ${status === "paused" ? "paused" : "activated"}: ${r.name}`);
    return NextResponse.json({ ok: true });
  }

  if (action === "deleteProfile") {
    const p = await IcpProfile.findOne({ id: String(body.id || ""), companyId: me.companyId }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    if (!me.head && p.createdBy && p.createdBy !== me.email) return bad("Only the person who created this profile or an admin can delete it.", 403);
    await IcpProfile.deleteOne({ id: p.id });
    const removed = await TalAccount.deleteMany({ companyId: me.companyId, profileId: p.id, state: "candidate" });
    await logActivity(me, "icp", `Target Profile deleted: ${p.name}`, `${plural(removed.deletedCount || 0, "unreviewed account")} removed; Target List kept`);
    return NextResponse.json({ ok: true });
  }

  if (action === "setState") {
    const state = String(body.state || "") as TalState;
    if (!(["candidate", "active", "rejected", "archived"] as TalState[]).includes(state)) return bad("Unknown state");
    if (n === 0) return bad("Choose at least one account.");
    const r = await setState(me, items, state, String(body.note || "").slice(0, 200));
    if ("error" in r) return bad(r.error as string, 409);
    const verb = state === "active" ? "added to Target List" : state === "rejected" ? "rejected" : state === "archived" ? "archived" : "removed from Target List";
    const kind = state === "active" ? "tal_add" : state === "rejected" ? "reject" : state === "archived" ? "archive" : "tal_remove";
    const names = items.slice(0, 3).map((i) => i.domain).join(", ");
    await logActivity(me, kind, `${plural(n)} ${verb}`, `${names}${n > 3 ? ` and ${n - 3} more` : ""}${body.note ? ` · ${String(body.note).slice(0, 80)}` : ""}`, r.moved || 0);
    return NextResponse.json({ ok: true, changed: r.changed, message: `${plural(n)} ${verb}.` });
  }

  if (action === "priority") {
    const priority = String(body.priority || "") as TalPriority;
    if (!["high", "medium", "low"].includes(priority)) return bad("Unknown priority");
    await TalAccount.updateMany({ companyId: me.companyId, $or: items.map((i) => ({ projectId: i.projectId, domain: i.domain })) }, { $set: { priority } });
    return NextResponse.json({ ok: true, message: `Priority set to ${priority} for ${plural(n)}.` });
  }

  if (action === "moveProfile") {
    const p = await IcpProfile.findOne({ id: String(body.profileId || ""), companyId: me.companyId }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    const universe = await loadUniverse(me);
    let moved = 0;
    for (const i of items) {
      const u = universe.get(keyOf(i.projectId, i.domain));
      if (!u) continue;
      const fit = scoreAccount((p.rules || []) as IcpRule[], u.facts);
      await TalAccount.updateOne(
        { companyId: me.companyId, projectId: i.projectId, domain: i.domain },
        { $set: { name: u.row.name, profileId: p.id, score: fit.score, confidence: fit.confidence, status: fit.status, outcomes: fit.outcomes, missing: fit.missing, scoredAt: new Date() }, $setOnInsert: { state: "candidate", source: "manual", priority: priorityFor(fit.score) } },
        { upsert: true },
      );
      moved += 1;
    }
    await logActivity(me, "icp", `${plural(moved)} moved to ${p.name}`, "Re-scored against the new profile");
    return NextResponse.json({ ok: true, message: `${plural(moved)} moved to ${p.name} and re-scored.` });
  }

  if (action === "addToTal") {
    if (n === 0) return bad("Choose at least one account.");
    const profileId = String(body.profileId || "");
    const p = profileId ? await IcpProfile.findOne({ id: profileId, companyId: me.companyId }).lean<ProfileDoc | null>() : null;
    const universe = await loadUniverse(me, !!body.fresh);
    const found = items.filter((i) => universe.has(keyOf(i.projectId, i.domain)));
    if (found.length === 0) return bad("Those accounts are not in your database yet.");
    for (const i of found) {
      const u = universe.get(keyOf(i.projectId, i.domain))!;
      const fit = p ? scoreAccount((p.rules || []) as IcpRule[], u.facts) : null;
      const set: Record<string, unknown> = { name: u.row.name };
      if (fit && p) Object.assign(set, { profileId: p.id, score: fit.score, confidence: fit.confidence, status: fit.status, outcomes: fit.outcomes, missing: fit.missing, scoredAt: new Date(), priority: priorityFor(fit.score) });
      await TalAccount.updateOne({ companyId: me.companyId, projectId: i.projectId, domain: i.domain }, { $set: set, $setOnInsert: { source: String(body.source || "search") === "manual" ? "manual" : "search", state: "candidate" } }, { upsert: true });
    }
    const r = await setState(me, found, "active");
    if ("error" in r) return bad(r.error as string, 409);
    await logActivity(me, "tal_add", `${plural(found.length)} added to Target List`, found.slice(0, 3).map((i) => i.domain).join(", ") + (found.length > 3 ? ` and ${found.length - 3} more` : ""), r.moved || 0);
    return NextResponse.json({ ok: true, message: `${plural(found.length)} added to your Target List.` });
  }

  if (action === "replace") {
    const count = Math.max(1, Math.min(n || Number(body.count) || 0, 1000));
    if (n === 0) return bad("Choose the Target List companies to replace.");
    const out = await setState(me, items, "archived", "Replaced");
    if ("error" in out) return bad(out.error as string, 409);
    const universe = await loadUniverse(me);
    const excluded = new Set(items.map((i) => keyOf(i.projectId, i.domain)));
    const pool = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "candidate", status: "relevant" })
      .sort({ score: -1 }).limit(count * 3).select("projectId domain").lean<Item[]>();
    const picks = pool.filter((x) => !excluded.has(keyOf(x.projectId, x.domain)) && universe.has(keyOf(x.projectId, x.domain))).slice(0, count);
    const inn = picks.length ? await setState(me, picks, "active") : { moved: 0 };
    await logActivity(me, "tal_add", `${plural(n)} replaced in Target List`, `${plural(picks.length, "top relevant account")} added in their place`, (out.moved || 0) + ("moved" in inn ? inn.moved || 0 : 0));
    return NextResponse.json({ ok: true, message: picks.length ? `Replaced ${plural(n)} with ${plural(picks.length, "top account")}.` : `Removed ${plural(n)}. No relevant accounts were left to add.` });
  }

  if (action === "dnc") {
    if (n === 0) return bad("Choose at least one account.");
    const byProject = new Map<string, string[]>();
    for (const i of items) byProject.set(i.projectId, [...(byProject.get(i.projectId) || []), i.domain]);
    for (const [projectId, domains] of byProject) await addDomainsToDnc(projectId, domains, me.email);
    const dn = await setState(me, items, "archived", "Do not contact");
    invalidateSdrBook(me);
    await logActivity(me, "dnc", `${plural(n)} added to DNC`, items.slice(0, 3).map((i) => i.domain).join(", "), "moved" in dn ? dn.moved || 0 : 0);
    return NextResponse.json({ ok: true, message: `${plural(n)} added to Do Not Contact.` });
  }

  if (action === "assign") {
    if (!me.head) return bad("Only an admin can assign accounts.", 403);
    if (n === 0) return bad("Choose at least one account.");
    const { owners } = await companyOwners(me);
    const mode = body.mode === "distribute" ? "distribute" : "one";
    const pickEmails = (Array.isArray(body.sdrs) ? (body.sdrs as unknown[]).map((x) => String(x).toLowerCase()) : []).filter((e) => owners.some((o) => o.email === e));
    const target = String(body.sdr || "").toLowerCase();
    if (mode === "one" && target !== "unassigned" && !owners.some((o) => o.email === target)) return bad("Choose a member.");
    const pool = mode === "distribute" ? (pickEmails.length ? owners.filter((o) => pickEmails.includes(o.email)) : owners) : [];
    if (mode === "distribute" && pool.length === 0) return bad("There are no members on your team yet. Invite them from Team Settings.");
    const follow = body.stakeholders !== false;
    const plan: Array<{ item: Item; owner: { email: string; name: string } | null }> = [];
    if (mode === "one") {
      const o = target === "unassigned" ? null : owners.find((x) => x.email === target)!;
      for (const it of items) plan.push({ item: it, owner: o });
    } else {
      const load = new Map(pool.map((o) => [o.email, 0]));
      if (body.strategy === "balance") {
        const counts = await TalAccount.aggregate<{ _id: string; n: number }>([{ $match: { companyId: me.companyId, state: "active", ownerEmail: { $in: pool.map((o) => o.email) } } }, { $group: { _id: "$ownerEmail", n: { $sum: 1 } } }]);
        for (const c of counts) load.set(c._id, c.n);
      }
      for (const it of items) {
        const next = pool.reduce((a, b) => ((load.get(a.email) || 0) <= (load.get(b.email) || 0) ? a : b));
        load.set(next.email, (load.get(next.email) || 0) + 1);
        plan.push({ item: it, owner: next });
      }
    }
    const now = new Date();
    await TalAccount.bulkWrite(plan.map(({ item, owner }) => ({
      updateOne: {
        filter: { companyId: me.companyId, projectId: item.projectId, domain: item.domain },
        update: { $set: { ownerEmail: owner?.email || "", ownerName: owner?.name || "", ownerCleared: !owner, stakeholdersFollow: follow, assignedAt: now }, $setOnInsert: { name: item.name || item.domain, source: "manual" } },
        upsert: !!owner,
      },
    })) as Parameters<typeof TalAccount.bulkWrite>[0], { ordered: false });
    const per = new Map<string, number>();
    for (const p of plan) if (p.owner) per.set(p.owner.email, (per.get(p.owner.email) || 0) + 1);
    if (body.notify !== false) {
      for (const [email, count] of per) {
        await Notification.create({
          forRole: "pod", forPodId: "__assigned__", forUserEmail: email, kind: "tal_assign",
          message: DATA_BUILDING_ONLY ? `${me.name} assigned you ${plural(count)}.` : `${me.name} assigned you ${plural(count)} in the Target List.`, actionLabel: DATA_BUILDING_ONLY ? "Open Home" : "Open Target List", actionUrl: DATA_BUILDING_ONLY ? "/" : "/data-building?tab=tal&mine=1",
        }).catch(() => null);
      }
    }
    const who = Array.from(per.entries()).map(([e, c]) => `${owners.find((o) => o.email === e)?.name || e} (${c})`).join(", ");
    await logActivity(me, "assign", `${plural(n)} assigned`, who || "Marked unassigned");
    return NextResponse.json({ ok: true, message: who ? `Assigned ${plural(n)}: ${who}.` : `${plural(n)} marked unassigned.` });
  }

  if (action === "export") {
    const profiles = await IcpProfile.find({ companyId: me.companyId }).select("id name").lean<Array<{ id: string; name: string }>>();
    const scope2 = await talScope(me0);
    const universe = await loadUniverse(me, false, { only: (p, d) => inScope(scope2, p, d) });
    const tal = await buildTal(me, universe, new Map(profiles.map((p) => [p.id, p.name])));
    const mode = String(body.scope || "filtered");
    let rows = tal.rows;
    if (mode === "filtered") rows = sortTal(filterTal(rows, (body.filters || {}) as TalFilters), String((body.filters as TalFilters | undefined)?.sort || "-score"));
    if (mode === "selected") { const keys = new Set(items.map((i) => keyOf(i.projectId, i.domain))); rows = rows.filter((r) => keys.has(keyOf(r.projectId, r.domain))); }
    if (rows.length === 0) return bad("There are no accounts to export.");
    const include = (body.include || {}) as Record<string, boolean>;
    const withPeople = !!(include.stakeholders || include.emails || include.phones);
    const peopleOf = (r: { projectId: string; domain: string }) => (withPeople ? tal.leadsByKey.get(keyOf(r.projectId, r.domain)) || [] : []);
    const paid = await chargeExport(me.companyId, me.email, rows.map((r) => ({ domain: r.domain, company: r.name, leads: peopleOf(r).map((l) => ({ linkedin: l.linkedin, name: l.name, domain: l.accountDomain, company: l.accountName, email: l.email, phone: l.phone })) })), { partial: body.partial === true, confirmed: body.confirmed === true, withLeads: withPeople, source: "Target List" });
    if (paid.denied) return paid.denied;
    const leadsByKey = new Map(tal.leadsByKey);
    if (withPeople) rows.forEach((r, i) => leadsByKey.set(keyOf(r.projectId, r.domain), peopleOf(r).filter((_, j) => paid.keepLead[i][j])));
    rows = rows.filter((_, i) => paid.keepAccount[i]);
    const sheetRows = rows.flatMap((t) => {
      const u = universe.get(keyOf(t.projectId, t.domain));
      if (!u) return [];
      const r: TalDoc = {
        companyId: me.companyId, projectId: t.projectId, domain: t.domain, name: t.name, profileId: t.profileId, score: t.score,
        confidence: (t.confidence || undefined) as TalDoc["confidence"], status: (t.status || undefined) as TalDoc["status"], priority: (t.priority || undefined) as TalDoc["priority"],
        missing: t.missing, state: "active", addedToTalAt: t.addedAt ? new Date(t.addedAt) : null, ownerName: t.ownerName,
      };
      return [{ u, r, leads: withPeople ? leadsByKey.get(keyOf(t.projectId, t.domain)) || [] : [], reason: t.reason || "", owner: t.ownerName, contactable: t.contactable }];
    });
    const sheet = await accountsSheet(me, sheetRows, new Map(profiles.map((p) => [p.id, p.name])), withPeople);
    const file = exportFile(sheet.head, sheet.body, body.format === "xlsx" ? "xlsx" : "csv", "active-tal", "Target List");
    return new NextResponse(file.body as BodyInit, { headers: { "Content-Type": file.type, "Content-Disposition": `attachment; filename="${file.name}"`, "X-Export-Count": String(rows.length), "X-Export-Total": String(paid.keepAccount.length) } });
  }

  if (action === "exportLeads") {
    const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map((x) => String(x || "")).filter(Boolean).slice(0, 20000));
    if (ids.size === 0) return bad("Select leads to export.");
    const book = await loadLeadBook(me, false, true);
    const rows = book.rows.filter((l) => ids.has(`${l.projectId}:${l.id}`));
    const recs = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, domain: { $in: Array.from(new Set(rows.map((l) => l.accountDomain))) } }).select("projectId domain state score status").lean<LeadRec[]>();
    const recBy = new Map(recs.map((r) => [keyOf(r.projectId, r.domain), r]));
    const scopeL = await talScope(me0);
    const uni = await loadUniverse(me, false, { only: (p, d) => inScope(scopeL, p, d), stale: true });
    return leadsExportCsv(me, rows, {
      inTal: (l) => recBy.get(keyOf(l.projectId, l.accountDomain))?.state === "active",
      accountOf: (l) => uni.get(keyOf(l.projectId, l.accountDomain)),
      recOf: (l) => recBy.get(keyOf(l.projectId, l.accountDomain)),
    }, body.partial === true, "leads-selected.csv");
  }

  if (action === "exportAccounts") {
    if (n === 0) return bad("Select accounts to export.");
    const scope2 = await talScope(me0);
    const universe = await loadUniverse(me, false, { only: (p, d) => inScope(scope2, p, d) });
    const recs = await TalAccount.find({ companyId: me.companyId, $or: items.map((i) => ({ projectId: i.projectId, domain: i.domain })) }).lean<TalDoc[]>();
    const rows: Array<{ u: UniverseEntry; r: TalDoc }> = [];
    for (const r of recs) { const u = universe.get(keyOf(r.projectId, r.domain)); if (u) rows.push({ u, r }); }
    const profiles = await IcpProfile.find({ companyId: me.companyId }).select("id name").lean<Array<{ id: string; name: string }>>();
    const order = new Map(items.map((i, n) => [keyOf(i.projectId, i.domain), n]));
    rows.sort((a, b) => (order.get(a.u.key) ?? 0) - (order.get(b.u.key) ?? 0));
    return accountsExport(me, rows, new Map(profiles.map((p) => [p.id, p.name])), { withLeads: body.withLeads === true, partial: body.partial === true, confirmed: body.confirmed === true, fileName: "accounts-selected.csv" });
  }

  if (action === "logUpload") {
    await logActivity(me, "upload", "Sheet upload completed", String(body.detail || "").slice(0, 300));
    const profiles = await rescoreActiveProfiles(me).catch(() => 0);
    return NextResponse.json({ ok: true, profiles });
  }

  if (action === "logEnrich") {
    await logActivity(me, "enrich", "AI scoring completed", String(body.detail || "").slice(0, 300));
    return NextResponse.json({ ok: true });
  }

  return bad("Unknown action");
}
