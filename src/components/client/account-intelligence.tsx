"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Loader2, RefreshCw, ExternalLink, Search, DollarSign, Users as UsersIcon, TrendingUp, Briefcase, AlertTriangle, X, Newspaper, Plus, Star, Check, ChevronDown, Save, Flame, Clock, ArrowUpRight, Radio } from "lucide-react";

type WindowDays = 7 | 14 | 30 | 60;
const BATCH_SIZE = 40;

type NewsCategory = "funding" | "hiring" | "layoff" | "scaling" | "acquisition" | "product" | "other";

type NewsItem = {
  title: string;
  url: string;
  source: string;
  snippet: string;
  publishedAt: string;
  category: NewsCategory;
  score: number;
};

type AccountWithNews = {
  domain: string;
  company: string;
  industry: string;
  geo?: string;
  items: NewsItem[];
  fetchedAt: string | null;
  stale: boolean;
  error: string;
};

type Payload = {
  projectId: string;
  configured: boolean;
  providers?: string[];
  accounts: AccountWithNews[];
  totals: { accounts: number; withNews: number; stale: number };
  categoryCounts: Record<string, number>;
};

type SignalKey = "funding" | "scaling" | "hiring" | "acquisition" | "layoff";
type WeightKey = "funding" | "hiring" | "bulkHiring" | "expansion" | "firing";

const SIGNALS: Array<{ key: SignalKey; label: string; wkey: WeightKey; def: number; cat: NewsCategory; color: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
  { key: "funding", label: "Funding", wkey: "funding", def: 30, cat: "funding", color: "#6800FF", icon: DollarSign },
  { key: "hiring", label: "Hiring", wkey: "hiring", def: 20, cat: "hiring", color: "#0ea5e9", icon: UsersIcon },
  { key: "scaling", label: "Scaling & Expansion", wkey: "expansion", def: 40, cat: "scaling", color: "#10b981", icon: TrendingUp },
  { key: "acquisition", label: "M&A", wkey: "bulkHiring", def: 10, cat: "acquisition", color: "#8b3dff", icon: Briefcase },
  { key: "layoff", label: "Firing", wkey: "firing", def: -10, cat: "layoff", color: "#e11d48", icon: AlertTriangle },
];
const DEFAULT_WEIGHTS: Record<WeightKey, number> = { funding: 30, hiring: 20, bulkHiring: 10, expansion: 40, firing: -10 };
const SIGNAL_BY_KEY: Record<SignalKey, (typeof SIGNALS)[number]> = SIGNALS.reduce((m, s) => { m[s.key] = s; return m; }, {} as Record<SignalKey, (typeof SIGNALS)[number]>);
const FILTER_SIGNALS: SignalKey[] = ["funding", "scaling", "hiring", "acquisition"];

function extractAmount(text: string): string {
  if (!text) return "";
  const m = text.match(/(?:US\$|USD\s?|Rs\.?\s?|INR\s?|[$€£₹])\s?\d[\d,]*(?:\.\d+)?\s?(?:billion|million|crore|lakh|bn|mn|[bmk])?\b/i);
  if (!m) return "";
  return m[0].replace(/\s+/g, " ").replace(/^USD\s?/i, "$").replace(/^US\$/i, "$").trim();
}

