import { NextRequest, NextResponse } from "next/server";
import { isDemoIdentity } from "@/lib/enterprise/demo-company";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import ProjectAccount from "@/lib/models/project-account";
import AccountNews from "@/lib/models/account-news";
import Watchlist from "@/lib/models/watchlist";
import { DEMO_INTEL_ACCOUNTS, DEMO_INTEL_PROJECT } from "@/lib/enterprise/sdr-demo-intel";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { SignalMonitor, SignalReveal } from "@/lib/enterprise/signal-reveal";
import TalAccount from "@/lib/models/tal-account";
import Project from "@/lib/models/project";
import { cityOf, countryOf, employeesOf, industryOf, refOf, type PaDoc } from "../watchlists/shared";

export const dynamic = "force-dynamic";

type Cat = "funding" | "hiring" | "scaling" | "ma" | "firing" | "product" | "news";
const CAT_OF: Record<string, Cat> = { funding: "funding", hiring: "hiring", scaling: "scaling", acquisition: "ma", layoff: "firing", product: "product", other: "news" };
const SIGNAL_CATS: Cat[] = ["funding", "hiring", "scaling", "ma", "firing"];

type Item = { title: string; url: string; source: string; snippet: string; at: number; cat: Cat };
type Acc = { ref: string; projectId: string; domain: string; company: string; industry: string; location: string; employees: string; items: Item[] };

function when(publishedAt: string, fallback: number): number {
  const t = Date.parse(publishedAt || "");
  return Number.isFinite(t) ? t : fallback;
}

const REVEAL_CAT: Record<string, Cat> = { funding: "funding", hiring: "hiring", scaling: "scaling", acquisition: "ma", layoff: "firing" };

