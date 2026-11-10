import { NextRequest, NextResponse } from "next/server";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { narrowToWorkspace, sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { LEAD_STATUSES, countBy, csvOf, loadLeadBook, type LeadStatus, type SdrLeadRow } from "@/lib/enterprise/sdr-book";
import { DEMO_SDR_LEADS } from "@/lib/enterprise/sdr-demo-accounts";
import { chargeLeadExport } from "@/lib/enterprise/export-credits";
import { freeGate, upgradeRequired } from "@/lib/enterprise/free-plan";
import { nameParts } from "@/lib/enterprise/person-name";

export const dynamic = "force-dynamic";

const ALL = "All";
const DAY = 86_400_000;

const TAB_STATUS: Record<string, LeadStatus | ""> = {
  all: "", engaged: "Engaged", interested: "Interested", not_interested: "Not Interested", meeting: "Meeting Booked",
};

type Filters = {
  q: string; account: string; industry: string; status: string; source: string; owner: string;
  location: string; hasPhone: boolean; hasLinkedin: boolean; hasEmail: boolean; inCampaign: string; tab: string;
};

function matches(l: SdrLeadRow, f: Filters, skip?: keyof Filters): boolean {
  if (skip !== "tab" && TAB_STATUS[f.tab] && l.status !== TAB_STATUS[f.tab]) return false;
  if (skip !== "q" && f.q) {
    const hay = `${l.name} ${l.email} ${l.title} ${l.accountName} ${l.accountDomain}`.toLowerCase();
    if (!hay.includes(f.q)) return false;
  }
  if (skip !== "account" && f.account && l.accountDomain !== f.account) return false;
  if (skip !== "industry" && f.industry && l.industry.toLowerCase() !== f.industry) return false;
  if (skip !== "status" && f.status && l.status !== f.status) return false;
  if (skip !== "source" && f.source && l.source.toLowerCase() !== f.source) return false;
  if (skip !== "owner" && f.owner) {
    if (f.owner === "me") { if (!l.ownerIsMe) return false; }
    else if (l.owner.toLowerCase() !== f.owner) return false;
  }
  if (skip !== "location" && f.location && l.country !== f.location && l.location !== f.location) return false;
  if (f.hasPhone && !l.phone) return false;
  if (f.hasLinkedin && !l.linkedin) return false;
  if (f.hasEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email || "")) return false;
  if (f.inCampaign === "yes" && !l.inCampaign) return false;
  if (f.inCampaign === "no" && l.inCampaign) return false;
  return true;
}

