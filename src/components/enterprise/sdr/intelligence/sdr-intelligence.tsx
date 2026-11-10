"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Building2, CalendarDays, ChevronDown, ChevronRight, DollarSign, ExternalLink, Eye, Filter, GitMerge, Laptop, ListPlus,
  Loader2, Newspaper, Radar, RefreshCw, Search, Star, TrendingUp, Unplug, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { SelectPill, cx } from "@/components/enterprise/head/kit";
import AddToWatchlistModal from "@/components/enterprise/sdr/watchlists/add-to-watchlist-modal";
import { Checkbox, Kebab, Logo, Pager, Popover, SortHead, ago, readError, useToast } from "@/components/enterprise/sdr/watchlists/ui";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

type Cat = "funding" | "hiring" | "scaling" | "ma" | "firing" | "product" | "news";
type Row = {
  ref: string; projectId: string; domain: string; company: string; industry: string; location: string; employees: string;
  lastSignalAt: string | null; signalCount: number; cats: Cat[]; counts: Partial<Record<Cat, number>>;
  recent: { title: string; at: string; url: string } | null; starred: boolean;
};
type News = { title: string; url: string; source: string; at: string; cat: Cat; company: string; domain: string; projectId: string };
type Watch = { ref: string; projectId: string; domain: string; company: string; cat: Cat; signals: number };
type Stats = { total: number; funding: number; hiring: number; scaling: number; ma: number; firing: number; starred: number; none: number };

const CAT_LABEL: Record<Cat, string> = { funding: "Funding", hiring: "Hiring", scaling: "Scaling", ma: "M&A", firing: "Firing", product: "Product", news: "News" };
const CAT_CHIP: Record<Cat, string> = {
  funding: "bg-orange-50 text-orange-600", hiring: "bg-blue-50 text-blue-600", scaling: "bg-emerald-50 text-emerald-600",
  ma: "bg-indigo-50 text-indigo-600", firing: "bg-rose-50 text-rose-600", product: "bg-sky-50 text-sky-700", news: "bg-slate-100 text-slate-600",
};
const CAT_ICON: Record<Cat, LucideIcon> = { funding: DollarSign, hiring: Users, scaling: TrendingUp, ma: GitMerge, firing: AlertTriangle, product: Laptop, news: Newspaper };
const CAT_ICON_TONE: Record<Cat, string> = {
  funding: "bg-emerald-50 text-emerald-600", hiring: "bg-blue-50 text-blue-600", scaling: "bg-emerald-50 text-emerald-600",
  ma: "bg-violet-50 text-violet-600", firing: "bg-rose-50 text-rose-600", product: "bg-indigo-50 text-indigo-600", news: "bg-slate-100 text-slate-600",
};
const RANGES: Array<{ days: number; label: string }> = [{ days: 7, label: "Last 7 days" }, { days: 30, label: "Last 30 days" }, { days: 90, label: "Last 90 days" }, { days: 180, label: "Last 180 days" }];
const ALL_I = "All Industries";
const ALL_L = "All Locations";

function CatChip({ cat }: { cat: Cat }) {
  return <span className={cx("inline-flex items-center h-7 px-2.5 rounded-md text-[12.5px] font-medium whitespace-nowrap", CAT_CHIP[cat])}>{CAT_LABEL[cat]}</span>;
}