async function revealedAccounts(companyId: string, member: string): Promise<{ accs: Acc[]; lastUpdated: string | null }> {
  let domains: string[] | null = null;
  if (member) {
    const [owned, started] = await Promise.all([
      TalAccount.find({ companyId, ownerEmail: member }).select("domain").lean<Array<{ domain: string }>>(),
      SignalMonitor.find({ companyId, startedBy: member }).select("domain").lean<Array<{ domain: string }>>(),
    ]);
    domains = Array.from(new Set([...owned, ...started].map((d) => d.domain)));
    if (domains.length === 0) return { accs: [], lastUpdated: null };
  }
  const reveals = await SignalReveal.find({ companyId, ...(domains ? { domain: { $in: domains } } : {}) })
    .select("domain name signals revealedAt").lean<Array<{ domain: string; name?: string; signals?: Array<{ type?: string; title?: string; url?: string; source?: string; snippet?: string; publishedAt?: string }>; revealedAt?: Date | null }>>();
  if (reveals.length === 0) return { accs: [], lastUpdated: null };
  const projectIds = (await Project.find({ companyId }).select("id").lean<Array<{ id: string }>>()).map((p) => p.id);
  const pas = await ProjectAccount.find({ projectId: { $in: projectIds }, domain: { $in: reveals.map((r) => r.domain) } }).select("projectId domain acctKey company extras").lean<PaDoc[]>();
  const paBy = new Map<string, PaDoc>();
  for (const pa of pas) if (!paBy.has(pa.domain)) paBy.set(pa.domain, pa);
  let latest = 0;
  const accs = reveals.map((r) => {
    const pa = paBy.get(r.domain);
    const ex = (pa?.extras || {}) as Record<string, unknown>;
    const at = r.revealedAt ? new Date(r.revealedAt).getTime() : Date.now();
    if (at > latest) latest = at;
    const city = cityOf(ex), country = countryOf(ex);
    return {
      ref: refOf(pa?.projectId || "", pa?.acctKey || r.domain), projectId: pa?.projectId || "", domain: r.domain, company: pa?.company || r.name || r.domain,
      industry: industryOf(ex), location: city && country && city !== country ? `${city}, ${country}` : city || country, employees: employeesOf(ex),
      items: (r.signals || []).map((it) => ({ title: it.title || "", url: it.url || "", source: it.source || "", snippet: it.snippet || "", at: when(it.publishedAt || "", at), cat: REVEAL_CAT[it.type || ""] || "news" })),
    };
  });
  return { accs, lastUpdated: latest ? new Date(latest).toISOString() : null };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowAe: true, allowHead: DATA_BUILDING_ONLY });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const days = [7, 30, 90, 180].includes(Number(sp.get("days"))) ? Number(sp.get("days")) : 30;
  const since = Date.now() - days * 86_400_000;

  await connectDB();
  let accs: Acc[] = [];
  let lastUpdated: string | null = null;
  let demo = false;
  const starredDoc = await Watchlist.findOne({ kind: "starred", companyId: me.companyId, ownerEmail: me.email }).select("items").lean<{ items?: Array<{ projectId: string; acctKey: string }> } | null>();
  const starred = new Set((starredDoc?.items || []).map((i) => refOf(i.projectId, i.acctKey)));

  if (DATA_BUILDING_ONLY) {
    const revealed = await revealedAccounts(me.companyId, me.head ? "" : me.email);
    accs = revealed.accs;
    lastUpdated = revealed.lastUpdated;
  } else if (me.projectIds.length > 0) {
    const [pas, news] = await Promise.all([
      ProjectAccount.find({ projectId: { $in: me.projectIds }, junk: { $ne: true } }).select("projectId domain acctKey company extras").lean<PaDoc[]>(),
      AccountNews.find({ projectId: { $in: me.projectIds } }).select("projectId domain company items fetchedAt").lean<Array<{ projectId: string; domain: string; company?: string; items?: Array<{ title?: string; url?: string; source?: string; snippet?: string; publishedAt?: string; category?: string }>; fetchedAt?: Date | null }>>(),
    ]);
    const newsBy = new Map(news.map((n) => [`${n.projectId}|${n.domain}`, n]));
    let maxFetched = 0;
    for (const n of news) { const t = n.fetchedAt ? new Date(n.fetchedAt).getTime() : 0; if (t > maxFetched) maxFetched = t; }
    lastUpdated = maxFetched ? new Date(maxFetched).toISOString() : null;
    const hasAny = news.some((n) => (n.items || []).length > 0);
    if (hasAny) {
      accs = pas.map((pa) => {
        const ex = (pa.extras || {}) as Record<string, unknown>;
        const n = newsBy.get(`${pa.projectId}|${pa.domain}`);
        const fetched = n?.fetchedAt ? new Date(n.fetchedAt).getTime() : Date.now();
        const city = cityOf(ex), country = countryOf(ex);
        return {
          ref: refOf(pa.projectId, pa.acctKey || pa.domain), projectId: pa.projectId, domain: pa.domain, company: pa.company || pa.domain,
          industry: industryOf(ex), location: city && country && city !== country ? `${city}, ${country}` : city || country, employees: employeesOf(ex),
          items: (n?.items || []).map((it) => ({ title: it.title || "", url: it.url || "", source: it.source || "", snippet: it.snippet || "", at: when(it.publishedAt || "", fetched), cat: CAT_OF[it.category || "other"] || "news" })),
        };
      });
    }
  }
  if (accs.length === 0 && isDemoIdentity(me)) {
    demo = true;
    lastUpdated = new Date(Date.now() - 40 * 60_000).toISOString();
    accs = DEMO_INTEL_ACCOUNTS.map((a) => ({
      ref: refOf(DEMO_INTEL_PROJECT, a.domain), projectId: DEMO_INTEL_PROJECT, domain: a.domain, company: a.company, industry: a.industry,
      location: a.location, employees: a.employees,
      items: a.items.map((it) => ({ title: it.title, url: it.url, source: it.source, snippet: "", at: Date.now() - it.hoursAgo * 3_600_000, cat: CAT_OF[it.category] || "news" })),
    }));
  }

  const onlyDomain = (sp.get("domain") || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  const onlyCompany = (sp.get("company") || "").trim().toLowerCase();
  if (onlyDomain || onlyCompany) {
    accs = accs.filter((a) => (onlyDomain && a.domain.toLowerCase() === onlyDomain) || (!onlyDomain && onlyCompany && a.company.toLowerCase() === onlyCompany));
  }

  const detailRef = sp.get("detail") || "";
  if (detailRef) {
    const a = accs.find((x) => x.ref === detailRef);
    if (!a) return NextResponse.json({ error: "Account not found" }, { status: 404 });
    const items = [...a.items].sort((x, y) => y.at - x.at).filter((i, k, all) => all.findIndex((x) => x.title.trim().toLowerCase() === i.title.trim().toLowerCase()) === k).map((i) => ({ ...i, at: new Date(i.at).toISOString() }));
    return NextResponse.json({ account: { ref: a.ref, projectId: a.projectId, domain: a.domain, company: a.company, industry: a.industry, location: a.location, employees: a.employees, starred: starred.has(a.ref) }, items });
  }

  const rowsAll = accs.map((a) => {
    const inRange = a.items.filter((i) => i.at >= since).sort((x, y) => y.at - x.at);
    const counts: Partial<Record<Cat, number>> = {};
    for (const i of inRange) counts[i.cat] = (counts[i.cat] || 0) + 1;
    const cats = (Object.keys(counts) as Cat[]).sort((x, y) => (counts[y] || 0) - (counts[x] || 0));
    const top = inRange[0];
    return {
      ref: a.ref, projectId: a.projectId, domain: a.domain, company: a.company, industry: a.industry, location: a.location, employees: a.employees,
      lastSignalAt: top ? new Date(top.at).toISOString() : null,
      signalCount: inRange.length,
      cats,
      counts,
      recent: top ? { title: top.title, at: new Date(top.at).toISOString(), url: top.url } : null,
      starred: starred.has(a.ref),
      items: inRange,
    };
  });

  const has = (r: (typeof rowsAll)[number], c: Cat) => (r.counts[c] || 0) > 0;
  const stats = {
    total: rowsAll.length,
    funding: rowsAll.filter((r) => has(r, "funding")).length,
    hiring: rowsAll.filter((r) => has(r, "hiring")).length,
    scaling: rowsAll.filter((r) => has(r, "scaling")).length,
    ma: rowsAll.filter((r) => has(r, "ma")).length,
    firing: rowsAll.filter((r) => has(r, "firing")).length,
    starred: rowsAll.filter((r) => r.starred).length,
    none: rowsAll.filter((r) => r.signalCount === 0).length,
  };

  const topNews = rowsAll.flatMap((r) => r.items.map((i) => ({ ...i, ref: r.ref, company: r.company, domain: r.domain, projectId: r.projectId })))
    .sort((a, b) => (a.cat === "news" ? 1 : 0) - (b.cat === "news" ? 1 : 0) || b.at - a.at)
    .filter((i, k, all) => all.findIndex((x) => x.domain === i.domain && x.title.trim().toLowerCase() === i.title.trim().toLowerCase()) === k)
    .slice(0, 200)
    .map((i) => ({ title: i.title, url: i.url, source: i.source, at: new Date(i.at).toISOString(), cat: i.cat, ref: i.ref, company: i.company, domain: i.domain, projectId: i.projectId }));

  const mix = (["funding", "hiring", "scaling", "ma", "firing", "product", "news"] as Cat[]).map((c) => ({
    cat: c,
    news: rowsAll.reduce((n, r) => n + (r.counts[c] || 0), 0),
    accounts: rowsAll.filter((r) => has(r, c)).length,
  })).filter((m) => m.news > 0);

  const watch = rowsAll.filter((r) => r.signalCount > 0)
    .sort((a, b) => b.signalCount - a.signalCount || (b.lastSignalAt || "").localeCompare(a.lastSignalAt || ""))
    .slice(0, 5)
    .map((r) => ({ ref: r.ref, projectId: r.projectId, domain: r.domain, company: r.company, cat: r.cats[0] || "news", signals: r.signalCount }));

  const tab = sp.get("tab") || "all";
  const q = (sp.get("q") || "").trim().toLowerCase();
  const industry = sp.get("industry") || "";
  const location = sp.get("location") || "";
  let rows = rowsAll.filter((r) => {
    if (tab === "starred" && !r.starred) return false;
    if (tab === "none" && r.signalCount > 0) return false;
    if ((SIGNAL_CATS as string[]).includes(tab) && !has(r, tab as Cat)) return false;
    if (industry && r.industry !== industry) return false;
    if (location && r.location !== location) return false;
    if (q && !`${r.company} ${r.domain} ${r.industry} ${r.location} ${r.items.map((i) => i.title).join(" ")}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sort = sp.get("sort") || "last";
  const dir = sp.get("dir") === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    let x: string | number, y: string | number;
    if (sort === "signals") { x = a.signalCount; y = b.signalCount; }
    else if (sort === "name") { x = a.company.toLowerCase(); y = b.company.toLowerCase(); }
    else { x = a.lastSignalAt || ""; y = b.lastSignalAt || ""; }
    return (x < y ? -1 : x > y ? 1 : 0) * dir || a.company.localeCompare(b.company);
  });
  const facets = {
    industries: Array.from(new Set(rowsAll.map((r) => r.industry).filter(Boolean))).sort(),
    locations: Array.from(new Set(rowsAll.map((r) => r.location).filter(Boolean))).sort(),
  };
  const total = rows.length;
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit")) || 10));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const strip = (r: (typeof rowsAll)[number]) => ({ ...r, items: undefined });
  if (sp.get("all") === "1") rows = rows.slice(0, 2000);
  else rows = rows.slice((page - 1) * limit, page * limit);
  return NextResponse.json({ demo, days, lastUpdated, stats, topNews, mix, watch, facets, total, page, limit, rows: rows.map(strip) });
}
