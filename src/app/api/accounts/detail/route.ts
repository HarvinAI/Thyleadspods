import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import { masterCompanies } from "@/lib/models/master-company";
import { harvestDbConfigured } from "@/lib/harvest-db";
import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountNews from "@/lib/models/account-news";
import AccountNote from "@/lib/models/account-note";
import ClientCampaign from "@/lib/models/client-campaign";
import ClientDetail from "@/lib/models/client-detail";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { canActOnProject } from "@/lib/meeting-scope";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { accountDemoScore, isMeaningfulValue } from "@/lib/account-score";
import { ensureProjectAccounts } from "@/lib/accounts-collection";
import { isDemoProject, demoAccountsList, demoNewsForDomain, demoAccountCampaigns } from "@/lib/thyleads/demo-data";
import { normalizeDomain } from "@/lib/accounts-domain";
import { mergeSamePeople } from "@/lib/enterprise/merge-people";
import { BuildAccount, BuildRun } from "@/lib/models/build-run";
import TalAccount from "@/lib/models/tal-account";
import Watchlist from "@/lib/models/watchlist";
import { runOnce, isRunning } from "@/lib/background-sync";
import { getScanDb, normalizeScanDomain, scanSingleUrl } from "@/lib/techscan";
import { techIconUrl } from "@/lib/techscan/tech-icons";
import { solrCompaniesByDomain, solrConfigured, solrFactsByDomain, type DomainFacts } from "@/lib/search/solr";
import { loadMasterLeadsCache, syncMasterLeads, masterLeadsSyncKey } from "@/lib/thyleads/master-leads-sync";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type ColumnConfig = { key: string; label: string };
type LeadRef = { id: string; name: string; title: string; email?: string };
type AccountLead = { id: string; name: string; email: string; title: string; status: string; campaigns: string[] };
type AccountCampaign = { id: string; name: string; status: string; leadCount: number };
type NewsItem = { title: string; url: string; source: string; snippet: string; publishedAt: string; category: string; score: number };

function detectKeys(columns: ColumnConfig[], extras: Record<string, string>) {
  const keys = new Set<string>([...columns.map((c) => c.key), ...Object.keys(extras || {})]);
  const labels = new Map<string, string>(columns.map((c) => [c.key, c.label]));
  const find = (patterns: RegExp[]): string | undefined => {
    for (const k of keys) {
      const label = labels.get(k) || "";
      for (const p of patterns) if (p.test(k) || p.test(label)) return k;
    }
    return undefined;
  };
  return {
    finalScore: find([/^final.?score$/i, /^total.?score$/i, /^score$/i]),
    fit: find([/^fit.?score$/i, /icp.?fit/i, /^fit$/i]),
    intent: find([/intent.?score/i, /^intent$/i]),
    whyNow: find([/why.?new.?score/i, /why.?new/i, /freshness/i]),
    reach: find([/reach.?score/i, /reach(?:ability)?/i]),
    industry: find([/industry/i, /sector/i, /vertical/i, /^category/i]),
    employees: find([/employees?$/i, /headcount/i, /^size$/i, /company.?size/i, /employee.?size/i, /staff/i]),
    location: find([/location/i, /^city$/i, /country/i, /^geo$/i, /geography/i, /region/i]),
    founded: find([/founded/i, /year.?founded/i, /established/i]),
    ownership: find([/ownership/i, /^public|private$/i, /ownership.?type/i]),
    owner: find([/account.?owner/i, /^owner$/i, /^rep$/i, /assigned.?to/i]),
    enrichSource: find([/enrich.*source/i, /data.?source/i, /^source$/i]),
    revenue: find([/revenue/i, /^arr$/i, /turnover/i]),
    mau: find([/\bmau\b/i, /monthly.?active/i, /active.?users/i, /website.?traffic/i, /monthly.?(website.?)?visits/i]),
    category: find([/^category$/i]),
    subCategory: find([/sub.?categor/i]),
  };
}