function dayMs(key: string): number {
  const t = new Date(`${key}T00:00:00`).getTime();
  return Number.isFinite(t) ? t : NaN;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });

  const book = await loadLeadBook(narrowToWorkspace(me, sp.get("workspace") || ""), sp.get("fresh") === "1");
  const live = book.rows.length > 0 || !isDemoIdentity(me);
  const projectOnly = (sp.get("project") || "").trim();
  const allRows = live ? book.rows : DEMO_SDR_LEADS.map((l) => ({ ...l, owner: me.name }));
  const rows = projectOnly && me.projectIds.includes(projectOnly) && live ? allRows.filter((l) => l.projectId === projectOnly) : allRows;

  const val = (k: string) => { const v = (sp.get(k) || "").trim(); return v === ALL ? "" : v; };
  const ownerRaw = (sp.get("owner") || (me.head ? "all" : "me")).trim();
  const f: Filters = {
    q: val("q").toLowerCase(),
    account: val("account").toLowerCase(),
    industry: val("industry").toLowerCase(),
    status: val("status"),
    source: val("source").toLowerCase(),
    owner: ownerRaw === ALL || ownerRaw.toLowerCase() === "all" ? "" : ownerRaw.toLowerCase() === "me" ? "me" : ownerRaw.toLowerCase(),
    location: val("location"),
    hasPhone: sp.get("hasPhone") === "1",
    hasLinkedin: sp.get("hasLinkedin") === "1",
    hasEmail: sp.get("hasEmail") === "1",
    inCampaign: val("inCampaign"),
    tab: sp.get("tab") || "all",
  };

  const filtered = rows.filter((l) => matches(l, f)).sort((a, b) => {
    const s = sp.get("sort") || "-activity";
    if (s === "name") return a.name.localeCompare(b.name);
    if (s === "account") return a.accountName.localeCompare(b.accountName) || a.name.localeCompare(b.name);
    return (b.statusAt || b.addedAt || "").localeCompare(a.statusAt || a.addedAt || "") || a.name.localeCompare(b.name);
  });

  if (sp.get("format") === "csv") {
    if (me.companyId && await freeGate(me.companyId)) return upgradeRequired();
    const pick = new Set((sp.get("ids") || "").split(",").map((d) => d.trim()).filter(Boolean));
    let out = pick.size > 0 ? rows.filter((l) => pick.has(l.id)) : filtered;
    const total = out.length;
    if (live && me.companyId) {
      const paid = await chargeLeadExport(me.companyId, me.email, out.map((l) => ({ linkedin: l.linkedin, name: l.name, domain: l.accountDomain, company: l.accountName, email: l.email, phone: l.phone })), { partial: sp.get("partial") === "1" });
      if (paid.denied) return paid.denied;
      if (paid.skipped) out = out.filter((_, i) => paid.keep[i]);
    }
    const csv = csvOf(
      ["Full Name", "First Name", "Last Name", "Email", "Title", "Account", "Domain", "Industry", "Location", "LinkedIn", "Phone", "Status", "Owner", "Source"],
      out.map((l) => { const n = nameParts(l.name); return [n.full, n.first, n.last, l.email, l.title, l.accountName, l.accountDomain, l.industry, l.location, l.linkedin, l.phone, l.status, l.owner, l.source]; }),
    );
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads.csv"`, "X-Export-Count": String(out.length), "X-Export-Total": String(total) },
    });
  }

  const from = dayMs(sp.get("from") || "");
  const toKey = dayMs(sp.get("to") || "");
  const end = Number.isFinite(toKey) ? toKey + DAY : Date.now() + DAY;
  const start = Number.isFinite(from) ? from : end - 30 * DAY;
  const span = Math.max(DAY, end - start);
  const inRange = (iso: string | null, a: number, b: number) => { if (!iso) return false; const t = new Date(iso).getTime(); return t >= a && t < b; };
  const delta = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);
  const statStatus = (s: LeadStatus) => {
    const set = rows.filter((l) => l.status === s);
    const cur = set.filter((l) => inRange(l.statusAt, start, end)).length;
    const prev = set.filter((l) => inRange(l.statusAt, start - span, start)).length;
    return { value: set.length, period: cur, delta: delta(cur, prev) };
  };
  const addedCur = rows.filter((l) => inRange(l.addedAt, start, end)).length;
  const addedPrev = rows.filter((l) => inRange(l.addedAt, start - span, start)).length;

  const facetBase = (skip: keyof Filters) => rows.filter((l) => matches(l, f, skip));
  const tabCounts = countBy(facetBase("tab"), (l) => l.status);
  const tabCount = (s: LeadStatus | "") => (s ? tabCounts.find((c) => c.value === s)?.count || 0 : facetBase("tab").length);

  const accountFacet = new Map<string, { value: string; label: string; count: number }>();
  for (const l of facetBase("account")) {
    if (!l.accountDomain) continue;
    const cur = accountFacet.get(l.accountDomain) || { value: l.accountDomain, label: l.accountName || l.accountDomain, count: 0 };
    cur.count++;
    accountFacet.set(l.accountDomain, cur);
  }

  const wantAll = sp.get("all") === "1";
  const per = wantAll ? Math.max(1, Math.min(10000, filtered.length)) : Math.min(100, Math.max(5, Number(sp.get("per") || 10)));
  const pages = Math.max(1, Math.ceil(filtered.length / per));
  const page = Math.min(pages, Math.max(1, Number(sp.get("page") || 1)));

  return NextResponse.json({
    live,
    me: { name: me.name, email: me.email },
    projects: me.projects,
    head: !!me.head,
    stats: {
      total: { value: rows.length, period: addedCur, delta: delta(addedCur, addedPrev) },
      engaged: statStatus("Engaged"),
      interested: statStatus("Interested"),
      notInterested: statStatus("Not Interested"),
      meetings: statStatus("Meeting Booked"),
    },
    tabs: Object.entries(TAB_STATUS).map(([key, s]) => ({ key, count: tabCount(s) })),
    options: {
      account: Array.from(accountFacet.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 300),
      industry: countBy(facetBase("industry"), (l) => l.industry).slice(0, 80),
      status: LEAD_STATUSES.map((s) => ({ value: s, count: countBy(facetBase("status"), (l) => l.status).find((c) => c.value === s)?.count || 0 })),
      source: countBy(facetBase("source"), (l) => l.source),
      owner: countBy(facetBase("owner"), (l) => (l.ownerIsMe ? "" : l.owner)),
      location: countBy(facetBase("location"), (l) => l.country || l.location).slice(0, 60),
    },
    filteredTotal: filtered.length,
    page,
    pages,
    per,
    items: filtered.slice((page - 1) * per, page * per),
    campaigns: live ? book.targets : [],
  });
}