function CompanyAvatar({ domain, company, size = 28 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const letter = (company || domain || "?").trim().charAt(0).toUpperCase();
  if (errored || !domain) {
    return (
      <span className="inline-flex items-center justify-center rounded-md bg-[#f0e6ff] text-[#6800FF] font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42 }}>{letter}</span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`https://logo.clearbit.com/${domain}`} alt="" width={size} height={size} className="rounded-md object-contain bg-white border border-slate-100 shrink-0" onError={() => setErrored(true)} />
  );
}

function fmtDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

type AcctScore = {
  account: AccountWithNews;
  perCat: Record<string, NewsItem[]>;
  score: number;
  signals: SignalKey[];
  latest: NewsItem | null;
};

type FeedItem = {
  account: AccountWithNews;
  item: NewsItem;
  sig: (typeof SIGNALS)[number];
  score: number;
  ts: number;
};

function timeAgo(ms: number): string {
  if (!ms) return "";
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return mins <= 1 ? "just now" : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  const wks = Math.floor(days / 7);
  return `${wks}w ago`;
}

export default function AccountIntelligence({ projectId, actorEmail, readOnly = false }: { projectId: string; actorEmail: string; readOnly?: boolean }) {
  const { data, loading, error, refresh: load } = useCachedFetch<Payload>(actorEmail ? `/api/accounts/intelligence?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}` : null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState("");
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<SignalKey | null>(null);
  const [windowDays, setWindowDays] = useState<WindowDays>(30);
  const [batch, setBatch] = useState<null | { current: number; total: number }>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [wlDomains, setWlDomains] = useState<string[] | null>(null);
  const [panelFilterOpen, setPanelFilterOpen] = useState(false);
  const [panelSignals, setPanelSignals] = useState<Set<SignalKey>>(new Set(FILTER_SIGNALS));
  const [chartSignal, setChartSignal] = useState<SignalKey | "all">("all");
  const [chartFilterOpen, setChartFilterOpen] = useState(false);
  const [geoFilter, setGeoFilter] = useState<string>("all");
  const [weights, setWeights] = useState<Record<WeightKey, number>>(DEFAULT_WEIGHTS);
  const [weightsDirty, setWeightsDirty] = useState(false);
  const [savingWeights, setSavingWeights] = useState(false);
  const cancelRef = useRef(false);
  const router = useRouter();

  const openAccount = useCallback((domain: string) => { if (domain) router.push(`/client/${projectId}/accounts/${encodeURIComponent(domain)}`); }, [router, projectId]);

  useEffect(() => {
    if (!actorEmail) return;
    void (async () => {
      try {
        const res = await fetch(`/api/accounts/signal-weights?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.ok && json.weights) setWeights({ ...DEFAULT_WEIGHTS, ...json.weights });
      } catch { /* keep defaults */ }
    })();
  }, [projectId, actorEmail]);

  async function saveWeights(accountScores?: Array<{ domain: string; score: number }>) {
    setSavingWeights(true);
    try {
      const res = await fetch(`/api/accounts/signal-weights`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, weights, accountScores: accountScores || [] }),
      });
      if (res.ok) {
        setWeightsDirty(false);
        setRefreshMsg("Weights saved — accounts re-ranked (updated in Data Building & Verified)");
        setTimeout(() => setRefreshMsg(""), 4000);
        try { window.dispatchEvent(new CustomEvent("accounts-scores-updated", { detail: { projectId, hard: true } })); } catch { /* noop */ }
      }
      else { const j = await res.json().catch(() => ({})); setRefreshMsg(j.error || "Save failed"); setTimeout(() => setRefreshMsg(""), 4000); }
    } finally { setSavingWeights(false); }
  }

  async function refresh(opts?: { force?: boolean; domains?: string[] }) {
    setRefreshing(true);
    setRefreshMsg("");
    try {
      const res = await fetch(`/api/accounts/intelligence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, actor: actorEmail, force: opts?.force, domains: opts?.domains, days: windowDays }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Refresh failed");
      if (json.refreshed === 0 && json.message) setRefreshMsg(json.message);
      else setRefreshMsg(`Refreshed ${json.refreshed}/${json.total} accounts · ${json.withNews || 0} with news${json.failed ? ` · ${json.failed} failed` : ""}`);
      await load();
    } catch (e) {
      setRefreshMsg(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(""), 6000);
    }
  }

  async function runBatchedRefresh(force: boolean) {
    if (!data) return;
    const domains = data.accounts.map((a) => a.domain).filter(Boolean);
    if (domains.length === 0) return;
    const chunks: string[][] = [];
    for (let i = 0; i < domains.length; i += BATCH_SIZE) chunks.push(domains.slice(i, i + BATCH_SIZE));
    cancelRef.current = false;
    setRefreshing(true);
    setRefreshMsg("");
    setBatch({ current: 0, total: chunks.length });
    let processed = 0, found = 0, failed = 0;
    for (let i = 0; i < chunks.length; i++) {
      if (cancelRef.current) break;
      setBatch({ current: i + 1, total: chunks.length });
      try {
        const res = await fetch(`/api/accounts/intelligence`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, actor: actorEmail, domains: chunks[i], force, days: windowDays }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Batch failed");
        processed += Number(json.refreshed || 0);
        found += Number(json.withNews || 0);
        failed += Number(json.failed || 0);
        await load();
      } catch {
        failed += chunks[i].length;
      }
    }
    const wasCancelled = cancelRef.current;
    setBatch(null);
    setRefreshing(false);
    setRefreshMsg(`${wasCancelled ? "Stopped" : "Done"} · ${processed}/${domains.length} processed · ${found} with news${failed ? ` · ${failed} failed` : ""}`);
    setTimeout(() => setRefreshMsg(""), 8000);
  }

  const cutoffMs = useMemo(() => Date.now() - windowDays * 86_400_000, [windowDays]);
  const isInWindow = useCallback((iso: string) => {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && t >= cutoffMs;
  }, [cutoffMs]);

  // Score every account from its in-window news using the per-signal weights.
  const scored = useMemo<AcctScore[]>(() => {
    if (!data) return [];
    return data.accounts.map((a) => {
      const inWin = a.items.filter((it) => isInWindow(it.publishedAt)).sort((x, y) => Date.parse(y.publishedAt || "") - Date.parse(x.publishedAt || ""));
      const perCat: Record<string, NewsItem[]> = {};
      for (const it of inWin) (perCat[it.category] ||= []).push(it);
      let raw = 0;
      let maxPos = 0;
      const signals: SignalKey[] = [];
      for (const s of SIGNALS) {
        const w = weights[s.wkey] ?? s.def;
        if (w > 0) maxPos += w * 2;
        const arr = perCat[s.cat] || [];
        if (arr.length) { raw += w * Math.min(arr.length, 2); signals.push(s.key); }
      }
      const score = maxPos > 0 ? Math.round(Math.max(0, Math.min(100, (raw / maxPos) * 100))) : 0;
      return { account: a, perCat, score, signals, latest: inWin[0] || null };
    });
  }, [data, isInWindow, weights]);

  const geoOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of scored) { const g = (a.account.geo || "").trim(); if (g) set.add(g); }
    return Array.from(set).sort((x, y) => x.localeCompare(y));
  }, [scored]);

  // Everything below respects the geo filter.
  const scopedScored = useMemo(() => geoFilter === "all" ? scored : scored.filter((a) => (a.account.geo || "") === geoFilter), [scored, geoFilter]);

  // Aggregate weightage stats per signal (top cards).
  const signalStats = useMemo(() => {
    const out: Record<SignalKey, { accounts: number; news: number }> = {
      funding: { accounts: 0, news: 0 }, scaling: { accounts: 0, news: 0 }, hiring: { accounts: 0, news: 0 }, acquisition: { accounts: 0, news: 0 }, layoff: { accounts: 0, news: 0 },
    };
    for (const a of scopedScored) for (const s of SIGNALS) {
      const n = (a.perCat[s.cat] || []).length;
      if (n > 0) { out[s.key].accounts += 1; out[s.key].news += n; }
    }
    return out;
  }, [scopedScored]);

  // Top-2 accounts per signal for the right-hand panel.
  const topBySignal = useMemo(() => {
    const out: Record<SignalKey, AcctScore[]> = { funding: [], scaling: [], hiring: [], acquisition: [], layoff: [] };
    for (const s of SIGNALS) {
      out[s.key] = scopedScored
        .filter((a) => (a.perCat[s.cat] || []).length > 0)
        .sort((x, y) => (y.perCat[s.cat] || []).length - (x.perCat[s.cat] || []).length || (Date.parse((y.perCat[s.cat]?.[0]?.publishedAt) || "") - Date.parse((x.perCat[s.cat]?.[0]?.publishedAt) || "")))
        .slice(0, 2);
    }
    return out;
  }, [scopedScored]);

  // Live news feed — every in-window signal, newest first, with its account +
  // signal metadata. Drives the redesigned attention-grabbing feed & ticker.
  const feed = useMemo<FeedItem[]>(() => {
    const catToSig = new Map(SIGNALS.map((s) => [s.cat, s]));
    const cat = chartSignal === "all" ? null : SIGNAL_BY_KEY[chartSignal].cat;
    const out: FeedItem[] = [];
    for (const a of scopedScored) {
      for (const it of a.account.items) {
        if (!isInWindow(it.publishedAt)) continue;
        if (cat && it.category !== cat) continue;
        const sig = catToSig.get(it.category);
        if (!sig) continue;
        out.push({ account: a.account, item: it, sig, score: a.score, ts: Date.parse(it.publishedAt || "") || 0 });
      }
    }
    out.sort((x, y) => y.ts - x.ts);
    return out;
  }, [scopedScored, isInWindow, chartSignal]);

  // Newest headlines for the breaking-news ticker.
  const ticker = useMemo(() => feed.slice(0, 12), [feed]);

  // Bottom table rows: search + active signal filter, ranked by score.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = scopedScored.slice();
    if (q) list = list.filter((a) => `${a.account.company} ${a.account.domain} ${a.account.industry}`.toLowerCase().includes(q));
    if (activeFilter) {
      const cat = SIGNAL_BY_KEY[activeFilter].cat;
      list = list.filter((a) => (a.perCat[cat] || []).length > 0);
      list.sort((x, y) => (y.perCat[cat] || []).length - (x.perCat[cat] || []).length || y.score - x.score);
    } else {
      list.sort((x, y) => y.score - x.score);
    }
    return list;
  }, [scopedScored, search, activeFilter]);

  const allRowsSelected = rows.length > 0 && rows.every((r) => selected.has(r.account.domain));

  if (loading && !data) {
    return <div className="bg-white border border-slate-200 rounded-2xl py-20 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading account intelligence…</div>;
  }
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-700">{error}</div>;
  if (!data) return null;

  const evidenceFor = (a: AcctScore): NewsItem | null => activeFilter ? (a.perCat[SIGNAL_BY_KEY[activeFilter].cat]?.[0] || null) : a.latest;

  return (
    <div className="space-y-4">
      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#6800FF] to-[#8b3dff] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[#6800FF]/20"><Newspaper size={17} /></div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-slate-900">Account Intelligence</h2>
            <p className="text-[11px] text-slate-500">Accounts scored from live signals — funding, hiring, scaling, M&amp;A and layoffs.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {geoOptions.length > 0 && (
            <select value={geoFilter} onChange={(e) => setGeoFilter(e.target.value)} className="px-2.5 py-1.5 text-[11.5px] bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#6800FF] max-w-[180px]" title="Filter accounts by geography">
              <option value="all">All geographies</option>
              {geoOptions.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value) as WindowDays)} disabled={refreshing} className="px-2.5 py-1.5 text-[11.5px] bg-white border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#6800FF] disabled:opacity-50">
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
            <option value={60}>Last 60 days</option>
          </select>
          {!readOnly && weightsDirty && (
            <button onClick={() => void saveWeights(scored.map((a) => ({ domain: a.account.domain, score: a.score })))} disabled={savingWeights} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50">{savingWeights ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save &amp; re-rank</button>
          )}
          {!readOnly && (batch ? (
            <button onClick={() => { cancelRef.current = true; }} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg"><X size={12} /> Stop ({batch.current}/{batch.total})</button>
          ) : (
            <button onClick={() => void runBatchedRefresh(false)} disabled={refreshing} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50"><RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh news</button>
          ))}
        </div>
      </div>
      {refreshMsg && <div className="text-[11.5px] text-slate-500">{refreshMsg}</div>}

      <style>{`
@keyframes aiMarquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
.ai-marquee { animation: aiMarquee 42s linear infinite; }
.ai-marquee:hover { animation-play-state: paused; }
@keyframes aiFlash { 0% { box-shadow: 0 0 0 0 rgba(104,0,255,0.40); } 70% { box-shadow: 0 0 0 7px rgba(104,0,255,0); } 100% { box-shadow: 0 0 0 0 rgba(104,0,255,0); } }
.ai-flash { animation: aiFlash 2.1s ease-out 2; }
@keyframes aiPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
.ai-pulse { animation: aiPulse 1.3s ease-in-out infinite; }
`}</style>

      {/* ── Breaking-news ticker ── */}
      {ticker.length > 0 && (
        <div className="relative overflow-hidden rounded-xl bg-slate-900 shadow-sm">
          <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center gap-1.5 px-3 bg-gradient-to-r from-rose-600 to-rose-500 text-white text-[11px] font-bold uppercase tracking-wide">
            <Radio size={12} className="ai-pulse" /> Breaking
          </div>
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 w-12 bg-gradient-to-l from-slate-900 to-transparent" />
          <div className="ai-marquee flex items-center gap-9 py-2 pl-32 whitespace-nowrap w-max">
            {[...ticker, ...ticker].map((f, i) => (
              <a key={i} href={f.item.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-[12px] hover:opacity-100 opacity-90">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: f.sig.color }} />
                <span className="font-bold text-white">{f.account.company || f.account.domain}</span>
                <span className="text-slate-300 truncate max-w-[420px]">{f.item.title}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* ── Top: weightage cards + graph (left) · Top-Accounts (right) ── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <div className="xl:col-span-2 flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {SIGNALS.map((s) => {
              const st = signalStats[s.key];
              const Icon = s.icon;
              return (
                <div key={s.key} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${s.color}14`, color: s.color }}><Icon size={14} /></span>
                    <input
                      type="number"
                      value={weights[s.wkey] ?? s.def}
                      disabled={readOnly}
                      onChange={(e) => { const v = Math.round(Number(e.target.value)); setWeights((w) => ({ ...w, [s.wkey]: Number.isFinite(v) ? v : 0 })); setWeightsDirty(true); }}
                      className="w-16 text-center text-[13px] font-bold rounded-lg border border-slate-200 py-1 focus:outline-none focus:border-[#6800FF] disabled:bg-slate-50 disabled:text-slate-500"
                      style={{ color: s.color }}
                      title="Signal weight — higher means more important for ranking"
                    />
                  </div>
                  <p className="text-[12px] font-bold text-slate-900 mt-2 leading-tight">{s.label}</p>
                  <p className="text-[10.5px] text-slate-500 mt-0.5">{st.accounts} acct · {st.news} news</p>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                </span>
                <h3 className="text-[13px] font-bold text-slate-900">Live Signal Feed</h3>
                <span className="text-[11px] text-slate-400 hidden sm:inline">{feed.length} signals · last {windowDays}d</span>
              </div>
              <div className="relative">
                <button onClick={() => setChartFilterOpen((v) => !v)} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">{chartSignal === "all" ? "All signals" : SIGNAL_BY_KEY[chartSignal].label} <ChevronDown size={12} /></button>
                {chartFilterOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setChartFilterOpen(false)} />
                    <div className="absolute right-0 top-9 z-50 w-48 bg-white border border-slate-200 rounded-lg shadow-xl py-1">
                      <button onClick={() => { setChartSignal("all"); setChartFilterOpen(false); }} className={`w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50 ${chartSignal === "all" ? "text-[#6800FF] font-semibold" : "text-slate-700"}`}>All signals</button>
                      {SIGNALS.map((s) => (
                        <button key={s.key} onClick={() => { setChartSignal(s.key); setChartFilterOpen(false); }} className={`w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50 inline-flex items-center gap-2 ${chartSignal === s.key ? "font-semibold" : "text-slate-700"}`} style={chartSignal === s.key ? { color: s.color } : undefined}>
                          <span className="w-2 h-2 rounded-full" style={{ background: s.color }} /> {s.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
            {feed.length === 0 ? (
              <div className="h-[300px] flex flex-col items-center justify-center gap-2 text-center px-6">
                <Newspaper size={26} className="text-slate-300" />
                <p className="text-[12.5px] text-slate-400">No signals in this window yet — hit <span className="font-semibold text-slate-500">Refresh news</span> to pull the latest.</p>
              </div>
            ) : (
              <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[560px] overflow-y-auto">
                {feed.slice(0, 60).map((f, i) => (
                  <FeedCard key={`${f.account.domain}-${i}`} f={f} fresh={Date.now() - f.ts < 72 * 3600 * 1000} onOpen={openAccount} />
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col min-h-0">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-slate-900">Top Accounts</h3>
            <div className="relative">
              <button onClick={() => setPanelFilterOpen((v) => !v)} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Filters <ChevronDown size={12} /></button>
              {panelFilterOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPanelFilterOpen(false)} />
                  <div className="absolute right-0 top-9 z-50 w-52 bg-white border border-slate-200 rounded-lg shadow-xl py-1">
                    {SIGNALS.map((s) => {
                      const on = panelSignals.has(s.key);
                      return (
                        <button key={s.key} onClick={() => setPanelSignals((prev) => { const n = new Set(prev); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; })} className="w-full text-left px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2">
                          <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${on ? "bg-[#6800FF] border-[#6800FF]" : "border-slate-300"}`}>{on && <Check size={10} className="text-white" />}</span>
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 max-h-[520px]">
            {SIGNALS.filter((s) => panelSignals.has(s.key)).map((s) => {
              const list = topBySignal[s.key];
              return (
                <div key={s.key}>
                  <p className="text-[11px] font-bold text-slate-700 mb-1.5">{s.label} <span className="font-normal text-slate-400">— {signalStats[s.key].news} news</span></p>
                  {list.length === 0 ? (
                    <p className="text-[11px] text-slate-400 px-1 py-1.5">No accounts with this signal.</p>
                  ) : (
                    <div className="space-y-1">
                      {list.map((a, i) => {
                        const ev = a.perCat[s.cat]?.[0];
                        return (
                          <button key={a.account.domain} onClick={() => openAccount(a.account.domain)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg border border-slate-100 bg-slate-50/40 hover:border-[#6800FF]/30 hover:bg-violet-50/40 text-left">
                            <span className="w-4 h-4 rounded-full bg-white border border-slate-200 text-[9px] font-bold text-slate-500 flex items-center justify-center shrink-0">{i + 1}</span>
                            <CompanyAvatar domain={a.account.domain} company={a.account.company} size={22} />
                            <div className="min-w-0 flex-1">
                              <p className="text-[12px] font-semibold text-slate-800 truncate">{a.account.company || a.account.domain}</p>
                              {ev && <p className="text-[10.5px] text-slate-500 truncate">{ev.title}</p>}
                            </div>
                            <span className="text-[11px] font-bold tabular-nums shrink-0" style={{ color: s.color }}>{a.score}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Bottom: search + filters + scored accounts table ── */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search brands…" className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {FILTER_SIGNALS.map((k) => {
              const s = SIGNAL_BY_KEY[k];
              const on = activeFilter === k;
              return (
                <button key={k} onClick={() => setActiveFilter(on ? null : k)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${on ? "text-white border-transparent" : "text-slate-700 bg-white border-slate-200 hover:bg-slate-50"}`} style={on ? { background: s.color } : undefined}>
                  {s.label}
                </button>
              );
            })}
            {!readOnly && (
              <button onClick={() => { if (selected.size > 0) setWlDomains(Array.from(selected)); }} disabled={selected.size === 0} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-amber-700 bg-white border border-amber-200 hover:bg-amber-50 rounded-lg disabled:opacity-50">
                <Star size={12} /> Add to watchlist{selected.size > 0 ? ` (${selected.size})` : ""}
              </button>
            )}
          </div>
        </div>

        <div className="px-4 pt-3 pb-1.5 flex items-center justify-between">
          <p className="text-[12.5px] font-semibold text-slate-700">Accounts ranked by signals {activeFilter ? <span className="text-slate-400 font-normal">· filtered by {SIGNAL_BY_KEY[activeFilter].label}</span> : <span className="text-slate-400 font-normal">(by default)</span>}</p>
          <span className="text-[11px] text-slate-400 tabular-nums">{rows.length} accounts</span>
        </div>

        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-[12.5px] table-fixed">
            <thead className="sticky top-0 bg-[#F7F7FB] z-10 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="text-left px-4 py-2.5 w-10">
                  <input type="checkbox" checked={allRowsSelected} onChange={() => setSelected(allRowsSelected ? new Set() : new Set(rows.map((r) => r.account.domain)))} className="h-4 w-4 accent-[#6800FF]" />
                </th>
                <th className="text-left px-3 py-2.5 w-[260px]">Accounts</th>
                <th className="text-right px-3 py-2.5 w-16">Score</th>
                <th className="text-left px-3 py-2.5 w-44">Signals</th>
                <th className="text-left px-3 py-2.5">Latest Evidence</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-12 text-center text-[12.5px] text-slate-400">{data.totals.accounts === 0 ? "Add accounts to this client to start scoring." : "No accounts match — try the Refresh news button or clear the filter."}</td></tr>
              ) : rows.map((a, idx) => {
                const checked = selected.has(a.account.domain);
                const ev = evidenceFor(a);
                const amt = ev ? extractAmount(`${ev.title} ${ev.snippet}`) : "";
                return (
                  <tr key={a.account.domain} className="border-b border-slate-50 hover:bg-slate-50/60">
                    <td className="px-4 py-2.5"><input type="checkbox" checked={checked} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(a.account.domain)) n.delete(a.account.domain); else n.add(a.account.domain); return n; })} className="h-4 w-4 accent-[#6800FF]" /></td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="text-[11px] font-bold text-slate-400 tabular-nums w-4 shrink-0">{idx + 1}</span>
                        <CompanyAvatar domain={a.account.domain} company={a.account.company} size={26} />
                        <button onClick={() => openAccount(a.account.domain)} className="min-w-0 text-left group">
                          <p className="font-semibold text-slate-900 truncate group-hover:text-[#6800FF] group-hover:underline">{a.account.company || a.account.domain}</p>
                          <p className="text-[11px] text-slate-400 truncate">{a.account.domain}</p>
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={`text-[14px] font-extrabold tabular-nums ${a.score < 0 ? "text-rose-600" : a.score >= 60 ? "text-emerald-600" : "text-slate-900"}`}>{a.score}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(activeFilter ? a.signals.filter((k) => k === activeFilter) : a.signals).length === 0 ? <span className="text-slate-300">—</span> : (activeFilter ? a.signals.filter((k) => k === activeFilter) : a.signals).map((k) => {
                          const s = SIGNAL_BY_KEY[k];
                          return <span key={k} className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border" style={{ color: s.color, borderColor: `${s.color}33`, background: `${s.color}11` }}>{s.label}{(a.perCat[s.cat] || []).length > 1 ? ` ·${(a.perCat[s.cat] || []).length}` : ""}</span>;
                        })}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {ev ? (
                        <a href={ev.url} target="_blank" rel="noopener noreferrer" className="group flex items-start gap-1.5 min-w-0">
                          <span className="min-w-0 flex-1">
                            <span className="block text-[12px] text-slate-700 group-hover:text-[#6800FF] line-clamp-1">{amt ? <span className="font-bold text-[#6800FF] mr-1">{amt}</span> : null}{ev.title}</span>
                            <span className="block text-[10.5px] text-slate-400 truncate">{ev.source}{ev.publishedAt ? ` · ${fmtDate(ev.publishedAt)}` : ""}</span>
                          </span>
                          <ExternalLink size={11} className="text-slate-300 group-hover:text-[#6800FF] mt-0.5 shrink-0" />
                        </a>
                      ) : <span className="text-slate-300">No news yet</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2 border-t border-slate-100 text-[10.5px] text-slate-400">
          {!data.configured && <span className="text-amber-600">Configure SERPAPI_API_KEY to fetch news. </span>}
          Scored from Google News in the last {windowDays} days using the editable signal weights above — higher weight ranks an account higher; use a negative weight (e.g. Firing) to penalise.
        </div>
      </div>

      {wlDomains && (
        <WatchlistPicker
          domains={wlDomains}
          label={wlDomains.length === 1 ? (scored.find((a) => a.account.domain === wlDomains[0])?.account.company || wlDomains[0]) : `${wlDomains.length} accounts`}
          actor={actorEmail}
          projectId={projectId}
          onClose={() => setWlDomains(null)}
          onDone={() => setSelected(new Set())}
        />
      )}
    </div>
  );
}

function FeedCard({ f, fresh, onOpen }: { f: FeedItem; fresh: boolean; onOpen: (domain: string) => void }) {
  const s = f.sig;
  const Icon = s.icon;
  const amt = extractAmount(`${f.item.title} ${f.item.snippet}`);
  return (
    <div className={`group relative rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md hover:-translate-y-0.5 ${fresh ? "ai-flash" : ""}`} style={{ borderColor: `${s.color}26` }}>
      <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: s.color }} />
      <div className="pl-3.5 pr-3 py-2.5">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ color: s.color, background: `${s.color}12` }}><Icon size={11} /> {s.label}</span>
          <span className="inline-flex items-center gap-1.5 shrink-0">
            {fresh && <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-600 bg-rose-50 border border-rose-100 px-1 py-0.5 rounded ai-pulse"><Flame size={9} /> NEW</span>}
            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400"><Clock size={10} /> {timeAgo(f.ts)}</span>
          </span>
        </div>
        <a href={f.item.url} target="_blank" rel="noopener noreferrer" className="block">
          <p className="text-[12.5px] font-semibold text-slate-800 leading-snug line-clamp-2 group-hover:text-[#6800FF]">{amt && <span className="text-[#6800FF] font-extrabold mr-1">{amt}</span>}{f.item.title}</p>
        </a>
        <div className="flex items-center gap-2 mt-2">
          <button onClick={() => onOpen(f.account.domain)} className="flex items-center gap-1.5 min-w-0 group/acct">
            <CompanyAvatar domain={f.account.domain} company={f.account.company} size={18} />
            <span className="text-[11px] font-medium text-slate-600 truncate max-w-[140px] group-hover/acct:text-[#6800FF]">{f.account.company || f.account.domain}</span>
          </button>
          <span className="text-[10px] text-slate-300">·</span>
          <span className="text-[10px] text-slate-400 truncate min-w-0">{f.item.source}</span>
          <ArrowUpRight size={12} className="ml-auto text-slate-300 group-hover:text-[#6800FF] shrink-0" />
        </div>
      </div>
    </div>
  );
}

function WatchlistPicker({ domains, label, actor, projectId, onClose, onDone }: { domains: string[]; label: string; actor: string; projectId: string; onClose: () => void; onDone?: () => void }) {
  type WL = { id: string; name: string; count: number };
  const [lists, setLists] = useState<WL[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [done, setDone] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/watchlists?actor=${encodeURIComponent(actor)}&projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      setLists(res.ok ? (json.watchlists || []) : []);
    } catch { setLists([]); }
    finally { setLoading(false); }
  }, [actor, projectId]);
  useEffect(() => { void reload(); }, [reload]);

  async function addTo(watchlistId: string, name: string) {
    setBusyId(watchlistId);
    try {
      const res = await fetch("/api/watchlists/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, watchlistId, domains, action: "add" }),
      });
      if (res.ok) { setDone(`Added ${label} to "${name}"`); onDone?.(); }
    } catch { /* ignore */ }
    finally { setBusyId(""); }
  }

  async function createAndAdd() {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const res = await fetch("/api/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, name }) });
      const json = await res.json();
      const id = json?.watchlist?.id || json?.id;
      if (res.ok && id) { await addTo(id, name); setNewName(""); await reload(); }
    } catch { /* ignore */ }
    finally { setCreating(false); }
  }

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[80] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[80vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><Star size={17} /></span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900 truncate">Add to watchlist</h2>
              <p className="text-[11.5px] text-slate-500 truncate">{label}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={17} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-1.5">
          {done && <div className="mb-2 text-[12px] px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 flex items-center gap-1.5"><Check size={13} /> {done}</div>}
          {loading ? (
            <div className="py-8 text-center text-[12.5px] text-slate-400"><Loader2 size={14} className="animate-spin inline mr-1.5" /> Loading watchlists…</div>
          ) : lists.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 py-2">No watchlists yet — create one below.</p>
          ) : lists.map((w) => (
            <button key={w.id} onClick={() => addTo(w.id, w.name)} disabled={!!busyId} className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-slate-200 hover:border-amber-300 hover:bg-amber-50/50 text-left disabled:opacity-50">
              <span className="inline-flex items-center gap-2 min-w-0"><Star size={13} className="text-amber-400 shrink-0" /><span className="text-[13px] font-medium text-slate-700 truncate">{w.name}</span></span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                <span className="text-[10.5px] text-slate-400 tabular-nums">{w.count}</span>
                {busyId === w.id ? <Loader2 size={13} className="animate-spin text-amber-500" /> : <Plus size={14} className="text-amber-500" />}
              </span>
            </button>
          ))}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center gap-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void createAndAdd(); }} placeholder="New watchlist name" className="flex-1 px-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
          <button onClick={() => void createAndAdd()} disabled={creating || !newName.trim()} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50">
            {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Create
          </button>
        </div>
      </div>
    </>
  );
}