function parseScore(raw: string | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function bandLabel(score: number | null): string {
  if (score == null) return "Unscored";
  if (score >= 80) return "High Priority";
  if (score >= 60) return "Good Fit";
  if (score >= 40) return "Needs Attention";
  return "Low Priority";
}

type DetailPayload = {
  domain: string;
  company: string;
  tags: string[];
  addedOn: string | null;
  leadCount: number;
  profile: { industry: string; employees: string; location: string; founded: string; ownership: string; owner: string; enrichSource: string; revenue?: string };
  editKeys?: Record<string, string>;
  pushTargets?: Array<{ localId: string; smartleadId: string; name: string; status: string }>;
  scores: { final: number | null; fit: number | null; intent: number | null; whyNow: number | null; reach: number | null; band: string; isDemo: boolean };
  scoreSource?: { kind: string; label: string };
  scoresByList?: Array<{ listId: string; list: string; score: number; reason: string }>;
  scoreReasons: Array<{ label: string; detail: string }>;
  leads: LeadRef[];
  accountLeads: AccountLead[];
  news: { items: NewsItem[]; fetchedAt: string | null };
  campaigns: AccountCampaign[];
  campaignsSyncing: boolean;
  notesCount: number;
  meetings: AccountMeeting[];
  technologies?: Array<{ name: string; category: string; icon: string }>;
  techSource?: string;
};

type AccountMeeting = {
  meetingId: string; month: string; meetingDate: string; meetingTime: string; geo: string;
  salesRep: string; accountManager: string; meetingStatus: string; meetingLink: string;
  contactName: string; contactTitle: string; contactEmail: string; contactNumber: string;
};

function buildDemoDetail(domain: string): DetailPayload | null {
  const demo = demoAccountsList() as { groups?: Array<{ company?: string; extras?: Record<string, string>; domains?: Array<{ domain: string; company?: string; extras?: Record<string, string>; leadList?: LeadRef[]; tags?: string[] }> }> };
  for (const g of demo.groups || []) {
    for (const d of (g.domains || [])) {
      if (d.domain !== domain) continue;
      const extras = { ...(g.extras || {}), ...(d.extras || {}) };
      const leads = d.leadList || [];
      const final = accountDemoScore({ mau: extras.mau, category: extras.category, subCategory: extras.sub_category, leadCount: leads.length });
      const reasons: Array<{ label: string; detail: string }> = [];
      if (Number(String(extras.mau || "").replace(/[^0-9.]/g, "")) > 0) reasons.push({ label: "High website traffic", detail: `${extras.mau} monthly website visits` });
      if (leads.length > 0) reasons.push({ label: "Contacts mapped", detail: `${leads.length} decision-makers identified` });
      if (isMeaningfulValue(extras.category)) reasons.push({ label: "Clear category fit", detail: extras.category });
      if (isMeaningfulValue(extras.sub_category)) reasons.push({ label: "Sub-segment match", detail: extras.sub_category });
      return {
        domain,
        company: d.company || g.company || domain,
        tags: d.tags || [],
        addedOn: null,
        leadCount: leads.length,
        profile: { industry: extras.category || "", employees: extras.employee_size || "", location: extras.geography || "", founded: "", ownership: "", owner: "", enrichSource: "" },
        scores: { final, fit: null, intent: null, whyNow: null, reach: null, band: bandLabel(final), isDemo: true },
        scoreReasons: reasons,
        leads,
        accountLeads: leads.map((l) => ({ id: l.id, name: l.name, email: "", title: l.title, status: "", campaigns: [] })),
        news: { items: demoNewsForDomain(domain, d.company || g.company || domain), fetchedAt: new Date().toISOString() },
        campaigns: demoAccountCampaigns(domain),
        campaignsSyncing: false,
        notesCount: 0,
        meetings: [],
      };
    }
  }
  return null;
}

const textOf = (v: unknown) => { const t = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : ""; return t && t !== "Unknown" ? t : ""; };

async function capturedFacts(projectId: string, domain: string): Promise<Record<string, unknown> | null> {
  const p = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
  if (!p?.companyId) return null;
  const lists = await Watchlist.find({ companyId: p.companyId, "captured.key": domain }).select("captured").lean<Array<{ captured?: Array<{ key?: string; data?: Record<string, unknown> }> }>>();
  const out: Record<string, unknown> = {};
  for (const w of lists) for (const c of w.captured || []) if (c.key === domain) for (const [k, v] of Object.entries(c.data || {})) if (out[k] == null || out[k] === "") out[k] = v;
  return Object.keys(out).length ? out : null;
}

function capturedExtras(cap: Record<string, unknown> | null): Record<string, string> {
  if (!cap) return {};
  const out: Record<string, string> = {};
  const pairs: Array<[string, unknown]> = [
    ["Industry", [textOf(cap.category), textOf(cap.subCategory)].filter(Boolean).join(" / ")], ["Location", cap.region],
    ["Business Model", cap.businessModel], ["Known For", cap.knownFor], ["App Presence", cap.appPresence], ["Offline Stores", cap.offlineStores],
    ["Technologies", Array.isArray(cap.tech) ? (cap.tech as unknown[]).map(textOf).filter(Boolean).join(", ") : ""],
  ];
  for (const [k, v] of pairs) { const t = textOf(v); if (t) out[k] = t; }
  return out;
}

type HarvestCompany = {
  name?: string; industry?: string; size?: string; employeesOnLinkedin?: number | null; foundedYear?: number | null;
  type?: string; revenueRange?: string; hq?: { city?: string; countryName?: string };
};

// The company's record in the Harvest DB (master_companies), read directly so the page still fills when Solr is behind or off.
async function harvestCompany(d: string): Promise<HarvestCompany | null> {
  if (!harvestDbConfigured()) return null;
  const MC = await masterCompanies();
  return MC.findOne({ domain: d }).sort({ employeesOnLinkedin: -1 })
    .select("name industry size employeesOnLinkedin foundedYear type revenueRange hq.city hq.countryName")
    .lean<HarvestCompany | null>();
}

async function databaseAccount(domain: string, name: string, projectId: string) {
  const d = normalizeDomain(domain);
  if (!d) return null;
  const [solr, factsMap, cap, mc] = await Promise.all([
    solrConfigured() ? solrCompaniesByDomain([d]).catch(() => []) : Promise.resolve([]),
    solrConfigured() ? solrFactsByDomain([d]).catch(() => new Map<string, DomainFacts>()) : Promise.resolve(new Map<string, DomainFacts>()),
    capturedFacts(projectId, d).catch(() => null),
    harvestCompany(d).catch(() => null),
  ]);
  const c = solr[0];
  const facts = factsMap.get(d);
  const extras: Record<string, string> = {};
  const fromCap = capturedExtras(cap);
  const industry = c?.industry || facts?.industry || mc?.industry || fromCap.Industry || "";
  const employees = c?.employees || facts?.employees || mc?.employeesOnLinkedin || 0;
  const location = [facts?.city, c?.country || facts?.hq].filter(Boolean).join(", ")
    || [mc?.hq?.city, mc?.hq?.countryName].filter(Boolean).join(", ") || fromCap.Location || "";
  if (industry) extras.Industry = industry;
  if (employees) extras.Employees = employees.toLocaleString("en-US");
  else if (c?.size || mc?.size) extras.Employees = c?.size || mc?.size || "";
  if (location) extras.Location = location;
  if (c?.revenue || facts?.revenue || mc?.revenueRange) extras["Annual Revenue"] = c?.revenue || facts?.revenue || mc?.revenueRange || "";
  if (mc?.foundedYear) extras.Founded = String(mc.foundedYear);
  if (mc?.type) extras.Ownership = mc.type;
  for (const [k, v] of Object.entries(fromCap)) if (!extras[k]) extras[k] = v;
  extras["Data Source"] = "Harvin database";
  return { domain: d, company: c?.name || mc?.name || textOf(cap?.name) || name.trim() || d, tags: [], leadCount: 0, leadList: [], score: null, extras };
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const domain = (req.nextUrl.searchParams.get("domain") || "").trim().toLowerCase();
  if (!projectId || !domain) return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    if (!(await clientOwnsProject(actor, projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else if (!isDemoProject(projectId) && !(await canActOnProject(actor, role, projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (isDemoProject(projectId)) {
    const demo = buildDemoDetail(domain);
    if (!demo) return NextResponse.json({ error: "account not found" }, { status: 404 });
    return NextResponse.json(demo);
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  await ensureProjectAccounts(projectId);

  const [saved, sheet] = await Promise.all([
    ProjectAccount.findOne({ projectId, domain }).lean<{
      domain: string; company?: string; tags?: string[]; leadCount?: number; leadList?: LeadRef[];
      score?: number | null; addedOn?: string; extras?: Record<string, string>; createdAt?: Date;
    }>(),
    AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: ColumnConfig[] }>(),
  ]);
  let account = saved;
  if (!account) {
    const wantList = (req.nextUrl.searchParams.get("list") || "").trim();
    const fromBuild = await BuildAccount.findOne({ projectId, domain: normalizeDomain(domain), ...(wantList ? { runId: wantList } : {}) }).sort({ updatedAt: -1 })
      .select("domain name input.company_name score createdAt").lean<{ domain: string; name?: string; input?: { company_name?: string }; score?: number | null; createdAt?: Date } | null>().catch(() => null)
      || (wantList ? await BuildAccount.findOne({ projectId, domain: normalizeDomain(domain) }).sort({ updatedAt: -1 }).select("domain name input.company_name score createdAt").lean<{ domain: string; name?: string; input?: { company_name?: string }; score?: number | null; createdAt?: Date } | null>().catch(() => null) : null);
    if (fromBuild) account = { domain: fromBuild.domain, company: fromBuild.name || fromBuild.input?.company_name || fromBuild.domain, tags: [], leadCount: 0, leadList: [], score: typeof fromBuild.score === "number" ? fromBuild.score : null, extras: {}, createdAt: fromBuild.createdAt };
  }
  if (!account && req.nextUrl.searchParams.get("db") === "1") account = await databaseAccount(domain, req.nextUrl.searchParams.get("name") || "", projectId);
  if (!account) return NextResponse.json({ error: "account not found" }, { status: 404 });

  const extras: Record<string, string> = { ...(account.extras || {}) };
  const columns = sheet?.columns || [];
  let keys = detectKeys(columns, extras);
  const missing = (k: string | undefined) => !k || !String(extras[k] ?? "").trim();
  if (missing(keys.industry) || missing(keys.location)) {
    const fromCap = capturedExtras(await capturedFacts(projectId, normalizeDomain(domain)).catch(() => null));
    for (const [k, v] of Object.entries(fromCap)) {
      if (k === "Industry" && !missing(keys.industry)) continue;
      if (k === "Location" && !missing(keys.location)) continue;
      if (k === "Industry" && keys.industry) { extras[keys.industry] = v; continue; }
      if (k === "Location" && keys.location) { extras[keys.location] = v; continue; }
      if (!String(extras[k] ?? "").trim()) extras[k] = v;
    }
    keys = detectKeys(columns, extras);
  }
  const leads = Array.isArray(account.leadList) ? account.leadList : [];

  const isDemo = !keys.finalScore;
  const listId = (req.nextUrl.searchParams.get("list") || "").trim();
  const [fromList, tal, listRows] = await Promise.all([
    listId ? BuildRun.findOne({ id: listId, projectId }).select("id name scoring").lean<{ id: string; name?: string; scoring?: boolean } | null>() : Promise.resolve(null),
    TalAccount.findOne({ projectId, domain }).select("score outcomes").lean<{ score?: number | null; outcomes?: Array<{ detail?: string }> } | null>(),
    BuildRun.find({ projectId }).select("id name createdAt").lean<Array<{ id: string; name?: string; createdAt?: Date }>>()
      .then(async (runs) => ({ runs, rows: runs.length ? await BuildAccount.find({ runId: { $in: runs.map((r) => r.id) }, domain, score: { $ne: null } }).select("runId score reason").lean<Array<{ runId: string; score: number; reason?: string }>>() : [] })),
  ]);
  const listNames = new Map(listRows.runs.map((r) => [r.id, { name: r.name || "List", at: r.createdAt ? new Date(r.createdAt).getTime() : 0 }]));
  const scoresByList = listRows.rows.filter((r) => listNames.has(r.runId)).map((r) => ({ listId: r.runId, list: listNames.get(r.runId)!.name, score: Math.round(r.score), reason: r.reason || "", at: listNames.get(r.runId)!.at }))
    .sort((a, b) => b.at - a.at).map(({ at, ...rest }) => { void at; return rest; });
  const ownList = fromList ? scoresByList.find((r) => r.listId === fromList.id) || null : null;
  const talScore = typeof tal?.score === "number" && tal.score > 0 ? Math.round(tal.score) : null;
  const scoreSource = ownList ? { kind: "list", label: ownList.list } : fromList && fromList.scoring === false ? { kind: "unscored", label: fromList.name || "" } : talScore != null ? { kind: "target", label: "Target List" } : { kind: "account", label: "" };
  const final = ownList ? ownList.score : scoreSource.kind === "unscored" ? null : talScore ?? account.score ?? null;
  const pickedReason = ownList ? ownList.reason : scoreSource.kind === "target" ? (tal?.outcomes || []).map((o) => o.detail || "").find(Boolean) || "" : "";
  const sub = (k?: string) => (k ? parseScore(extras[k]) : null);

  const scoreReasons: Array<{ label: string; detail: string }> = [];
  if (isDemo) {
    if (parseScore(keys.mau ? extras[keys.mau] : undefined)) scoreReasons.push({ label: "High website traffic", detail: `${extras[keys.mau!]} monthly website visits` });
    if (leads.length > 0) scoreReasons.push({ label: "Contacts mapped", detail: "" });
    if (keys.category && isMeaningfulValue(extras[keys.category])) scoreReasons.push({ label: "Clear category fit", detail: extras[keys.category] });
    if (keys.subCategory && isMeaningfulValue(extras[keys.subCategory])) scoreReasons.push({ label: "Sub-segment match", detail: extras[keys.subCategory] });
  }

  const [news, clientCampaigns, notesCount] = await Promise.all([
    AccountNews.findOne({ projectId, domain }).select("items fetchedAt").lean<{ items?: NewsItem[]; fetchedAt?: Date }>(),
    ClientCampaign.find({ projectId, archived: { $ne: true } }).select("id name status smartleadCampaignId activeProvider").sort({ createdAt: -1 }).lean<Array<{ id: string; name: string; status: string; smartleadCampaignId?: number | null; activeProvider?: string }>>(),
    AccountNote.countDocuments({ projectId, domain }),
  ]);

  const accountRoot = normalizeDomain(account.domain);
  let accountCampaigns: AccountCampaign[] = [];
  let campaignLeads: AccountLead[] = [];
  let campaignsSyncing = false;

  if (process.env.SMARTLEAD_API_KEY) {
    const ml = await loadMasterLeadsCache(projectId);
    const syncKey = masterLeadsSyncKey(projectId);
    runOnce(syncKey, 10 * 60_000, () => syncMasterLeads(projectId));
    campaignsSyncing = isRunning(syncKey) && !ml;

    if (ml) {
      const metaById = new Map(ml.campaigns.map((c) => [c.id, c]));
      const leadCountByCampaign = new Map<number, number>();
      const campaignIdSet = new Set<number>();
      const matched = (ml.leads || []).filter((l) => normalizeDomain(l.email.split("@")[1] || "") === accountRoot && accountRoot);
      campaignLeads = matched.map((l) => {
        const names: string[] = [];
        for (const cid of l.campaignIds) {
          campaignIdSet.add(cid);
          leadCountByCampaign.set(cid, (leadCountByCampaign.get(cid) || 0) + 1);
          names.push(metaById.get(cid)?.name || `Campaign ${cid}`);
        }
        return {
          id: l.email,
          name: `${l.firstName} ${l.lastName}`.trim() || l.email,
          email: l.email,
          title: l.jobTitle,
          status: l.status,
          campaigns: names,
        };
      });
      accountCampaigns = Array.from(campaignIdSet)
        .map((cid) => {
          const meta = metaById.get(cid);
          return { id: String(cid), name: meta?.name || `Campaign ${cid}`, status: (meta?.status || "").toLowerCase(), leadCount: leadCountByCampaign.get(cid) || 0 };
        })
        .sort((a, b) => b.leadCount - a.leadCount || a.name.localeCompare(b.name));
    }
  }

  const campaignByEmail = new Map(campaignLeads.filter((c) => c.email).map((c) => [c.email.toLowerCase(), c]));
  const campaignByName = new Map(campaignLeads.map((c) => [c.name.toLowerCase(), c]));
  let accountLeads: AccountLead[];
  if (leads.length > 0) {
    accountLeads = leads.map((sl) => {
      const email = (sl.email || "").toLowerCase();
      const cl = (email && campaignByEmail.get(email)) || campaignByName.get((sl.name || "").toLowerCase());
      return { id: sl.id, name: sl.name, email: sl.email || cl?.email || "", title: sl.title || cl?.title || "", status: cl?.status || "", campaigns: cl?.campaigns || [] };
    });
  } else {
    accountLeads = campaignLeads;
  }
  const mapped = scoreReasons.find((r) => r.label === "Contacts mapped");
  if (mapped) {
    const n = mergeSamePeople(accountLeads.length > leads.length ? accountLeads : leads).length;
    mapped.detail = `${n} decision-maker${n === 1 ? "" : "s"} identified`;
  }

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const companyNorm = norm(account.company || "");
  const meetingDocs = companyNorm.length >= 3
    ? await ClientDetail.find({ projectId })
        .select("meetingId month meetingDate meetingTime geo salesRep accountManager meetingStatus meetingLink companyName contactName contactTitle contactEmail contactNumber")
        .lean<Array<Record<string, unknown>>>()
    : [];
  const meetings: AccountMeeting[] = meetingDocs
    .filter((m) => {
      const c = norm(String(m.companyName || ""));
      if (!c) return false;
      return c === companyNorm || (companyNorm.length >= 4 && c.includes(companyNorm)) || (c.length >= 4 && companyNorm.includes(c));
    })
    .map((m) => ({
      meetingId: String(m.meetingId || ""), month: String(m.month || ""), meetingDate: String(m.meetingDate || ""), meetingTime: String(m.meetingTime || ""),
      geo: String(m.geo || ""), salesRep: String(m.salesRep || ""), accountManager: String(m.accountManager || ""), meetingStatus: String(m.meetingStatus || ""),
      meetingLink: String(m.meetingLink || ""), contactName: String(m.contactName || ""), contactTitle: String(m.contactTitle || ""), contactEmail: String(m.contactEmail || ""), contactNumber: String(m.contactNumber || ""),
    }))
    .sort((a, b) => (b.meetingDate || "").localeCompare(a.meetingDate || ""));

  const built = await BuildAccount.findOne({ projectId, domain: normalizeDomain(account.domain) }).sort({ updatedAt: -1 })
    .select("enriched estimated").lean<{ enriched?: Record<string, string>; estimated?: Record<string, string> } | null>().catch(() => null);
  const fromBuild = (k: string) => {
    const e = String(built?.enriched?.[k] || "").trim();
    if (e) return e;
    const est = String(built?.estimated?.[k] || "").trim();
    return est ? `${est} (est.)` : "";
  };
  const techDoc = await Promise.race([
    getScanDb().then((db) => db.collection("tech_cache").findOne({ domain: normalizeScanDomain(account.domain) })).catch(() => null),
    new Promise<null>((res) => setTimeout(() => res(null), 3000)),
  ]);
  const scanned = Array.isArray(techDoc?.technologies) ? (techDoc!.technologies as Array<{ name?: string; category?: string }>) : [];
  const techKey = Object.keys(extras).find((k) => /^(technologies|tech_stack|tech)$/i.test(k));
  const listed = String((techKey ? extras[techKey] : "") || built?.enriched?.technologies || built?.estimated?.technologies || "").split(/\s*,\s*/).filter(Boolean);
  const technologies = (scanned.length ? scanned.map((t) => ({ name: String(t.name || ""), category: String(t.category || "Other") })) : listed.map((name) => ({ name, category: "" })))
    .filter((t) => t.name).slice(0, 40).map((t) => ({ ...t, icon: techIconUrl(t.name) }));
  if (!scanned.length && account.domain) runOnce(`techscan:${normalizeScanDomain(account.domain)}`, 6 * 3_600_000, async () => { await scanSingleUrl(account.domain).catch(() => null); });
  const payload: DetailPayload = {
    domain: account.domain,
    company: account.company || account.domain,
    tags: account.tags || [],
    addedOn: account.addedOn || account.createdAt?.toISOString?.() || null,
    leadCount: account.leadCount ?? leads.length,
    profile: {
      industry: (keys.industry ? extras[keys.industry] : "") || fromBuild("industry") || fromBuild("category"),
      employees: (keys.employees ? extras[keys.employees] : "") || fromBuild("employee_count"),
      location: (keys.location ? extras[keys.location] : "") || fromBuild("location"),
      founded: (keys.founded ? extras[keys.founded] : "") || "",
      ownership: (keys.ownership ? extras[keys.ownership] : "") || "",
      owner: (keys.owner ? extras[keys.owner] : "") || "",
      enrichSource: (keys.enrichSource ? extras[keys.enrichSource] : "") || "",
      revenue: (keys.revenue ? extras[keys.revenue] : "") || "",
    },
    editKeys: {
      owner: keys.owner || "Account Owner",
      industry: keys.industry || "Industry",
      employees: keys.employees || "Employees",
      location: keys.location || "Location",
      revenue: keys.revenue || "Annual Revenue",
    },
    pushTargets: (clientCampaigns || []).map((c) => ({
      localId: c.id,
      smartleadId: c.smartleadCampaignId && c.activeProvider !== "instantly" ? String(c.smartleadCampaignId) : "",
      name: c.name,
      status: (c.status || "").toLowerCase(),
    })),
    scores: { final, fit: scoreSource.kind === "account" ? sub(keys.fit) : final, intent: sub(keys.intent), whyNow: sub(keys.whyNow), reach: sub(keys.reach), band: bandLabel(final), isDemo },
    scoreReasons: pickedReason ? [{ label: "Why it fits", detail: pickedReason }, ...scoreReasons.filter((r) => r.detail !== pickedReason)] : scoreReasons,
    scoreSource,
    scoresByList,
    leads,
    accountLeads,
    news: { items: (news?.items || []) as NewsItem[], fetchedAt: news?.fetchedAt?.toISOString?.() || null },
    campaigns: accountCampaigns,
    campaignsSyncing,
    notesCount,
    meetings,
    technologies,
    techSource: scanned.length ? "Harvin tech scan" : listed.length ? "From your data" : "",
  };

  return NextResponse.json(payload);
}
