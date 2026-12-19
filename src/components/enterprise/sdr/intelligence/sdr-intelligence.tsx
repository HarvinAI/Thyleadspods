"use client";

import { peekJson, rememberJson } from "@/lib/client-swr";

type IntelResp = Awaited<ReturnType<Response["json"]>>;
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle, Briefcase, Building2, CalendarDays, ChevronDown, DollarSign, ExternalLink, Eye, Filter, Laptop, ListPlus,
  Loader2, Newspaper, Radar, Search, Star, TrendingUp, Unplug, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { SelectPill, cx } from "@/components/enterprise/head/kit";
import AddToWatchlistModal from "@/components/enterprise/sdr/watchlists/add-to-watchlist-modal";
import { Checkbox, Kebab, Logo, Popover, SortHead, ago, readError, useToast } from "@/components/enterprise/sdr/watchlists/ui";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

type Cat = "funding" | "hiring" | "scaling" | "ma" | "firing" | "product" | "news";
type Row = {
  ref: string; projectId: string; domain: string; company: string; industry: string; location: string; employees: string;
  lastSignalAt: string | null; signalCount: number; cats: Cat[]; counts: Partial<Record<Cat, number>>;
  recent: { title: string; at: string; url: string } | null; starred: boolean;
};
type News = { title: string; url: string; source: string; at: string; cat: Cat; ref: string; company: string; domain: string; projectId: string };
type Mix = { cat: Cat; news: number; accounts: number };
type DetailItem = { title: string; url: string; source: string; snippet: string; at: string; cat: Cat };
type Detail = { account: { ref: string; projectId: string; domain: string; company: string; industry: string; location: string; employees: string; starred: boolean }; items: DetailItem[] };
type Stats = { total: number; funding: number; hiring: number; scaling: number; ma: number; firing: number; starred: number; none: number };

