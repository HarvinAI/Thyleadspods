"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Loader2, RefreshCw, ExternalLink, Search, DollarSign, Users as UsersIcon, TrendingUp, Briefcase, AlertTriangle, X, Newspaper, Plus, Star, Check, ChevronDown, Save } from "lucide-react";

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
  // Try the crisp Clearbit logo first, fall back to Google's favicon service
  // (which resolves an icon for almost any domain), and only then to initials.
  const [stage, setStage] = useState(0);
  useEffect(() => { setStage(0); }, [domain]);
  const letter = (company || domain || "?").trim().charAt(0).toUpperCase();
  if (!domain || stage >= 2) {
    return (
      <span className="inline-flex items-center justify-center rounded-md bg-[#f0e6ff] text-[#6800FF] font-bold shrink-0" style={{ width: size, height: size, fontSize: size * 0.42 }}>{letter}</span>
    );
  }
  const src = stage === 0
    ? `https://logo.clearbit.com/${domain}`
    : `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img key={stage} src={src} alt="" width={size} height={size} className="rounded-md object-contain bg-white border border-slate-100 shrink-0" onError={() => setStage((s) => s + 1)} />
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
  const [detailAcct, setDetailAcct] = useState<AcctScore | null>(null);
  const [panelFilterOpen, setPanelFilterOpen] = useState(false);
  const [panelSignals, setPanelSignals] = useState<Set<SignalKey>>(new Set(FILTER_SIGNALS));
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
        .slice(0, 3);
    }
    return out;
  }, [scopedScored]);

  // News mix by signal category — powers the donut on the right.
  const donutData = useMemo(() => {
    return SIGNALS
      .filter((s) => panelSignals.has(s.key))
      .map((s) => ({ key: s.key, label: s.label, color: s.color, value: signalStats[s.key].news, accounts: signalStats[s.key].accounts }))
      .filter((d) => d.value > 0);
  }, [signalStats, panelSignals]);

  // Bottom table rows: search + active signal filter, ranked by score.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = scopedScored.slice();
    if (q) list = list.filter((a) => `${a.account.company} ${a.account.domain} ${a.account.industry}`.toLowerCase().includes(q));
    if (activeFilter) {
      const cat = SIGNAL_BY_KEY[activeFilter].cat;
      list = list.filter((a) => (a.perCat[cat] || []).length > 0);
      list.sort((x, y) => y.score - x.score || (y.perCat[cat] || []).length - (x.perCat[cat] || []).length);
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
@keyframes aiPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
.ai-pulse { animation: aiPulse 1.4s ease-in-out infinite; }
@keyframes aiRise { 0% { opacity: 0; transform: translateY(7px); } 100% { opacity: 1; transform: translateY(0); } }
.ai-rise { animation: aiRise 0.5s cubic-bezier(0.22,1,0.36,1) both; }
@keyframes aiPop { 0% { opacity: 0; transform: scale(0.82); } 100% { opacity: 1; transform: scale(1); } }
.ai-pop { animation: aiPop 0.55s cubic-bezier(0.22,1,0.36,1) both; }
@keyframes aiSpin { from { transform: rotate(-90deg) scale(0.94); opacity: 0; } to { transform: rotate(-90deg) scale(1); opacity: 1; } }
.ai-spin-in { animation: aiSpin 0.6s ease-out both; }
`}</style>

      {/* ── Signal weightage cards ── */}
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

      {/* ── Top News (left) · News Mix donut (right) ── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
            <h3 className="text-[14px] font-bold text-slate-900">Top News</h3>
            <span className="text-[11px] text-slate-400">last {windowDays} days</span>
          </div>
          <div className="p-3.5 space-y-4 max-h-[600px] overflow-y-auto">
            {SIGNALS.filter((s) => panelSignals.has(s.key) && topBySignal[s.key].length > 0).length === 0 ? (
              <div className="py-14 flex flex-col items-center gap-2 text-center"><Newspaper size={26} className="text-slate-300" /><p className="text-[12.5px] text-slate-400">No news in this window — hit <span className="font-semibold text-slate-500">Refresh news</span> to pull the latest.</p></div>
            ) : SIGNALS.filter((s) => panelSignals.has(s.key)).map((s) => {
              const list = topBySignal[s.key];
              if (list.length === 0) return null;
              const Icon = s.icon;
              return (
                <div key={s.key}>
                  <div className="flex items-center gap-2 mb-2.5 px-3 py-2 rounded-lg border-l-[5px]" style={{ borderColor: s.color, background: `${s.color}14` }}>
                    <span style={{ color: s.color }} className="inline-flex"><Icon size={15} /></span>
                    <span className="text-[13.5px] font-extrabold tracking-tight" style={{ color: s.color }}>{s.label}</span>
                    <span className="text-[11px] font-medium text-slate-500">· {signalStats[s.key].news} news · {signalStats[s.key].accounts} accounts</span>
                  </div>
                  <div className="space-y-1.5">
                    {list.map((a, i) => {
                      const ev = a.perCat[s.cat]?.[0];
                      return (
                        <div key={a.account.domain} className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-slate-100 hover:border-[#6800FF]/30 hover:bg-violet-50/40 transition-colors">
                          <span className="w-5 h-5 rounded-md bg-slate-100 text-[11px] font-extrabold text-slate-500 flex items-center justify-center shrink-0">{i + 1}</span>
                          <CompanyAvatar domain={a.account.domain} company={a.account.company} size={26} />
                          <button onClick={() => openAccount(a.account.domain)} className="min-w-0 flex-1 text-left group">
                            <p className="text-[13px] font-semibold text-slate-800 truncate group-hover:text-[#6800FF] group-hover:underline">{a.account.company || a.account.domain}</p>
                            {ev && <p className="text-[11px] text-slate-500 truncate">{ev.title}</p>}
                          </button>
                          <span className="text-[13px] font-extrabold tabular-nums shrink-0 w-9 text-right" style={{ color: s.color }}>{a.score}</span>
                          {ev ? (
                            <a href={ev.url} target="_blank" rel="noopener noreferrer" title="Open article" className="shrink-0 w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-400 hover:text-[#6800FF] hover:border-[#6800FF]/40"><ExternalLink size={14} /></a>
                          ) : <span className="w-8 shrink-0" />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col h-full">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-slate-900">News Mix</h3>
            <div className="relative">
              <button onClick={() => setPanelFilterOpen((v) => !v)} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Filter <ChevronDown size={12} /></button>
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
          <div className="p-5 flex-1 flex flex-col">
            <div className="flex-1 flex items-center justify-center min-h-[240px]">
              <NewsDonut data={donutData} />
            </div>
            <div className="w-full mt-2">
              {donutData.length === 0 ? (
                <p className="text-[11.5px] text-slate-400 text-center py-4">No news in this window.</p>
              ) : donutData.map((d, i) => (
                <div key={d.key} className="ai-rise flex items-center gap-2.5 text-[13px] py-2.5 border-t border-slate-100 first:border-t-0 hover:bg-slate-50/70 rounded-lg px-1.5 -mx-1.5 transition-colors" style={{ animationDelay: `${0.15 + i * 0.08}s` }}>
                  <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: d.color }} />
                  <span className="text-slate-700 font-medium flex-1 truncate">{d.label}</span>
                  <span className="text-slate-400 text-[11px]">{d.accounts} acct</span>
                  <span className="font-extrabold text-slate-900 tabular-nums w-8 text-right">{d.value}</span>
                  <span className="text-slate-400 text-[11px] w-8">news</span>
                </div>
              ))}
            </div>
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
            <button onClick={() => setActiveFilter(null)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${activeFilter === null ? "text-white bg-[#6800FF] border-transparent" : "text-slate-700 bg-white border-slate-200 hover:bg-slate-50"}`}>
              All
            </button>
            {SIGNALS.map((s) => {
              const on = activeFilter === s.key;
              return (
                <button key={s.key} onClick={() => setActiveFilter(on ? null : s.key)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${on ? "text-white border-transparent" : "text-slate-700 bg-white border-slate-200 hover:bg-slate-50"}`} style={on ? { background: s.color } : undefined}>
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
                  <tr key={a.account.domain} onClick={() => setDetailAcct(a)} className="border-b border-slate-50 hover:bg-violet-50/40 cursor-pointer">
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={checked} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(a.account.domain)) n.delete(a.account.domain); else n.add(a.account.domain); return n; })} className="h-4 w-4 accent-[#6800FF]" /></td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <span className="text-[11px] font-bold text-slate-400 tabular-nums w-4 shrink-0">{idx + 1}</span>
                        <CompanyAvatar domain={a.account.domain} company={a.account.company} size={34} />
                        <div className="min-w-0">
                          <p className="text-[15px] font-bold text-slate-900 truncate group-hover:text-[#6800FF]">{a.account.company || a.account.domain}</p>
                          <p className="text-[11.5px] text-slate-400 truncate">{a.account.domain}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className={`text-[16px] font-extrabold tabular-nums ${a.score < 0 ? "text-rose-600" : a.score >= 60 ? "text-emerald-600" : "text-slate-900"}`}>{a.score}</span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(activeFilter ? a.signals.filter((k) => k === activeFilter) : a.signals).length === 0 ? <span className="text-slate-300">—</span> : (activeFilter ? a.signals.filter((k) => k === activeFilter) : a.signals).map((k) => {
                          const s = SIGNAL_BY_KEY[k];
                          return <span key={k} className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border" style={{ color: s.color, borderColor: `${s.color}33`, background: `${s.color}11` }}>{s.label}{(a.perCat[s.cat] || []).length > 1 ? ` ·${(a.perCat[s.cat] || []).length}` : ""}</span>;
                        })}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {ev ? (
                        <div className="min-w-0">
                          <p className="text-[14px] font-medium text-slate-800 line-clamp-2 leading-snug">{amt ? <span className="font-extrabold text-[#6800FF] mr-1">{amt}</span> : null}{ev.title}</p>
                          <p className="text-[11.5px] text-slate-400 truncate mt-0.5">{ev.source}{ev.publishedAt ? ` · ${fmtDate(ev.publishedAt)}` : ""}</p>
                        </div>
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

      {detailAcct && (
        <AccountDetailModal
          acct={detailAcct}
          onClose={() => setDetailAcct(null)}
          onOpenAccount={openAccount}
          onWatchlist={readOnly ? undefined : () => { setWlDomains([detailAcct.account.domain]); setDetailAcct(null); }}
        />
      )}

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

function AccountDetailModal({ acct, onClose, onOpenAccount, onWatchlist }: { acct: AcctScore; onClose: () => void; onOpenAccount: (domain: string) => void; onWatchlist?: () => void }) {
  const a = acct.account;
  const news = [...a.items].sort((x, y) => Date.parse(y.publishedAt || "") - Date.parse(x.publishedAt || ""));
  const scoreColor = acct.score < 0 ? "#e11d48" : acct.score >= 60 ? "#10b981" : "#0f172a";
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl max-h-[86vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CompanyAvatar domain={a.domain} company={a.company} size={46} />
            <div className="min-w-0">
              <h3 className="text-[19px] font-extrabold text-slate-900 truncate">{a.company || a.domain}</h3>
              <p className="text-[12px] text-slate-400 truncate">{a.domain}{a.industry ? ` · ${a.industry}` : ""}{a.geo ? ` · ${a.geo}` : ""}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <div className="text-[24px] font-extrabold leading-none" style={{ color: scoreColor }}>{acct.score}</div>
              <div className="text-[10px] text-slate-400">signal score</div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
          </div>
        </div>
        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap gap-1.5">
          {SIGNALS.filter((s) => (acct.perCat[s.cat] || []).length > 0).length === 0 ? (
            <span className="text-[12px] text-slate-400">No buyer signals detected in this window.</span>
          ) : SIGNALS.filter((s) => (acct.perCat[s.cat] || []).length > 0).map((s) => {
            const Icon = s.icon;
            return <span key={s.key} className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg" style={{ color: s.color, background: `${s.color}12` }}><Icon size={12} /> {s.label} · {(acct.perCat[s.cat] || []).length}</span>;
          })}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{news.length} news item{news.length === 1 ? "" : "s"}</p>
          {news.length === 0 ? (
            <p className="text-[12.5px] text-slate-400 py-6 text-center">No news found for this account yet.</p>
          ) : news.map((it, i) => {
            const sig = SIGNALS.find((s) => s.cat === it.category);
            const amt = extractAmount(`${it.title} ${it.snippet}`);
            return (
              <a key={i} href={it.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl border border-slate-200 border-l-4 bg-slate-50/80 p-3.5 hover:bg-white hover:shadow-sm hover:border-[#6800FF]/40 transition-all group" style={{ borderLeftColor: sig ? sig.color : "#cbd5e1" }}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  {sig ? (
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded" style={{ color: sig.color, background: `${sig.color}12` }}>{sig.label}</span>
                  ) : <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">News</span>}
                  <span className="text-[10.5px] text-slate-400 shrink-0">{it.source}{it.publishedAt ? ` · ${fmtDate(it.publishedAt)}` : ""}</span>
                </div>
                <p className="text-[14px] font-semibold text-slate-800 leading-snug group-hover:text-[#6800FF]">{amt && <span className="text-[#6800FF] font-extrabold mr-1">{amt}</span>}{it.title}</p>
                {it.snippet && <p className="text-[12px] text-slate-500 line-clamp-2 mt-1">{it.snippet}</p>}
              </a>
            );
          })}
        </div>
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
          {onWatchlist ? (
            <button onClick={onWatchlist} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-amber-700 bg-white border border-amber-200 hover:bg-amber-50 rounded-lg"><Star size={13} /> Add to watchlist</button>
          ) : <span />}
          <button onClick={() => onOpenAccount(a.domain)} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">Open account page <ExternalLink size={13} /></button>
        </div>
      </div>
    </>
  );
}

function NewsDonut({ data }: { data: Array<{ key: string; label: string; color: string; value: number }> }) {
  const [hover, setHover] = useState<number | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [disp, setDisp] = useState(0);
  const total = data.reduce((s, d) => s + d.value, 0);
  const size = 240, stroke = 36, r = (size - stroke) / 2, cx = size / 2, cy = size / 2;
  const circ = 2 * Math.PI * r;
  let acc = 0;
  const segs = total > 0 ? data.map((d) => {
    const frac = d.value / total;
    const seg = { ...d, frac, dash: frac * circ, gap: circ - frac * circ, off: acc };
    acc += frac * circ;
    return seg;
  }) : [];
  const active = hover != null ? segs[hover] : null;

  // Draw the ring segments in (staggered) whenever the data changes.
  useEffect(() => {
    setDrawn(false);
    const t = setTimeout(() => setDrawn(true), 40);
    return () => clearTimeout(t);
  }, [total, data.length]);

  // Count the centre number up to the total.
  useEffect(() => {
    let raf = 0;
    const startVal = 0;
    const startTs = performance.now();
    const dur = 900;
    const tick = (now: number) => {
      const p = Math.min(1, (now - startTs) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisp(Math.round(startVal + (total - startVal) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total]);

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="ai-spin-in" style={{ transform: "rotate(-90deg)" }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f1f5f9" strokeWidth={stroke} />
        {segs.map((s, i) => (
          <circle key={s.key} cx={cx} cy={cy} r={r} fill="none" stroke={s.color}
            strokeWidth={hover === i ? stroke + 5 : stroke}
            strokeDasharray={drawn ? `${Math.max(0, s.dash - 1.5)} ${s.gap + 1.5}` : `0 ${circ}`}
            strokeDashoffset={-s.off}
            className="cursor-pointer"
            style={{ transition: `stroke-dasharray 0.85s cubic-bezier(0.22,1,0.36,1) ${i * 0.09}s, stroke-width 0.18s ease`, filter: hover === i ? `drop-shadow(0 2px 6px ${s.color}66)` : "none" }}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        {active ? (
          <div key={active.key} className="ai-pop flex flex-col items-center">
            <span className="text-[32px] font-extrabold leading-none" style={{ color: active.color }}>{active.value}</span>
            <span className="text-[12px] font-semibold text-slate-600 mt-1.5 text-center px-4">{active.label}</span>
            <span className="text-[11px] text-slate-400 mt-0.5">{Math.round(active.frac * 100)}% of news</span>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <span className="text-[40px] font-extrabold text-slate-900 leading-none tabular-nums">{disp}</span>
            <span className="text-[12px] text-slate-400 mt-1.5">total news</span>
          </div>
        )}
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