export default function SdrIntelligence({ variant = "sdr", filter, onClearFilter }: {
  variant?: "sdr" | "ae"; filter?: { domain?: string; company?: string }; onClearFilter?: () => void;
} = {}) {
  const ae = variant === "ae";
  const fDomain = filter?.domain || "";
  const fCompany = filter?.company || "";
  const { user } = useAuth();
  const actor = user?.email || "";
  const [days, setDays] = useState(30);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [news, setNews] = useState<News[]>([]);
  const [watch, setWatch] = useState<Watch[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<{ industries: string[]; locations: string[] }>({ industries: [], locations: [] });
  const [demo, setDemo] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [collectedAt, setCollectedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [industry, setIndustry] = useState(ALL_I);
  const [location, setLocation] = useState(ALL_L);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState("last");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [selected, setSelected] = useState<Map<string, Row>>(new Map());
  const [addRefs, setAddRefs] = useState<{ refs: string[]; label: string } | null>(null);
  const tableRef = useRef<HTMLElement | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => { const t = window.setTimeout(() => { setQd(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const load = useCallback(async (manual = false) => {
    if (!actor) return;
    setLoading(true);
    try {
      const p = new URLSearchParams({ actor, days: String(days), tab, q: qd, sort, dir, page: String(page), limit: String(limit) });
      if (industry !== ALL_I) p.set("industry", industry);
      if (location !== ALL_L) p.set("location", location);
      if (fDomain) p.set("domain", fDomain);
      if (fCompany) p.set("company", fCompany);
      const r = await fetch(`/api/sdr/intelligence?${p.toString()}`, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load account intelligence"));
      const j = await r.json();
      setStats(j.stats);
      setNews(j.topNews || []);
      setWatch(j.watch || []);
      setRows(j.rows || []);
      setTotal(Number(j.total) || 0);
      setFacets(j.facets || { industries: [], locations: [] });
      setDemo(!!j.demo);
      setCollectedAt(j.lastUpdated || null);
      setFetchedAt(new Date());
      if (manual) toast(true, "Signals refreshed");
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load account intelligence");
    } finally {
      setLoading(false);
    }
  }, [actor, days, tab, qd, sort, dir, page, limit, industry, location, toast, fDomain, fCompany]);

  useEffect(() => { void load(); }, [load]);

  async function setStar(row: Row, starred: boolean) {
    const flip = (v: boolean) => setRows((rs) => rs.map((r) => (r.ref === row.ref ? { ...r, starred: v } : r)));
    flip(starred);
    setStats((s) => (s ? { ...s, starred: Math.max(0, s.starred + (starred ? 1 : -1)) } : s));
    const r = await fetch("/api/sdr/intelligence/star", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ref: row.ref, starred }) });
    if (!r.ok) {
      flip(!starred);
      setStats((s) => (s ? { ...s, starred: Math.max(0, s.starred + (starred ? -1 : 1)) } : s));
      toast(false, await readError(r, "Couldn't update the star"));
      return;
    }
    toast(true, starred ? `Starred ${row.company}` : `Unstarred ${row.company}`);
    if (tab === "starred" && !starred) void load();
  }

  async function starSelected() {
    const list = Array.from(selected.values()).filter((r) => !r.starred);
    if (list.length === 0) { toast(true, "Already starred"); return; }
    const results = await Promise.all(list.map((row) => fetch("/api/sdr/intelligence/star", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ref: row.ref, starred: true }) }).then((r) => r.ok).catch(() => false)));
    const ok = results.filter(Boolean).length;
    if (ok < list.length) toast(false, `Starred ${ok} of ${list.length}`); else toast(true, `Starred ${ok} account${ok === 1 ? "" : "s"}`);
    setSelected(new Map());
    void load();
  }

  function openAdd(list: Row[]) {
    if (list.length === 0) return;
    if (demo) { toast(false, "These are sample accounts. Signals for your own accounts can be added to watchlists."); return; }
    setAddRefs({ refs: list.map((r) => r.ref), label: list.length === 1 ? list[0].company : `${list.length} accounts` });
  }

  function chooseTab(k: string) { setTab(k); setPage(1); setSelected(new Map()); }
  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "name" ? "asc" : "desc"); }
    setPage(1);
  }

  const pageAll = rows.length > 0 && rows.every((r) => selected.has(r.ref));
  const pageSome = rows.some((r) => selected.has(r.ref));
  const togglePage = () => setSelected((s) => { const n = new Map(s); for (const r of rows) { if (pageAll) n.delete(r.ref); else n.set(r.ref, r); } return n; });
  const toggleOne = (r: Row) => setSelected((s) => { const n = new Map(s); if (n.has(r.ref)) n.delete(r.ref); else n.set(r.ref, r); return n; });

  const s = stats;
  const cards: Array<{ key: string; label: string; value: number; icon: LucideIcon; tone: string }> = [
    { key: "all", label: "Total Accounts", value: s?.total ?? 0, icon: Building2, tone: "bg-blue-50 text-blue-600" },
    { key: "funding", label: "Funding", value: s?.funding ?? 0, icon: DollarSign, tone: "bg-amber-50 text-amber-500" },
    { key: "hiring", label: "Hiring", value: s?.hiring ?? 0, icon: Users, tone: "bg-blue-50 text-blue-600" },
    { key: "scaling", label: "Scaling Signal", value: s?.scaling ?? 0, icon: TrendingUp, tone: "bg-emerald-50 text-emerald-600" },
    { key: "ma", label: "M&A", value: s?.ma ?? 0, icon: GitMerge, tone: "bg-rose-50 text-rose-500" },
    { key: "firing", label: "Firing", value: s?.firing ?? 0, icon: AlertTriangle, tone: "bg-rose-50 text-rose-600" },
  ];
  const tabs: Array<{ key: string; label: string; count: number }> = [
    { key: "all", label: "All Accounts", count: s?.total ?? 0 },
    { key: "funding", label: "Funding", count: s?.funding ?? 0 },
    { key: "hiring", label: "Hiring", count: s?.hiring ?? 0 },
    { key: "scaling", label: "Scaling", count: s?.scaling ?? 0 },
    { key: "ma", label: "M&A", count: s?.ma ?? 0 },
    { key: "firing", label: "Firing", count: s?.firing ?? 0 },
  ];
  const rangeLabel = RANGES.find((r) => r.days === days)?.label || `Last ${days} days`;
  const filterCount = (industry !== ALL_I ? 1 : 0) + (location !== ALL_L ? 1 : 0);
  const th = "px-3 py-3 text-left text-[12.5px] font-semibold text-slate-500 whitespace-nowrap";
  const acctHref = (r: { domain: string; projectId: string }) => `${ae ? "/ae/accounts" : "/accounts"}/${encodeURIComponent(r.domain)}?p=${encodeURIComponent(r.projectId)}`;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div className="flex items-start gap-4 min-w-0">
          <span className="w-14 h-14 rounded-2xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0"><Radar size={26} strokeWidth={1.8} /></span>
          <div className="min-w-0">
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{ae ? "Live Signals" : "Account Intelligence"}</h1>
            <p className="text-[15px] text-slate-500 mt-1">{ae ? "Accounts scored from live signals — funding, hiring, scaling, M&A and layoffs." : "Stay ahead with real-time signals, news and insights on your target accounts."}</p>
            {(fDomain || fCompany) && (
              <span className="mt-2.5 inline-flex items-center gap-2 h-8 pl-3 pr-1.5 rounded-lg bg-[#FEF3EE] border border-[#FDDECB] text-[13px] font-medium text-[#C94C1E]">
                Showing signals for {fCompany || fDomain}
                {onClearFilter && <button type="button" onClick={onClearFilter} aria-label="Show all signals" className="w-6 h-6 grid place-items-center rounded-md hover:bg-white"><X size={14} /></button>}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-3">
            <div className="relative">
              <button type="button" onClick={() => setRangeOpen((o) => !o)} className="inline-flex items-center gap-2.5 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-700 hover:bg-slate-50">
                <CalendarDays size={16} className="text-slate-500" />{rangeLabel}<ChevronDown size={15} className="text-slate-400" />
              </button>
              <Popover open={rangeOpen} onClose={() => setRangeOpen(false)} className="right-0 w-44 py-1">
                {RANGES.map((r) => (
                  <button key={r.days} type="button" onClick={() => { setDays(r.days); setPage(1); setRangeOpen(false); }}
                    className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", r.days === days ? "font-semibold text-slate-900" : "text-slate-700")}>{r.label}</button>
                ))}
              </Popover>
            </div>
            <button type="button" disabled={loading} onClick={() => void load(true)} className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#C94C1E] text-white text-[14px] font-semibold hover:bg-[#A93D18] shadow-sm disabled:opacity-70">
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />Refresh Now
            </button>
            <HeadCorner />
          </div>
          <span className="text-[12px] text-slate-500" title={collectedAt ? `Signals last collected ${new Date(collectedAt).toLocaleString("en-GB")}` : undefined}>
            Last updated: {fetchedAt ? fetchedAt.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "—"}
          </span>
        </div>
      </div>

      {demo && !loading && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">Sample signals — news and signals for your own accounts will appear here once they’ve been collected.</div>}

      <div className="grid grid-cols-2 @min-[820px]:grid-cols-3 @min-[1100px]:grid-cols-6 gap-4 mb-5">
        {cards.map((c) => (
          <button key={c.key} type="button" onClick={() => { chooseTab(c.key); tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            className={cx("@container flex items-center gap-4 bg-white rounded-2xl border px-4 py-4 text-left hover:border-slate-300 transition-colors min-w-0", tab === c.key ? "border-[#F3B79B]" : "border-slate-200/80")}>
            <span className={cx("hidden @min-[170px]:grid w-12 h-12 rounded-xl place-items-center shrink-0", c.tone)}><c.icon size={24} strokeWidth={1.8} /></span>
            <span className="min-w-0">
              <span className="block text-[13.5px] text-slate-600 truncate">{c.label}</span>
              <span className="block text-[26px] leading-tight font-bold text-slate-900 tabular-nums">{loading && !s ? "—" : c.value.toLocaleString("en-US")}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-5 @min-[1060px]:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] mb-5">
        <section className="bg-white rounded-2xl border border-slate-200/80 px-5 pt-4 pb-2 min-w-0">
          <h2 className="text-[17px] font-bold text-slate-900">Top News</h2>
          <p className="text-[13px] text-slate-500 mt-0.5 mb-2">Latest and most relevant news from your target accounts.</p>
          {news.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-slate-500">{loading ? "Loading…" : `No news in the ${rangeLabel.toLowerCase()}.`}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {news.map((n, i) => (
                <li key={`${n.domain}-${i}`} className="flex items-center gap-4 py-3">
                  <Logo domain={n.domain} name={n.company} size={44} rounded="rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-medium text-slate-900 truncate" title={n.title}>{n.title}</p>
                    <p className="text-[13px] text-slate-500 truncate"><Link href={acctHref(n)} className="hover:text-[#C94C1E]">{n.company}</Link> | {ago(n.at)}</p>
                  </div>
                  <span className="hidden @min-[820px]:inline-flex"><CatChip cat={n.cat} /></span>
                  {n.url
                    ? <a href={n.url} target="_blank" rel="noopener noreferrer" aria-label="Open article" className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"><ExternalLink size={17} /></a>
                    : <span className="w-9 shrink-0" />}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 px-5 pt-4 pb-2 min-w-0">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[17px] font-bold text-slate-900">Accounts to Watch</h2>
            <button type="button" onClick={() => { chooseTab("all"); setSort("signals"); setDir("desc"); tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="text-[13px] font-semibold text-blue-600 hover:text-blue-700">View all</button>
          </div>
          {watch.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-slate-500">{loading ? "Loading…" : "No accounts with signals yet."}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {watch.map((w) => (
                <li key={w.ref}>
                  <Link href={acctHref(w)} className="flex items-center gap-3 py-3 group">
                    <Logo domain={w.domain} name={w.company} size={40} rounded="rounded-xl" />
                    <span className="min-w-0 flex-1 text-[14.5px] font-semibold text-slate-900 truncate group-hover:text-[#C94C1E]">{w.company}</span>
                    <CatChip cat={w.cat} />
                    <span className="inline-flex items-center gap-1 text-[13px] text-slate-600 whitespace-nowrap ml-2">{w.signals} signal{w.signals === 1 ? "" : "s"}<ChevronRight size={15} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section ref={tableRef} className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] scroll-mt-4">
        <div className="flex flex-wrap items-center gap-2.5 px-4 pt-4 pb-3">
          {tabs.map((t) => (
            <button key={t.key} type="button" onClick={() => chooseTab(t.key)}
              className={cx("h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === t.key ? "border-[#F3B79B] bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
              {t.label} ({t.count.toLocaleString("en-US")})
            </button>
          ))}
          <span className="hidden @min-[1060px]:block w-px h-6 bg-slate-200 mx-1" />
          <button type="button" onClick={() => chooseTab("starred")} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === "starred" ? "border-[#F3B79B] bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            <Star size={15} />Starred ({(s?.starred ?? 0).toLocaleString("en-US")})
          </button>
          <button type="button" onClick={() => chooseTab("none")} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === "none" ? "border-[#F3B79B] bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            <Unplug size={15} />No Signals ({(s?.none ?? 0).toLocaleString("en-US")})
          </button>
          <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
            <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-0">
              <Search size={15} className="text-slate-400 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, domains, or keywords..." className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none" />
            </label>
            <div className="relative">
              <button type="button" onClick={() => setFiltersOpen((o) => !o)} className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border bg-white text-[13.5px] font-semibold", filterCount ? "border-[#C94C1E] text-[#C94C1E]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
                <Filter size={15} />Filters{filterCount ? ` (${filterCount})` : ""}
              </button>
              <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} className="right-0 w-72 p-4 space-y-3">
                <div>
                  <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Industry</p>
                  <SelectPill options={[ALL_I, ...facets.industries]} value={industry} onChange={(v) => { setIndustry(v); setPage(1); }} />
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Location</p>
                  <SelectPill options={[ALL_L, ...facets.locations]} value={location} onChange={(v) => { setLocation(v); setPage(1); }} />
                </div>
                <button type="button" onClick={() => { setIndustry(ALL_I); setLocation(ALL_L); setPage(1); }} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline">Reset filters</button>
              </Popover>
            </div>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 mx-4 mb-3 px-4 py-2.5 rounded-xl bg-[#FEF3EE] border border-[#FDDECB] text-[13px]">
            <span className="font-semibold text-[#A93D18]">{selected.size} selected</span>
            {!ae && <button type="button" onClick={() => openAdd(Array.from(selected.values()))} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#C94C1E]"><ListPlus size={15} />Add to watchlist</button>}
            <button type="button" onClick={() => void starSelected()} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#C94C1E]"><Star size={15} />Star</button>
            <button type="button" onClick={() => setSelected(new Map())} className="ml-auto font-semibold text-slate-500 hover:text-slate-800">Clear</button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] min-w-[1100px]">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50/50">
                <th className="pl-5 pr-2 py-3 w-10"><Checkbox checked={pageAll} indeterminate={!pageAll && pageSome} onChange={togglePage} label="Select page" /></th>
                <th className={th}><SortHead label="Account" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} /></th>
                <th className={th}>Industry</th>
                <th className={th}>Location</th>
                <th className={th}>Employees</th>
                <th className={th}><SortHead label="Last Signal" active={sort === "last"} dir={dir} onClick={() => sortBy("last")} /></th>
                <th className={th}><SortHead label={`Signals (${days}d)`} active={sort === "signals"} dir={dir} onClick={() => sortBy("signals")} /></th>
                <th className={th}>Recent News / Insight</th>
                <th className="pr-5 py-3 text-right text-[12.5px] font-semibold text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={9} className="py-16 text-center text-slate-400"><Loader2 size={20} className="inline animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">No accounts here</p>
                  <p className="text-[13px] text-slate-500 mt-1">{tab === "starred" ? "Star accounts from the menu on each row to keep them here." : "Try another tab, range or search."}</p>
                </td></tr>
              ) : rows.map((r) => {
                const on = selected.has(r.ref);
                const shown = r.cats.slice(0, 3);
                const more = r.cats.length - shown.length;
                return (
                  <tr key={r.ref} className={cx("hover:bg-slate-50/70", on && "bg-[#FEF3EE]/50")}>
                    <td className="pl-5 pr-2 py-2.5"><Checkbox checked={on} onChange={() => toggleOne(r)} label={`Select ${r.company}`} /></td>
                    <td className="px-3 py-2.5">
                      <Link href={acctHref(r)} className="inline-flex items-center gap-3 min-w-0 max-w-[220px] group">
                        <Logo domain={r.domain} name={r.company} size={34} rounded="rounded-lg" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 font-semibold text-slate-900 truncate group-hover:text-[#C94C1E]">{r.company}{r.starred && <Star size={12} className="text-amber-400 fill-amber-400 shrink-0" />}</span>
                          <span className="block text-[12px] text-slate-500 truncate">{r.domain}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-[150px] truncate">{r.industry || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-[170px] truncate">{r.location || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{r.employees || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{r.lastSignalAt ? ago(r.lastSignalAt) : "—"}</td>
                    <td className="px-3 py-2.5">
                      {shown.length === 0 ? <span className="text-slate-400">—</span> : (
                        <div className="flex items-center gap-1.5">
                          {shown.map((c) => {
                            const Icon = CAT_ICON[c];
                            return <span key={c} title={`${CAT_LABEL[c]} · ${r.counts[c] || 0}`} className={cx("w-8 h-8 rounded-lg grid place-items-center", CAT_ICON_TONE[c])}><Icon size={16} /></span>;
                          })}
                          {more > 0 && <span title={r.cats.slice(3).map((c) => CAT_LABEL[c]).join(", ")} className="h-8 px-2 rounded-lg bg-slate-100 text-[12px] font-semibold text-slate-600 grid place-items-center">+{more}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 max-w-[320px]">
                      {r.recent ? (
                        <>
                          {r.recent.url
                            ? <a href={r.recent.url} target="_blank" rel="noopener noreferrer" className="block text-[13.5px] text-slate-800 truncate hover:text-[#C94C1E]" title={r.recent.title}>{r.recent.title}</a>
                            : <span className="block text-[13.5px] text-slate-800 truncate" title={r.recent.title}>{r.recent.title}</span>}
                          <span className="block text-[12px] text-slate-500">{ago(r.recent.at)}</span>
                        </>
                      ) : <span className="text-slate-400">No recent news</span>}
                    </td>
                    <td className="pr-5 py-2.5">
                      <div className="flex items-center justify-end gap-2">
                        <Link href={acctHref(r)} className="inline-flex items-center h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">View</Link>
                        <Kebab items={[
                          { label: r.starred ? "Unstar" : "Star", icon: Star, onClick: () => void setStar(r, !r.starred) },
                          ...(ae ? [] : [{ label: "Add to watchlist", icon: ListPlus, onClick: () => openAdd([r]) }]),
                          { label: "View account", icon: Eye, href: acctHref(r) },
                        ]} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100">
          <Pager page={page} total={total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} noun="accounts" />
        </div>
      </section>

      {addRefs && actor && (
        <AddToWatchlistModal actor={actor} refs={addRefs.refs} label={addRefs.label} onClose={() => setAddRefs(null)}
          onDone={(text) => { setAddRefs(null); setSelected(new Map()); toast(true, text); }} />
      )}
      {toastNode}
    </div>
  );
}
