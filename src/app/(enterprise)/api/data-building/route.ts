import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import IcpProfile from "@/lib/models/icp-profile";
import TalAccount from "@/lib/models/tal-account";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import ProjectAccount from "@/lib/models/project-account";
import { sdrIdentity, narrowToWorkspace, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { csvOf, countBy, invalidateSdrBook, loadLeadBook } from "@/lib/enterprise/sdr-book";
import { normalizeDomain } from "@/lib/accounts-domain";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { requiredFormatColumns } from "@/lib/lead-format-columns";
import {
  generateForProfile, keyOf, loadUniverse, logActivity, rescoreActiveProfiles, toProfileDto,
  type ProfileDoc, type TalDoc, type UniverseEntry,
} from "@/lib/enterprise/data-building";
import {
  ATTRIBUTE_ORDER, BUSINESS_MODELS, CONDITIONS_FOR, TAL_LIMIT, priorityFor, scoreAccount,
  type IcpRule, type TalPriority, type TalState,
} from "@/lib/enterprise/data-building-rules";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Item = { projectId: string; domain: string };

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function identity(actor: string, workspace = ""): Promise<SdrIdentity | null> {
  const me = await sdrIdentity(actor, { allowHead: true });
  if (!me || !me.companyId) return null;
  return workspace ? narrowToWorkspace(me, workspace) : me;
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
    out.push({ projectId, domain });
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

async function activeCount(me: SdrIdentity): Promise<number> {
  return TalAccount.countDocuments({ companyId: me.companyId, state: "active" });
}

async function summary(me: SdrIdentity, universe: Map<string, UniverseEntry>) {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [profiles, recs, companyActive] = await Promise.all([
    IcpProfile.find({ companyId: me.companyId }).select("id status").lean<Array<{ id: string; status?: string }>>(),
    TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds } }).select("projectId domain status state createdAt").lean<TalDoc[]>(),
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

async function formatColumnsFor(me: SdrIdentity): Promise<FormatCol[]> {
  const out: FormatCol[] = [];
  const seen = new Set<string>();
  for (const p of me.projects) {
    const cols = await requiredFormatColumns(p.id, p.clientName, "accounts").catch(() => []);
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

function matchesQ(u: UniverseEntry, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return u.row.name.toLowerCase().includes(s) || u.row.domain.includes(s) || u.row.industry.toLowerCase().includes(s)
    || u.row.location.toLowerCase().includes(s) || u.row.tech.some((t) => t.toLowerCase().includes(s));
}

function sendCsv(name: string, rows: Array<ReturnType<typeof rowOut>>) {
  const body = csvOf(
    ["Company", "Domain", "ICP Profile", "ICP Score", "Confidence", "Status", "Missing Info", "State", "Priority", "Owner", "Industry", "Location", "Employees", "Revenue", "Technologies", "Leads"],
    rows.map((r) => [r.name, r.domain, r.profileName, r.score ?? "", r.confidence || "", r.status || "", r.missing.join("; "), r.state || "", r.priority || "", r.owner, r.industry, r.location, r.employees, r.revenue, r.tech.join("; "), r.leads]),
  );
  return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await identity(sp.get("actor") || "", sp.get("workspace") || "");
  if (!me) return bad("Unauthorized", 403);
  await connectDB();
  const view = sp.get("view") || "overview";
  const fresh = sp.get("fresh") === "1";
  const q = (sp.get("q") || "").trim();
  const per = Math.min(100, Math.max(5, Number(sp.get("per")) || 10));
  const page = Math.max(1, Number(sp.get("page")) || 1);

  const universe = await loadUniverse(me, fresh);
  const profilesRaw = await IcpProfile.find({ companyId: me.companyId }).sort({ createdAt: -1 }).lean<ProfileDoc[]>();
  const profileName = new Map(profilesRaw.map((p) => [p.id, p.name]));
  const base = { head: !!me.head, projects: me.projects, profileOptions: profilesRaw.map((p) => ({ id: p.id, name: p.name, status: p.status || "active" })) };

  if (view === "overview") {
    const [s, activity] = await Promise.all([
      summary(me, universe),
      DataBuildingActivity.find({ companyId: me.companyId, ...(me.head ? {} : { projectIds: { $in: me.projectIds } }) }).sort({ createdAt: -1 }).limit(6).lean<Array<{ kind: string; title: string; detail?: string; actorName?: string; createdAt?: Date }>>(),
    ]);
    return NextResponse.json({
      ...base, summary: s,
      activity: activity.map((a) => ({ kind: a.kind, title: a.title, detail: a.detail || "", actor: a.actorName || "", at: iso(a.createdAt) })),
    });
  }

  if (view === "profiles") {
    const recs = await TalAccount.find({ companyId: me.companyId, state: "active" }).select("profileId").lean<Array<{ profileId?: string }>>();
    const activeBy = new Map<string, number>();
    for (const r of recs) if (r.profileId) activeBy.set(r.profileId, (activeBy.get(r.profileId) || 0) + 1);
    return NextResponse.json({ ...base, summary: await summary(me, universe), profiles: profilesRaw.map((p) => toProfileDto(p, activeBy.get(p.id) || 0)) });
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
      if (avgMau) traits.push({ icon: "mau", pct: null, text: `Avg. MAU: ${avgMau >= 1e6 ? `${(avgMau / 1e6).toFixed(1)}M` : avgMau.toLocaleString()} (where available)` });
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

  if (view === "candidates" || view === "tal") {
    const recs = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds } }).lean<TalDoc[]>();
    const status = sp.get("status") || "";
    const industry = sp.get("industry") || "";
    const country = sp.get("country") || "";
    const profile = sp.get("profile") || "";
    const priority = sp.get("priority") || "";
    const owner = sp.get("owner") || "";
    const missing = sp.get("missing") || "";
    const state = sp.get("state") || "";
    const pool: Array<{ u: UniverseEntry; r: TalDoc }> = [];
    for (const r of recs) {
      const u = universe.get(keyOf(r.projectId, r.domain));
      if (!u) continue;
      if (view === "tal" ? r.state !== "active" : state ? r.state !== state : r.state === "archived" || r.state === "rejected") continue;
      pool.push({ u, r });
    }
    const filtered = pool.filter(({ u, r }) =>
      matchesQ(u, q)
      && (!status || r.status === status)
      && (!industry || u.row.industry === industry)
      && (!country || u.row.country === country)
      && (!profile || r.profileId === profile)
      && (!priority || r.priority === priority)
      && (!owner || u.row.projectId === owner)
      && (!missing || (missing === "any" ? (r.missing || []).length > 0 : missing === "none" ? (r.missing || []).length === 0 : (r.missing || []).includes(missing))));
    const sort = sp.get("sort") || "-score";
    const dir = sort.startsWith("-") ? -1 : 1;
    const key = sort.replace(/^-/, "");
    filtered.sort((a, b) => {
      if (key === "name") return dir * a.u.row.name.localeCompare(b.u.row.name);
      if (key === "updated") return dir * String(a.r.updatedAt || "").localeCompare(String(b.r.updatedAt || ""));
      if (key === "leads") return dir * (a.u.row.leads - b.u.row.leads);
      return dir * ((a.r.score || 0) - (b.r.score || 0)) || a.u.row.name.localeCompare(b.u.row.name);
    });
    const formatCols = view === "candidates" ? await formatColumnsFor(me) : [];
    if (sp.get("format") === "csv") {
      if (view === "candidates") {
        const body = csvOf(
          ["Company", "Domain", "ICP Profile", "ICP Score", "Confidence", ...formatCols.map((c) => c.label), "SDR", "Status", "Missing Info"],
          filtered.map(({ u, r }) => {
            const f = fieldsOf(u.raw, formatCols);
            return [u.row.name, u.row.domain, r.profileId ? profileName.get(r.profileId) || "" : "", r.score ?? "", r.confidence || "", ...formatCols.map((c) => f[c.key]), u.row.clientName, r.status || "", (r.missing || []).join("; ")];
          }),
        );
        return new NextResponse(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="candidates.csv"' } });
      }
      return sendCsv("active-tal.csv", filtered.map(({ u, r }) => rowOut(u, r, profileName)));
    }
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    const s = await summary(me, universe);
    const stat = { total: pool.length, relevant: 0, review: 0, notRelevant: 0, rejected: 0, archived: 0 };
    for (const { r } of pool) {
      if (r.status === "relevant") stat.relevant += 1;
      else if (r.status === "review") stat.review += 1;
      else stat.notRelevant += 1;
    }
    for (const r of recs) { if (r.state === "rejected") stat.rejected += 1; if (r.state === "archived") stat.archived += 1; }
    const missingOpts = countBy(pool.map((x) => x.r), (r) => r.missing || []).filter((o) => o.value).sort((a, b) => b.count - a.count);
    return NextResponse.json({
      ...base, summary: s, stats: stat,
      options: {
        industries: countBy(pool, (x) => x.u.row.industry).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 60),
        countries: countBy(pool, (x) => x.u.row.country).filter((o) => o.value).sort((a, b) => b.count - a.count).slice(0, 60),
        missing: missingOpts,
      },
      total: filtered.length, page: p, pages, per,
      formatColumns: formatCols,
      items: filtered.slice(from, from + per).map(({ u, r }) => ({ ...rowOut(u, r, profileName), fields: fieldsOf(u.raw, formatCols) })),
      unscored: Math.max(0, universe.size - recs.filter((r) => universe.has(keyOf(r.projectId, r.domain))).length),
    });
  }

  if (view === "account") {
    const projectId = sp.get("projectId") || "";
    const domain = normalizeDomain(sp.get("domain") || "");
    const u = universe.get(keyOf(projectId, domain));
    if (!u) return bad("Account not found in your database", 404);
    const r = await TalAccount.findOne({ companyId: me.companyId, projectId, domain }).lean<TalDoc | null>();
    const leads = await loadLeadBook(me, false);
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
    const actives = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "active" }).select("projectId domain").lean<Item[]>();
    const activeKeys = new Set(actives.map((a) => keyOf(a.projectId, a.domain)));
    const hits = Array.from(universe.values()).filter((u) => !activeKeys.has(u.key) && matchesQ(u, q)).slice(0, 200)
      .map((u) => {
        const fit = prof ? scoreAccount((prof.rules || []) as IcpRule[], u.facts) : null;
        return { projectId: u.row.projectId, domain: u.row.domain, name: u.row.name, industry: u.row.industry, employees: u.row.employees, owner: u.row.clientName, score: fit ? fit.score : null };
      })
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    return NextResponse.json({ ...base, profileId, items: hits.slice(0, 50), total: hits.length });
  }

  if (view === "leads") {
    const actives = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "active" }).select("projectId domain profileId").lean<Array<Item & { profileId?: string }>>();
    const activeKeys = new Map(actives.map((a) => [keyOf(a.projectId, a.domain), a.profileId || ""]));
    const book = await loadLeadBook(me, fresh);
    const status = sp.get("status") || "";
    const rows = book.rows.filter((l) => activeKeys.has(keyOf(l.projectId, l.accountDomain)));
    const filtered = rows.filter((l) => (!status || l.status === status) && (!q || [l.name, l.email, l.title, l.accountName, l.accountDomain].some((v) => v.toLowerCase().includes(q.toLowerCase()))));
    const { pages, page: p, from } = clampPage(filtered.length, page, per);
    const accountsWithLeads = new Set(rows.map((l) => keyOf(l.projectId, l.accountDomain))).size;
    return NextResponse.json({
      ...base,
      stats: { leads: rows.length, accounts: activeKeys.size, accountsWithLeads, withEmail: rows.filter((l) => l.email).length, withPhone: rows.filter((l) => l.phone).length },
      statuses: countBy(rows, (l) => l.status),
      total: filtered.length, page: p, pages, per,
      items: filtered.slice(from, from + per).map((l) => ({
        id: l.id, projectId: l.projectId, name: l.name, title: l.title, email: l.email, phone: l.phone, linkedin: l.linkedin,
        accountName: l.accountName, accountDomain: l.accountDomain, status: l.status, owner: l.owner,
        profileName: profileName.get(activeKeys.get(keyOf(l.projectId, l.accountDomain)) || "") || "",
      })),
    });
  }

  if (view === "activity") {
    const filter = { companyId: me.companyId, ...(me.head ? {} : { projectIds: { $in: me.projectIds } }) };
    const total = await DataBuildingActivity.countDocuments(filter);
    const { pages, page: p, from } = clampPage(total, page, per);
    const items = await DataBuildingActivity.find(filter).sort({ createdAt: -1 }).skip(from).limit(per).lean<Array<{ kind: string; title: string; detail?: string; actorName?: string; createdAt?: Date }>>();
    const actives = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "active" }).select("projectId domain").lean<Item[]>();
    const talEntries = actives.map((a) => universe.get(keyOf(a.projectId, a.domain))).filter(Boolean) as UniverseEntry[];
    const gap = (fn: (u: UniverseEntry) => boolean) => talEntries.filter(fn).length;
    return NextResponse.json({
      ...base,
      total, page: p, pages, per,
      items: items.map((a) => ({ kind: a.kind, title: a.title, detail: a.detail || "", actor: a.actorName || "", at: iso(a.createdAt) })),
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
  if (items.length === 0) return { changed: 0 };
  if (state === "active") {
    const current = await activeCount(me);
    const already = await TalAccount.countDocuments({ companyId: me.companyId, state: "active", $or: items.map((i) => ({ projectId: i.projectId, domain: i.domain })) });
    if (current - already + items.length > TAL_LIMIT) {
      return { error: `Your Active TAL is limited to ${TAL_LIMIT.toLocaleString()} accounts. ${Math.max(0, TAL_LIMIT - current).toLocaleString()} slots are left.` };
    }
  }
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
  return { changed: (res.modifiedCount || 0) + (res.upsertedCount || 0) };
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await identity(String(body.actor || ""));
  if (!me) return bad("Unauthorized", 403);
  await connectDB();
  const action = String(body.action || "");
  const items = cleanItems(body.items, me);
  const n = items.length;
  const plural = (c: number, w = "account") => `${c.toLocaleString()} ${w}${c === 1 ? "" : "s"}`;

  if (action === "saveProfile") {
    const p = (body.profile || {}) as Record<string, unknown>;
    const name = String(p.name || "").trim().slice(0, 120);
    if (!name) return bad("Give the profile a name.");
    const industries = strList(p.industries);
    const locations = strList(p.locations);
    if (industries.length === 0) return bad("Pick at least one industry.");
    if (locations.length === 0) return bad("Pick at least one location.");
    const bm = String(p.businessModel || "");
    const doc = {
      name,
      description: String(p.description || "").slice(0, 2000),
      industries, locations,
      sizeMin: numOrNull(p.sizeMin), sizeMax: numOrNull(p.sizeMax),
      revenueMin: numOrNull(p.revenueMin), revenueMax: numOrNull(p.revenueMax),
      technologies: strList(p.technologies),
      businessModel: (BUSINESS_MODELS as string[]).includes(bm) ? bm : "",
      rules: sanitizeRules(p.rules),
    };
    const id = String(p.id || "");
    let saved: ProfileDoc | null;
    if (id) {
      saved = await IcpProfile.findOneAndUpdate({ id, companyId: me.companyId }, { $set: doc }, { new: true }).lean<ProfileDoc | null>();
      if (!saved) return bad("Profile not found", 404);
      await logActivity(me, "icp", `ICP profile updated: ${name}`, `${doc.rules.length} qualification rules`);
    } else {
      const newId = `icp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await IcpProfile.create({ ...doc, id: newId, companyId: me.companyId, status: "active", createdBy: me.email, createdByName: me.name });
      saved = await IcpProfile.findOne({ id: newId }).lean<ProfileDoc | null>();
      await logActivity(me, "icp", `ICP profile created: ${name}`, `${industries.join(", ")} · ${locations.join(", ")}`);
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
    await logActivity(me, "icp", `ICP profile ${status === "paused" ? "paused" : "activated"}: ${r.name}`);
    return NextResponse.json({ ok: true });
  }

  if (action === "deleteProfile") {
    const p = await IcpProfile.findOne({ id: String(body.id || ""), companyId: me.companyId }).lean<ProfileDoc | null>();
    if (!p) return bad("Profile not found", 404);
    if (!me.head && p.createdBy && p.createdBy !== me.email) return bad("Only the person who created this profile or your SDR Head can delete it.", 403);
    await IcpProfile.deleteOne({ id: p.id });
    const removed = await TalAccount.deleteMany({ companyId: me.companyId, profileId: p.id, state: "candidate" });
    await logActivity(me, "icp", `ICP profile deleted: ${p.name}`, `${plural(removed.deletedCount || 0, "candidate")} removed; Active TAL kept`);
    return NextResponse.json({ ok: true });
  }

  if (action === "setState") {
    const state = String(body.state || "") as TalState;
    if (!(["candidate", "active", "rejected", "archived"] as TalState[]).includes(state)) return bad("Unknown state");
    if (n === 0) return bad("Choose at least one account.");
    const r = await setState(me, items, state, String(body.note || "").slice(0, 200));
    if ("error" in r) return bad(r.error as string, 409);
    const verb = state === "active" ? "added to Active TAL" : state === "rejected" ? "rejected" : state === "archived" ? "archived" : "moved back to candidates";
    const kind = state === "active" ? "tal_add" : state === "rejected" ? "reject" : state === "archived" ? "archive" : "tal_remove";
    const names = items.slice(0, 3).map((i) => i.domain).join(", ");
    await logActivity(me, kind, `${plural(n)} ${verb}`, `${names}${n > 3 ? ` and ${n - 3} more` : ""}${body.note ? ` · ${String(body.note).slice(0, 80)}` : ""}`);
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
    await logActivity(me, "tal_add", `${plural(found.length)} added to Active TAL`, found.slice(0, 3).map((i) => i.domain).join(", ") + (found.length > 3 ? ` and ${found.length - 3} more` : ""));
    return NextResponse.json({ ok: true, message: `${plural(found.length)} added to your Active TAL.` });
  }

  if (action === "replace") {
    const count = Math.max(1, Math.min(n || Number(body.count) || 0, 1000));
    if (n === 0) return bad("Choose the TAL accounts to replace.");
    await setState(me, items, "archived", "Replaced");
    const universe = await loadUniverse(me);
    const excluded = new Set(items.map((i) => keyOf(i.projectId, i.domain)));
    const pool = await TalAccount.find({ companyId: me.companyId, projectId: { $in: me.projectIds }, state: "candidate", status: "relevant" })
      .sort({ score: -1 }).limit(count * 3).select("projectId domain").lean<Item[]>();
    const picks = pool.filter((x) => !excluded.has(keyOf(x.projectId, x.domain)) && universe.has(keyOf(x.projectId, x.domain))).slice(0, count);
    if (picks.length) await setState(me, picks, "active");
    await logActivity(me, "tal_add", `${plural(n)} replaced in Active TAL`, `${plural(picks.length, "top relevant candidate")} added in their place`);
    return NextResponse.json({ ok: true, message: picks.length ? `Replaced ${plural(n)} with ${plural(picks.length, "top candidate")}.` : `Removed ${plural(n)}. No relevant candidates were left to add.` });
  }

  if (action === "dnc") {
    if (n === 0) return bad("Choose at least one account.");
    const byProject = new Map<string, string[]>();
    for (const i of items) byProject.set(i.projectId, [...(byProject.get(i.projectId) || []), i.domain]);
    for (const [projectId, domains] of byProject) await addDomainsToDnc(projectId, domains, me.email);
    await setState(me, items, "archived", "Do not contact");
    invalidateSdrBook(me);
    await logActivity(me, "dnc", `${plural(n)} added to DNC`, items.slice(0, 3).map((i) => i.domain).join(", "));
    return NextResponse.json({ ok: true, message: `${plural(n)} added to Do Not Contact.` });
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
