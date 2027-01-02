import { NextRequest, NextResponse } from "next/server";
import { chargeExport } from "@/lib/enterprise/export-credits";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { narrowToWorkspace, sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { ACCOUNT_STAGES, SIZE_ORDER, countBy, csvOf, loadAccountBook, type SdrAccountRow } from "@/lib/enterprise/sdr-book";
import { DEMO_SDR_ACCOUNTS } from "@/lib/enterprise/sdr-demo-accounts";
import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import { cellsOf, extraColsOf, extraValues, headOf, takenSlugs, type Col } from "@/lib/enterprise/export-columns";

export const dynamic = "force-dynamic";

const ACCOUNT_COLS: Col[] = [
  { key: "company_name", label: "Account" }, { key: "domain", label: "Domain" }, { key: "industry", label: "Industry" }, { key: "employee_count", label: "Employees" },
  { key: "size", label: "Company Size" }, { key: "annual_revenue", label: "Revenue" }, { key: "location", label: "Location" }, { key: "country", label: "Country" },
  { key: "technologies", label: "Tech" }, { key: "fit", label: "Fit Score" }, { key: "stage", label: "Stage" }, { key: "activity", label: "Recent Activity" },
  { key: "activity_at", label: "Last Activity" }, { key: "leads", label: "Leads" }, { key: "priority", label: "Priority" }, { key: "verified", label: "Verified" },
  { key: "added_at", label: "Date Added" }, { key: "engaged_at", label: "Engaged At" }, { key: "client", label: "Client" },
];

const ALL = "All";
const DAY = 86_400_000;

type Filters = { q: string; tech: string; industry: string; size: string; stage: string; card: string };

function matches(a: SdrAccountRow, f: Filters, skip?: keyof Filters): boolean {
  if (skip !== "card") {
    if (f.card === "netnew" && a.verified) return false;
    if (f.card === "engaged" && a.stage !== "Engaged" && a.stage !== "Meeting Booked") return false;
    if (f.card === "priority" && !a.priority) return false;
  }
  if (skip !== "q" && f.q) {
    const hay = `${a.name} ${a.domain} ${a.industry} ${a.location}`.toLowerCase();
    if (!hay.includes(f.q)) return false;
  }
  if (skip !== "tech" && f.tech && !a.tech.some((t) => t.toLowerCase() === f.tech)) return false;
  if (skip !== "industry" && f.industry && a.industry.toLowerCase() !== f.industry) return false;
  if (skip !== "size" && f.size && a.sizeBucket !== f.size) return false;
  if (skip !== "stage" && f.stage && a.stage !== f.stage) return false;
  return true;
}

function sorter(sort: string): (a: SdrAccountRow, b: SdrAccountRow) => number {
  const dir = sort.startsWith("-") ? -1 : 1;
  const key = sort.replace(/^-/, "");
  return (a, b) => {
    let r = 0;
    if (key === "name") r = a.name.localeCompare(b.name);
    else if (key === "domain") r = a.domain.localeCompare(b.domain);
    else if (key === "size") r = a.employeeCount - b.employeeCount;
    else if (key === "leads") r = a.leads - b.leads;
    else r = (a.fit ?? -1) - (b.fit ?? -1);
    return r * dir || a.name.localeCompare(b.name);
  };
}

function quarterLabel(now = new Date()): string {
  return `Q${Math.floor(now.getMonth() / 3) + 1} ${now.getFullYear()}`;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });

  const book = await loadAccountBook(narrowToWorkspace(me, sp.get("workspace") || ""), sp.get("fresh") === "1");
  const live = book.rows.length > 0 || !isDemoIdentity(me);
  const rows = live ? book.rows : DEMO_SDR_ACCOUNTS;

  const val = (k: string) => { const v = (sp.get(k) || "").trim(); return v === ALL ? "" : v; };
  const f: Filters = {
    q: val("q").toLowerCase(),
    tech: val("tech").toLowerCase(),
    industry: val("industry").toLowerCase(),
    size: val("size"),
    stage: val("stage"),
    card: sp.get("priority") === "1" ? "priority" : val("card"),
  };

  const filtered = rows.filter((a) => matches(a, f)).sort(sorter(sp.get("sort") || "-fit"));

  if (sp.get("format") === "csv") {
    const pick = new Set((sp.get("domains") || "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean));
    const wanted = pick.size > 0 ? rows.filter((a) => pick.has(a.domain)) : filtered;
    const paid = live && wanted.length > 0 ? await chargeExport(me.companyId, me.email, wanted.map((a) => ({ domain: a.domain, company: a.name, leads: [] })), { partial: sp.get("partial") === "1", confirmed: sp.get("confirmed") === "1", source: "My accounts" }) : null;
    if (paid?.denied) return paid.denied;
    const out = paid ? wanted.filter((_, i) => paid.keepAccount[i]) : wanted;
    const raws = new Map<string, Record<string, unknown>>();
    if (live && out.length > 0) {
      await connectDB();
      const docs = await ProjectAccount.find({ projectId: { $in: Array.from(new Set(out.map((a) => a.projectId))) }, domain: { $in: out.map((a) => a.domain) } })
        .select("projectId domain extras").lean<Array<{ projectId: string; domain: string; extras?: Record<string, unknown> }>>();
      for (const d of docs) raws.set(`${d.projectId}|${d.domain}`, d.extras || {});
    }
    const extra = extraColsOf(out.map((a) => raws.get(`${a.projectId}|${a.domain}`)), takenSlugs(ACCOUNT_COLS), "a:");
    const all = [...ACCOUNT_COLS, ...extra];
    const csv = csvOf(headOf(all), out.map((a) => cellsOf(all, {
      ...extraValues(raws.get(`${a.projectId}|${a.domain}`), "a:"),
      company_name: a.name, domain: a.domain, industry: a.industry, employee_count: a.employees, size: a.sizeBucket, annual_revenue: a.revenue,
      location: a.location, country: a.country, technologies: a.tech, fit: a.fit ?? "", stage: a.stage, activity: a.activity.text, activity_at: a.activity.at || "",
      leads: a.leads, priority: a.priority ? "Yes" : "No", verified: a.verified ? "Yes" : "No", added_at: a.addedAt || "", engaged_at: a.engagedAt || "", client: a.clientName,
    })));
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="my-accounts.csv"`, "X-Export-Count": String(out.length), "X-Export-Total": String(wanted.length) },
    });
  }

  const per = sp.get("all") === "1" ? Math.max(1, Math.min(10000, filtered.length)) : Math.min(100, Math.max(5, Number(sp.get("per") || 10)));
  const pages = Math.max(1, Math.ceil(filtered.length / per));
  const page = Math.min(pages, Math.max(1, Number(sp.get("page") || 1)));

  const total = rows.length;
  const engagedRows = rows.filter((a) => a.stage === "Engaged" || a.stage === "Meeting Booked");
  const now = Date.now();
  const inWindow = (iso: string | null, from: number, to: number) => { if (!iso) return false; const t = new Date(iso).getTime(); return t >= from && t < to; };
  const cur = engagedRows.filter((a) => inWindow(a.engagedAt, now - 30 * DAY, now + DAY)).length;
  const prev = engagedRows.filter((a) => inWindow(a.engagedAt, now - 60 * DAY, now - 30 * DAY)).length;
  const engagedDelta = live ? (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0) : 12;

  const facet = (skip: keyof Filters, keyOf: (a: SdrAccountRow) => string | string[]) => countBy(rows.filter((a) => matches(a, f, skip)), keyOf);
  const sizeCounts = facet("size", (a) => a.sizeBucket);
  const stageCounts = facet("stage", (a) => a.stage);

  return NextResponse.json({
    live,
    projects: me.projects,
    head: !!me.head,
    viaImpersonation: me.viaImpersonation,
    stats: {
      total,
      netNew: rows.filter((a) => !a.verified).length,
      engaged: engagedRows.length,
      engagedPct: total ? Math.round((engagedRows.length / total) * 100) : 0,
      engagedDelta,
      priority: rows.filter((a) => a.priority).length,
      quarter: quarterLabel(),
    },
    options: {
      tech: facet("tech", (a) => a.tech).slice(0, 80),
      industry: facet("industry", (a) => a.industry).slice(0, 80),
      size: SIZE_ORDER.map((s) => ({ value: s, count: sizeCounts.find((c) => c.value === s)?.count || 0 })).filter((s) => s.count > 0),
      stage: ACCOUNT_STAGES.map((s) => ({ value: s, count: stageCounts.find((c) => c.value === s)?.count || 0 })),
    },
    filteredTotal: filtered.length,
    page,
    pages,
    per,
    items: filtered.slice((page - 1) * per, page * per),
    campaigns: live ? book.targets : [],
  });
}