const CAT_LABEL: Record<Cat, string> = { funding: "Funding", hiring: "Hiring", scaling: "Scaling", ma: "M&A", firing: "Firing", product: "Product", news: "News" };
const CAT_CHIP: Record<Cat, string> = {
  funding: "bg-orange-50 text-orange-600", hiring: "bg-blue-50 text-blue-600", scaling: "bg-emerald-50 text-emerald-600",
  ma: "bg-indigo-50 text-indigo-600", firing: "bg-rose-50 text-rose-600", product: "bg-sky-50 text-sky-700", news: "bg-slate-100 text-slate-600",
};
const CAT_ICON: Record<Cat, LucideIcon> = { funding: DollarSign, hiring: Users, scaling: TrendingUp, ma: Briefcase, firing: AlertTriangle, product: Laptop, news: Newspaper };
const CAT_ORDER: Cat[] = ["funding", "hiring", "scaling", "ma", "firing", "product", "news"];
const GROUP_LABEL: Record<Cat, string> = { funding: "Funding", hiring: "Hiring", scaling: "Scaling & Expansion", ma: "M&A", firing: "Firing", product: "Product", news: "News" };
const CAT_HEX: Record<Cat, string> = { funding: "#C2532B", hiring: "#4BA3E3", scaling: "#52B788", ma: "#E07B3F", firing: "#E5484D", product: "#6E7FD8", news: "#94A3B8" };
const GROUP_TONE: Record<Cat, { band: string; icon: string; text: string }> = {
  funding: { band: "bg-orange-50/70", icon: "bg-orange-100 text-orange-600", text: "text-orange-600" },
  hiring: { band: "bg-blue-50/70", icon: "bg-blue-100 text-blue-600", text: "text-blue-600" },
  scaling: { band: "bg-emerald-50/70", icon: "bg-emerald-100 text-emerald-600", text: "text-emerald-600" },
  ma: { band: "bg-amber-50/70", icon: "bg-amber-100 text-amber-600", text: "text-amber-600" },
  firing: { band: "bg-rose-50/70", icon: "bg-rose-100 text-rose-600", text: "text-rose-600" },
  product: { band: "bg-indigo-50/70", icon: "bg-indigo-100 text-indigo-600", text: "text-indigo-600" },
  news: { band: "bg-slate-50", icon: "bg-slate-100 text-slate-600", text: "text-slate-600" },
};
const shortDate = (iso: string) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; };
const amountOf = (title: string) => (title.match(/[$₹€£]\s?\d[\d,.]*\s?(?:bn|mn|billion|million|crore|cr|[KMB])\b/i) || [""])[0].replace(/\s+/g, "");
const CAT_ICON_TONE: Record<Cat, string> = {
  funding: "bg-emerald-50 text-emerald-600", hiring: "bg-blue-50 text-blue-600", scaling: "bg-emerald-50 text-emerald-600",
  ma: "bg-violet-50 text-violet-600", firing: "bg-rose-50 text-rose-600", product: "bg-indigo-50 text-indigo-600", news: "bg-slate-100 text-slate-600",
};
const RANGES: Array<{ days: number; label: string }> = [{ days: 7, label: "Last 7 days" }, { days: 30, label: "Last 30 days" }, { days: 90, label: "Last 90 days" }, { days: 180, label: "Last 180 days" }];
const ALL_I = "All industries";
const ALL_L = "All locations";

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
  const [mix, setMix] = useState<Mix[]>([]);
  const [mixCat, setMixCat] = useState<Cat | "">("");
  const [mixOpen, setMixOpen] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState<string>("");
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
  const [selected, setSelected] = useState<Map<string, Row>>(new Map());
  const [addRefs, setAddRefs] = useState<{ refs: string[]; label: string } | null>(null);
  const tableRef = useRef<HTMLElement | null>(null);
  const [toastNode, toast] = useToast();

  useEffect(() => { const t = window.setTimeout(() => { setQd(q); }, 250); return () => window.clearTimeout(t); }, [q]);

  const load = useCallback(async (manual = false) => {
    if (!actor) return;
    const p = new URLSearchParams({ actor, days: String(days), tab, q: qd, sort, dir, all: "1" });
    if (industry !== ALL_I) p.set("industry", industry);
    if (location !== ALL_L) p.set("location", location);
    if (fDomain) p.set("domain", fDomain);
    if (fCompany) p.set("company", fCompany);
    const url = `/api/sdr/intelligence?${p.toString()}`;
    const apply = (j: IntelResp) => {
      setStats(j.stats);
      setNews(j.topNews || []);
      setMix(j.mix || []);
      setRows(j.rows || []);
      setTotal(Number(j.total) || 0);
      setFacets(j.facets || { industries: [], locations: [] });
      setDemo(!!j.demo);
      setCollectedAt(j.lastUpdated || null);
    };
    const hit = manual ? undefined : peekJson<IntelResp>(url);
    if (hit) { apply(hit); setLoading(false); } else setLoading(true);
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load Account Intelligence. Try again."));
      const j = await r.json();
      rememberJson(url, j);
      apply(j);
      setFetchedAt(new Date());
      if (manual) toast(true, "Signals refreshed.");
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load Account Intelligence. Try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, days, tab, qd, sort, dir, industry, location, toast, fDomain, fCompany]);

  async function openDetail(ref: string) {
    if (!ref || !actor) return;
    setDetailLoading(ref);
    try {
      const p = new URLSearchParams({ actor, detail: ref });
      if (fDomain) p.set("domain", fDomain);
      if (fCompany) p.set("company", fCompany);
      const r = await fetch(`/api/sdr/intelligence?${p.toString()}`, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load this account's news. Try again."));
      setDetail(await r.json());
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load this account's news. Try again.");
    } finally {
      setDetailLoading("");
    }
  }

  useEffect(() => { void load(); }, [load]);

  async function setStar(row: Row, starred: boolean) {
    const flip = (v: boolean) => setRows((rs) => rs.map((r) => (r.ref === row.ref ? { ...r, starred: v } : r)));
    flip(starred);
    setStats((s) => (s ? { ...s, starred: Math.max(0, s.starred + (starred ? 1 : -1)) } : s));
    const r = await fetch("/api/sdr/intelligence/star", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ref: row.ref, starred }) });
    if (!r.ok) {
      flip(!starred);
      setStats((s) => (s ? { ...s, starred: Math.max(0, s.starred + (starred ? -1 : 1)) } : s));
      toast(false, await readError(r, "Couldn't update the star. Try again."));
      return;
    }
    toast(true, starred ? `Starred ${row.company}` : `Unstarred ${row.company}`);
    if (tab === "starred" && !starred) void load();
  }

  async function starSelected() {
    const list = Array.from(selected.values()).filter((r) => !r.starred);
    if (list.length === 0) { toast(true, "These accounts are already starred."); return; }
    const results = await Promise.all(list.map((row) => fetch("/api/sdr/intelligence/star", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ref: row.ref, starred: true }) }).then((r) => r.ok).catch(() => false)));
    const ok = results.filter(Boolean).length;
    if (ok < list.length) toast(false, `Starred ${ok} of ${list.length}`); else toast(true, `Starred ${ok} account${ok === 1 ? "" : "s"}`);
    setSelected(new Map());
    void load();
  }

  function openAdd(list: Row[]) {
    if (list.length === 0) return;
    if (demo) { toast(false, "These are sample accounts. You can add your own accounts to watchlists."); return; }
    setAddRefs({ refs: list.map((r) => r.ref), label: list.length === 1 ? list[0].company : `${list.length} accounts` });
  }

  function chooseTab(k: string) { setTab(k); setSelected(new Map()); }
  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "name" ? "asc" : "desc"); }
  }

  const pageAll = rows.length > 0 && rows.every((r) => selected.has(r.ref));
  const pageSome = rows.some((r) => selected.has(r.ref));
  const togglePage = () => setSelected((s) => { const n = new Map(s); for (const r of rows) { if (pageAll) n.delete(r.ref); else n.set(r.ref, r); } return n; });
  const toggleOne = (r: Row) => setSelected((s) => { const n = new Map(s); if (n.has(r.ref)) n.delete(r.ref); else n.set(r.ref, r); return n; });

  const s = stats;
  const cards: Array<{ key: string; label: string; value: number; icon: LucideIcon; tone: string }> = [
    { key: "all", label: "Total accounts", value: s?.total ?? 0, icon: Building2, tone: "bg-blue-50 text-blue-600" },
    { key: "funding", label: "Funding", value: s?.funding ?? 0, icon: DollarSign, tone: "bg-amber-50 text-amber-500" },
    { key: "hiring", label: "Hiring", value: s?.hiring ?? 0, icon: Users, tone: "bg-blue-50 text-blue-600" },
    { key: "scaling", label: "Scaling", value: s?.scaling ?? 0, icon: TrendingUp, tone: "bg-emerald-50 text-emerald-600" },
    { key: "ma", label: "M&A", value: s?.ma ?? 0, icon: Briefcase, tone: "bg-rose-50 text-rose-500" },
    { key: "firing", label: "Firing", value: s?.firing ?? 0, icon: AlertTriangle, tone: "bg-rose-50 text-rose-600" },
  ];
  const tabs: Array<{ key: string; label: string; count: number }> = [
    { key: "all", label: "All accounts", count: s?.total ?? 0 },
    { key: "funding", label: "Funding", count: s?.funding ?? 0 },
    { key: "hiring", label: "Hiring", count: s?.hiring ?? 0 },
    { key: "scaling", label: "Scaling", count: s?.scaling ?? 0 },
    { key: "ma", label: "M&A", count: s?.ma ?? 0 },
    { key: "firing", label: "Firing", count: s?.firing ?? 0 },
  ];
  const rangeLabel = RANGES.find((r) => r.days === days)?.label || `Last ${days} days`;
  const groups = CAT_ORDER.filter((c) => !mixCat || c === mixCat).map((c) => {
    const items = news.filter((n) => n.cat === c);
    return { cat: c, items, accounts: new Set(items.map((n) => n.ref)).size };
  }).filter((g) => g.items.length > 0);
  const mixShown = mix.filter((m) => !mixCat || m.cat === mixCat);
  const mixTotal = mixShown.reduce((n, m) => n + m.news, 0);
  const donut = mixShown.reduce<Array<Mix & { start: number; len: number }>>((acc, m) => {
    const start = acc.length ? acc[acc.length - 1].start + acc[acc.length - 1].len : 0;
    return [...acc, { ...m, start, len: mixTotal ? (m.news / mixTotal) * 100 : 0 }];
  }, []);
  const detailCats = detail ? CAT_ORDER.map((c) => [c, detail.items.filter((i) => i.cat === c).length] as [Cat, number]).filter(([, n]) => n > 0) : [];
  const filterCount = (industry !== ALL_I ? 1 : 0) + (location !== ALL_L ? 1 : 0);
  const th = "px-3 py-3 text-left text-[12.5px] font-semibold text-slate-500 whitespace-nowrap";
  const acctHref = (r: { domain: string; projectId: string }) => `${ae ? "/ae/accounts" : "/accounts"}/${encodeURIComponent(r.domain)}?p=${encodeURIComponent(r.projectId)}`;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-14 h-14 rounded-2xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0"><Radar size={26} strokeWidth={1.8} /></span>
          <div className="min-w-0">
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{ae ? "Live signals" : "Account Intelligence"}</h1>
            <p className="text-[15px] text-slate-500 mt-1">{ae ? "Accounts scored on live buying signals: funding, hiring, expansion, M&A and layoffs." : "Track buying signals across your accounts and act while they're still timely."}</p>
            {(fDomain || fCompany) && (
              <span className="mt-2.5 inline-flex items-center gap-2 h-8 pl-3 pr-1.5 rounded-lg bg-[#FAEFF1] border border-[#F2D6DA] text-[13px] font-medium text-[#8B2E3A]">
                Showing signals for {fCompany || fDomain}
                {onClearFilter && <button type="button" onClick={onClearFilter} aria-label="Show all signals" className="w-6 h-6 grid place-items-center rounded-md hover:bg-white"><X size={14} /></button>}
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-3">
            <div className="relative">
              <button type="button" onClick={() => setRangeOpen((o) => !o)} className="inline-flex items-center gap-2.5 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-700 hover:bg-slate-50">
                <CalendarDays size={16} className="text-slate-500" />{rangeLabel}<ChevronDown size={15} className="text-slate-400" />
              </button>
              <Popover open={rangeOpen} onClose={() => setRangeOpen(false)} className="right-0 w-44 py-1">
                {RANGES.map((r) => (
                  <button key={r.days} type="button" onClick={() => { setDays(r.days); setRangeOpen(false); }}
                    className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", r.days === days ? "font-semibold text-slate-900" : "text-slate-700")}>{r.label}</button>
                ))}
              </Popover>
            </div>
            <HeadCorner />
          </div>
          <span className="text-[12px] text-slate-500" title={collectedAt ? `Signals last collected ${new Date(collectedAt).toLocaleString("en-GB")}` : undefined}>
            Updated {fetchedAt ? fetchedAt.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "—"}
          </span>
        </div>
      </div>

      {demo && !loading && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">These are sample signals. News and signals for your own accounts will appear here once collected.</div>}

      <div className="grid grid-cols-2 @min-[820px]:grid-cols-3 @min-[1100px]:grid-cols-6 gap-4 mb-5">
        {cards.map((c) => (
          <button key={c.key} type="button" onClick={() => { chooseTab(c.key); tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            className={cx("@container flex items-center gap-4 bg-white rounded-2xl border px-4 py-4 text-left hover:border-slate-300 transition-colors min-w-0", tab === c.key ? "border-[#E3AEB5]" : "border-slate-200/80")}>
            <span className={cx("grid w-11 h-11 rounded-xl place-items-center shrink-0", c.tone)}><c.icon size={21} strokeWidth={1.8} /></span>
            <span className="min-w-0">
              <span className="block text-[13.5px] text-slate-600 truncate">{c.label}</span>
              <span className="block text-[26px] leading-tight font-bold text-slate-900 tabular-nums">{loading && !s ? "—" : c.value.toLocaleString("en-US")}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-5 @min-[1060px]:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] mb-5">
        <section className="bg-white rounded-2xl border border-slate-200/80 min-w-0 flex flex-col">
          <div className="flex items-baseline gap-2.5 px-5 pt-4 pb-3 border-b border-slate-100">
            <h2 className="text-[19px] font-bold text-slate-900">Top News</h2>
            <span className="text-[13px] text-slate-500">{rangeLabel.toLowerCase()}</span>
          </div>
          {groups.length === 0 ? (
            <p className="py-16 text-center text-[13px] text-slate-500">{loading ? "Loading…" : `No news in the ${rangeLabel.toLowerCase()}.`}</p>
          ) : (
            <div className="max-h-[520px] overflow-y-auto px-4 py-4 space-y-3">
              {groups.map((g) => {
                const Icon = CAT_ICON[g.cat];
                const tone = GROUP_TONE[g.cat];
                return (
                  <div key={g.cat} className="space-y-2">
                    <div className={cx("flex items-center gap-3 rounded-xl px-4 py-3", tone.band)}>
                      <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", tone.icon)}><Icon size={18} /></span>
                      <span className={cx("text-[16px] font-bold", tone.text)}>{GROUP_LABEL[g.cat]}</span>
                      <span className="text-[13px] text-slate-500">{g.items.length} news · {g.accounts} account{g.accounts === 1 ? "" : "s"}</span>
                    </div>
                    {g.items.map((n, k) => (
                      <div key={`${n.ref}-${k}`} className="flex items-center gap-3.5 rounded-xl border border-slate-200/80 px-4 py-3">
                        <Logo domain={n.domain} name={n.company} size={36} rounded="rounded-lg" />
                        <button type="button" onClick={() => void openDetail(n.ref)} className="min-w-0 flex-1 text-left group">
                          <span className="flex items-center gap-2 text-[14.5px] font-semibold text-slate-900 group-hover:text-[#8B2E3A]">
                            <span className="truncate">{n.company}</span>
                            {detailLoading === n.ref && <Loader2 size={13} className="animate-spin text-slate-400 shrink-0" />}
                          </span>
                          <span className="block text-[13px] text-slate-500 truncate" title={n.title}>{n.title}</span>
                        </button>
                        <span className="hidden @min-[820px]:block text-[12px] text-slate-400 whitespace-nowrap">{ago(n.at)}</span>
                        {n.url
                          ? <a href={n.url} target="_blank" rel="noopener noreferrer" aria-label="Open article" className="w-9 h-9 grid place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-800 shrink-0"><ExternalLink size={16} /></a>
                          : <span className="w-9 shrink-0" />}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 min-w-0 flex flex-col">
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-100">
            <h2 className="text-[19px] font-bold text-slate-900">News Mix</h2>
            <div className="relative">
              <button type="button" onClick={() => setMixOpen((o) => !o)} className={cx("inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-[13px] font-medium", mixCat ? "border-[#8B2E3A] text-[#8B2E3A]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
                {mixCat ? GROUP_LABEL[mixCat] : "Filter"}<ChevronDown size={14} />
              </button>
              <Popover open={mixOpen} onClose={() => setMixOpen(false)} className="right-0 w-52 py-1">
                <button type="button" onClick={() => { setMixCat(""); setMixOpen(false); }} className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", !mixCat ? "font-semibold text-slate-900" : "text-slate-700")}>All news</button>
                {mix.map((m) => (
                  <button key={m.cat} type="button" onClick={() => { setMixCat(m.cat); setMixOpen(false); }} className={cx("flex items-center gap-2 w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", mixCat === m.cat ? "font-semibold text-slate-900" : "text-slate-700")}>
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: CAT_HEX[m.cat] }} />{GROUP_LABEL[m.cat]}
                  </button>
                ))}
              </Popover>
            </div>
          </div>
          {mixShown.length === 0 ? (
            <p className="py-16 text-center text-[13px] text-slate-500">{loading ? "Loading…" : "No news to chart yet."}</p>
          ) : (
            <div className="flex-1 flex flex-col px-5 py-5">
              <div className="flex-1 min-h-[240px] relative">
                <div className="absolute inset-0 grid place-items-center">
                <div className="relative h-full max-h-[360px] aspect-square">
                  <svg viewBox="0 0 42 42" className="w-full h-full -rotate-90">
                    <circle cx="21" cy="21" r="15.915" fill="none" stroke="currentColor" strokeWidth="5" className="text-slate-100" />
                    {donut.map((d) => (
                      <circle key={d.cat} cx="21" cy="21" r="15.915" fill="none" stroke={CAT_HEX[d.cat]} strokeWidth="5" strokeDasharray={`${d.len} ${100 - d.len}`} strokeDashoffset={-d.start}>
                        <title>{`${GROUP_LABEL[d.cat]}: ${d.news} news`}</title>
                      </circle>
                    ))}
                  </svg>
                  <div className="absolute inset-0 grid place-items-center text-center">
                    <div>
                      <p className="text-[46px] leading-none font-bold text-slate-900 tabular-nums">{mixTotal.toLocaleString("en-US")}</p>
                      <p className="text-[14px] text-slate-500 mt-2">total news</p>
                    </div>
                  </div>
                </div>
                </div>
              </div>
              <ul className="pt-4 divide-y divide-slate-100">
                {mixShown.map((m) => (
                  <li key={m.cat}>
                    <button type="button" onClick={() => setMixCat(mixCat === m.cat ? "" : m.cat)} className="flex items-center gap-3 w-full py-2.5 text-left hover:bg-slate-50/70 rounded-md px-1">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: CAT_HEX[m.cat] }} />
                      <span className="flex-1 min-w-0 text-[14px] text-slate-800 truncate">{GROUP_LABEL[m.cat]}</span>
                      <span className="text-[12.5px] text-slate-400 whitespace-nowrap w-16 text-right">{m.accounts} acct</span>
                      <span className="text-[14px] font-bold text-slate-900 tabular-nums w-8 text-right">{m.news}</span>
                      <span className="text-[12.5px] text-slate-400">news</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section ref={tableRef} className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] scroll-mt-4">
        <div className="flex flex-wrap items-center gap-2.5 px-4 pt-4 pb-3">
          {tabs.map((t) => (
            <button key={t.key} type="button" onClick={() => chooseTab(t.key)}
              className={cx("h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === t.key ? "border-[#E3AEB5] bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
              {t.label} ({t.count.toLocaleString("en-US")})
            </button>
          ))}
          <span className="hidden @min-[1060px]:block w-px h-6 bg-slate-200 mx-1" />
          <button type="button" onClick={() => chooseTab("starred")} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === "starred" ? "border-[#E3AEB5] bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            <Star size={15} />Starred ({(s?.starred ?? 0).toLocaleString("en-US")})
          </button>
          <button type="button" onClick={() => chooseTab("none")} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border text-[13.5px] whitespace-nowrap", tab === "none" ? "border-[#E3AEB5] bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            <Unplug size={15} />No Signals ({(s?.none ?? 0).toLocaleString("en-US")})
          </button>
          <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
            <label className="flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-0">
              <Search size={15} className="text-slate-400 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, domains or keywords" className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none" />
            </label>
            <div className="relative">
              <button type="button" onClick={() => setFiltersOpen((o) => !o)} className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border bg-white text-[13.5px] font-semibold", filterCount ? "border-[#8B2E3A] text-[#8B2E3A]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
                <Filter size={15} />Filters{filterCount ? ` (${filterCount})` : ""}
              </button>
              <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} className="right-0 w-72 p-4 space-y-3">
                <div>
                  <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Industry</p>
                  <SelectPill options={[ALL_I, ...facets.industries]} value={industry} onChange={(v) => setIndustry(v)} />
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Location</p>
                  <SelectPill options={[ALL_L, ...facets.locations]} value={location} onChange={(v) => setLocation(v)} />
                </div>
                <button type="button" onClick={() => { setIndustry(ALL_I); setLocation(ALL_L); }} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Reset filters</button>
              </Popover>
            </div>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 mx-4 mb-3 px-4 py-2.5 rounded-xl bg-[#FAEFF1] border border-[#F2D6DA] text-[13px]">
            <span className="font-semibold text-[#70232E]">{selected.size} selected</span>
            {!ae && <button type="button" onClick={() => openAdd(Array.from(selected.values()))} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#8B2E3A]"><ListPlus size={15} />Add to watchlist</button>}
            <button type="button" onClick={() => void starSelected()} className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#8B2E3A]"><Star size={15} />Star</button>
            <button type="button" onClick={() => setSelected(new Map())} className="ml-auto font-semibold text-slate-500 hover:text-slate-800">Clear</button>
          </div>
        )}

        <div className="overflow-auto h-[352px] border-b border-slate-100 rounded-b-2xl">
          <table className="w-full text-[13.5px] min-w-[1100px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-y border-slate-200 bg-slate-50">
                <th className="pl-5 pr-2 py-3 w-10"><Checkbox checked={pageAll} indeterminate={!pageAll && pageSome} onChange={togglePage} label="Select all" /></th>
                <th className={th}><SortHead label="Account" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} /></th>
                <th className={th}>Industry</th>
                <th className={th}>Location</th>
                <th className={th}>Employees</th>
                <th className={th}><SortHead label="Last signal" active={sort === "last"} dir={dir} onClick={() => sortBy("last")} /></th>
                <th className={th}><SortHead label={`Signals (${days}d)`} active={sort === "signals"} dir={dir} onClick={() => sortBy("signals")} /></th>
                <th className={th}>Recent news</th>
                <th className="pr-5 py-3 text-right text-[12.5px] font-semibold text-slate-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={9} className="py-16 text-center text-slate-400"><Loader2 size={20} className="inline animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">No accounts here</p>
                  <p className="text-[13px] text-slate-500 mt-1">{tab === "starred" ? "Star accounts from the row menu to keep them here." : "Try another tab, range or search."}</p>
                </td></tr>
              ) : rows.map((r) => {
                const on = selected.has(r.ref);
                const shown = r.cats.slice(0, 3);
                const more = r.cats.length - shown.length;
                return (
                  <tr key={r.ref} className={cx(on ? "bg-[var(--select-soft)] hover:bg-[#8B2E3A]/[0.1]" : "hover:bg-slate-50/70")}>
                    <td className="pl-5 pr-2 py-2.5"><Checkbox checked={on} onChange={() => toggleOne(r)} label={`Select ${r.company}`} /></td>
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => void openDetail(r.ref)} className="inline-flex items-center gap-3 min-w-0 max-w-[220px] text-left group">
                        <Logo domain={r.domain} name={r.company} size={34} rounded="rounded-lg" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 font-semibold text-slate-900 truncate group-hover:text-[#8B2E3A]">{r.company}{r.starred && <Star size={12} className="text-amber-400 fill-amber-400 shrink-0" />}{detailLoading === r.ref && <Loader2 size={12} className="animate-spin text-slate-400 shrink-0" />}</span>
                          <span className="block text-[12px] text-slate-500 truncate">{r.domain}</span>
                        </span>
                      </button>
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
                            ? <a href={r.recent.url} target="_blank" rel="noopener noreferrer" className="block text-[13.5px] text-slate-800 truncate hover:text-[#8B2E3A]" title={r.recent.title}>{r.recent.title}</a>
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
        <p className="px-5 py-3 text-[12.5px] text-slate-500">{total.toLocaleString("en-US")} account{total === 1 ? "" : "s"}</p>
      </section>

      {detail && (
        <div className="fixed inset-0 z-[70] bg-slate-900/40 grid place-items-center p-4" onMouseDown={() => setDetail(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[680px] max-h-[88vh] flex flex-col" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={`${detail.account.company} news`}>
            <div className="flex items-start gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
              <Logo domain={detail.account.domain} name={detail.account.company} size={52} rounded="rounded-xl" />
              <div className="min-w-0 flex-1">
                <h2 className="text-[21px] font-bold text-slate-900 truncate">{detail.account.company}</h2>
                <p className="text-[13.5px] text-slate-500 truncate">{[detail.account.domain, detail.account.industry, detail.account.location].filter(Boolean).join(" · ")}</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setDetail(null)} className="w-9 h-9 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100 shrink-0"><X size={18} /></button>
            </div>
            {detailCats.length > 0 && (
              <div className="flex flex-wrap gap-2 px-6 py-3.5 border-b border-slate-100">
                {detailCats.map(([c, n]) => {
                  const Icon = CAT_ICON[c];
                  return <span key={c} className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[13px] font-semibold", CAT_CHIP[c])}><Icon size={14} />{GROUP_LABEL[c]} · {n}</span>;
                })}
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-slate-400 mb-3">{detail.items.length} news item{detail.items.length === 1 ? "" : "s"}</p>
              {detail.items.length === 0 ? (
                <p className="py-10 text-center text-[13px] text-slate-500">No news for this account yet.</p>
              ) : (
                <ul className="space-y-3">
                  {detail.items.map((it, k) => {
                    const amt = it.cat === "funding" || it.cat === "ma" ? amountOf(it.title) : "";
                    const body = (
                      <>
                        <div className="flex items-center justify-between gap-3 mb-1.5">
                          <span className={cx("inline-flex items-center h-6 px-2 rounded-md text-[12px] font-semibold", CAT_CHIP[it.cat])}>{GROUP_LABEL[it.cat]}</span>
                          <span className="text-[12px] text-slate-500 truncate">{[it.source, shortDate(it.at)].filter(Boolean).join(" · ")}</span>
                        </div>
                        <p className="text-[15px] font-semibold text-slate-900 leading-snug">{amt && <span className="text-orange-600 mr-1.5">{amt}</span>}{it.title}</p>
                        {it.snippet && <p className="text-[13px] text-slate-500 mt-1 line-clamp-2">{it.snippet}</p>}
                      </>
                    );
                    return (
                      <li key={k}>
                        {it.url
                          ? <a href={it.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl border border-slate-200/80 px-4 py-3.5 hover:border-slate-300 hover:bg-slate-50/60">{body}</a>
                          : <div className="rounded-xl border border-slate-200/80 px-4 py-3.5">{body}</div>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-100">
              {!ae ? (
                <button type="button" onClick={() => { const a = detail.account; setDetail(null); if (demo) { toast(false, "These are sample accounts. You can add your own accounts to watchlists."); return; } setAddRefs({ refs: [a.ref], label: a.company }); }}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-amber-300 text-[13.5px] font-semibold text-amber-600 hover:bg-amber-50"><Star size={15} />Add to watchlist</button>
              ) : <span />}
              <Link href={acctHref(detail.account)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#7A2833]">Open account page<ExternalLink size={15} /></Link>
            </div>
          </div>
        </div>
      )}

      {addRefs && actor && (
        <AddToWatchlistModal actor={actor} refs={addRefs.refs} label={addRefs.label} onClose={() => setAddRefs(null)}
          onDone={(text) => { setAddRefs(null); setSelected(new Map()); toast(true, text); }} />
      )}
      {toastNode}
    </div>
  );
}
