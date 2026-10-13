import { NextRequest, NextResponse } from "next/server";
import { isDemoCompanyId } from "@/lib/enterprise/demo-company";
import { narrowToWorkspace, sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { ACCOUNT_STAGES, SIZE_ORDER, countBy, csvOf, loadAccountBook, type SdrAccountRow } from "@/lib/enterprise/sdr-book";
import { DEMO_SDR_ACCOUNTS } from "@/lib/enterprise/sdr-demo-accounts";

export const dynamic = "force-dynamic";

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
  const live = book.rows.length > 0 || !isDemoCompanyId(me.companyId);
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
    const out = pick.size > 0 ? rows.filter((a) => pick.has(a.domain)) : filtered;
    const csv = csvOf(
      ["Account", "Domain", "Industry", "Location", "Employees", "Revenue", "Tech", "Fit Score", "Stage", "Recent Activity", "Leads", "Priority", "Client"],
      out.map((a) => [a.name, a.domain, a.industry, a.location, a.employees, a.revenue, a.tech.join("; "), a.fit, a.stage, a.activity.text, a.leads, a.priority ? "Yes" : "", a.clientName]),
    );
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="my-accounts.csv"` },
    });
  }

  const per = Math.min(100, Math.max(5, Number(sp.get("per") || 10)));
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
