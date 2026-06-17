"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Sparkles, Loader2, RefreshCw, ExternalLink, AlertTriangle, Search, DollarSign, Users as UsersIcon, TrendingUp, Briefcase, Rocket, ChevronDown, ChevronUp, X, Newspaper, Layers, Plus, Star, Check } from "lucide-react";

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

type CategoryTone = "solid" | "soft" | "warn" | "muted";

const CATEGORY_META: Record<NewsCategory, { label: string; tone: CategoryTone; icon: React.ComponentType<{ size?: number; className?: string }>; accent: string }> = {
  funding: { label: "Funding", tone: "solid", icon: DollarSign, accent: "#6800FF" },
  acquisition: { label: "M&A", tone: "solid", icon: Briefcase, accent: "#6800FF" },
  hiring: { label: "Hiring", tone: "soft", icon: UsersIcon, accent: "#0ea5e9" },
  scaling: { label: "Scaling", tone: "soft", icon: TrendingUp, accent: "#10b981" },
  product: { label: "Product", tone: "soft", icon: Rocket, accent: "#f59e0b" },
  layoff: { label: "Layoffs", tone: "warn", icon: AlertTriangle, accent: "#e11d48" },
  other: { label: "Other", tone: "muted", icon: Sparkles, accent: "#64748b" },
};

function toneClasses(tone: CategoryTone): string {
  if (tone === "solid") return "bg-[#6800FF] text-white";
  if (tone === "soft") return "bg-[#6800FF]/10 text-[#6800FF]";
  if (tone === "warn") return "bg-rose-50 text-rose-700 border border-rose-100";
  return "bg-slate-100 text-slate-600";
}

const CATEGORY_ORDER: NewsCategory[] = ["funding", "acquisition", "hiring", "scaling", "product", "layoff", "other"];

function extractAmount(text: string): string {
  if (!text) return "";
  const m = text.match(/(?:US\$|USD\s?|Rs\.?\s?|INR\s?|[$€£₹])\s?\d[\d,]*(?:\.\d+)?\s?(?:billion|million|crore|lakh|bn|mn|[bmk])?\b/i);
  if (!m) return "";
  return m[0].replace(/\s+/g, " ").replace(/^USD\s?/i, "$").replace(/^US\$/i, "$").trim();
}

function CompanyAvatar({ domain, company, size = 28 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const initials = (company || domain || "?").trim().slice(0, 2).toUpperCase();
  const clean = (domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (errored || !clean) {
    return <span className="shrink-0 rounded-md bg-[#6800FF]/10 text-[#6800FF] inline-flex items-center justify-center font-bold" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{initials}</span>;
  }
  return (
    <span className="shrink-0 rounded-md bg-white border border-slate-200 inline-flex items-center justify-center overflow-hidden" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(clean)}&sz=64`} alt={company || clean} width={Math.round(size * 0.7)} height={Math.round(size * 0.7)} onError={() => setErrored(true)} className="object-contain" />
    </span>
  );
}

function fmtDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diffDays === 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export default function AccountIntelligence({ projectId, actorEmail, readOnly = false }: { projectId: string; actorEmail: string; readOnly?: boolean }) {
  const { data, loading, error, refresh: load } = useCachedFetch<Payload>(actorEmail ? `/api/accounts/intelligence?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}` : null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<NewsCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"with-news" | "stale" | "empty" | "all">("with-news");
  const [viewMode, setViewMode] = useState<"category" | "feed" | "accounts">("category");
  const [windowDays, setWindowDays] = useState<WindowDays>(30);
  const [batch, setBatch] = useState<null | { current: number; total: number; processed: number; accounts: number; found: number; failed: number }>(null);
  const cancelRef = useRef(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [wlTarget, setWlTarget] = useState<{ domain: string; company: string } | null>(null);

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
    setBatch({ current: 0, total: chunks.length, processed: 0, accounts: domains.length, found: 0, failed: 0 });

    let processed = 0;
    let found = 0;
    let failed = 0;
    for (let i = 0; i < chunks.length; i++) {
      if (cancelRef.current) break;
      setBatch({ current: i + 1, total: chunks.length, processed, accounts: domains.length, found, failed });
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
        setBatch({ current: i + 1, total: chunks.length, processed, accounts: domains.length, found, failed });
        await load();
      } catch (e) {
        failed += chunks[i].length;
        setRefreshMsg(e instanceof Error ? e.message : `Batch ${i + 1} failed`);
        setBatch({ current: i + 1, total: chunks.length, processed, accounts: domains.length, found, failed });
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
    if (!Number.isFinite(t)) return false;
    return t >= cutoffMs;
  }, [cutoffMs]);

  const filteredAccounts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.accounts.filter((a) => {
      const inWindow = a.items.filter((it) => isInWindow(it.publishedAt));
      if (q && !`${a.company} ${a.domain} ${a.industry}`.toLowerCase().includes(q)) return false;
      if (statusFilter === "with-news" && inWindow.length === 0) return false;
      if (statusFilter === "stale" && !a.stale) return false;
      if (statusFilter === "empty" && a.items.length > 0) return false;
      if (categoryFilter === "all") return true;
      return inWindow.some((it) => it.category === categoryFilter);
    });
  }, [data, search, categoryFilter, statusFilter, isInWindow]);

  const totalItems = useMemo(() => filteredAccounts.reduce((s, a) => s + a.items.filter((it) => isInWindow(it.publishedAt)).length, 0), [filteredAccounts, isInWindow]);

  const feedItems = useMemo(() => {
    if (!data) return [] as Array<{ account: AccountWithNews; item: NewsItem }>;
    const q = search.trim().toLowerCase();
    const out: Array<{ account: AccountWithNews; item: NewsItem }> = [];
    for (const a of data.accounts) {
      if (a.items.length === 0) continue;
      if (q && !`${a.company} ${a.domain} ${a.industry}`.toLowerCase().includes(q)) {
        const matchesItem = a.items.some((it) => `${it.title} ${it.snippet} ${it.source}`.toLowerCase().includes(q));
        if (!matchesItem) continue;
      }
      for (const it of a.items) {
        if (!isInWindow(it.publishedAt)) continue;
        if (categoryFilter !== "all" && it.category !== categoryFilter) continue;
        if (q && !`${a.company} ${a.domain} ${a.industry} ${it.title} ${it.snippet} ${it.source}`.toLowerCase().includes(q)) continue;
        out.push({ account: a, item: it });
      }
    }
    out.sort((a, b) => {
      const ta = a.item.publishedAt ? new Date(a.item.publishedAt).getTime() : 0;
      const tb = b.item.publishedAt ? new Date(b.item.publishedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return b.item.score - a.item.score;
    });
    return out;
  }, [data, search, categoryFilter, isInWindow]);

  const byCategory = useMemo(() => {
    const groups = new Map<NewsCategory, Array<{ account: AccountWithNews; item: NewsItem }>>();
    for (const fi of feedItems) {
      const cat = fi.item.category || "other";
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat)!.push(fi);
    }
    return CATEGORY_ORDER.filter((c) => groups.has(c)).map((c) => ({ category: c, items: groups.get(c)! }));
  }, [feedItems]);

  // Per-category counts for the chip bar — respects search + window but NOT the
  // active category, so chips stay stable as you switch between them.
  const categoryChips = useMemo(() => {
    if (!data) return { total: 0, counts: {} as Record<string, number> };
    const q = search.trim().toLowerCase();
    const counts: Record<string, number> = {};
    let total = 0;
    for (const a of data.accounts) {
      for (const it of a.items) {
        if (!isInWindow(it.publishedAt)) continue;
        if (q && !`${a.company} ${a.domain} ${a.industry} ${it.title} ${it.snippet} ${it.source}`.toLowerCase().includes(q)) continue;
        const cat = it.category || "other";
        counts[cat] = (counts[cat] || 0) + 1;
        total++;
      }
    }
    return { total, counts };
  }, [data, search, isInWindow]);

  if (loading && !data) {
    return <div className="bg-white border border-slate-200 rounded-2xl py-20 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading account intelligence…</div>;
  }
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-700">{error}</div>;
  if (!data) return null;

  const totalCategoryCount = Object.values(data.categoryCounts).reduce((s, n) => s + n, 0);

  return (
    <div className="space-y-4">
      {/* ── Header ── */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 flex items-start justify-between gap-3 flex-wrap border-b border-slate-100">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#6800FF] to-[#8b3dff] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[#6800FF]/20">
              <Newspaper size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900">Account Intelligence</h2>
              <p className="text-[11.5px] text-slate-500 mt-0.5 max-w-md leading-snug">Live signals per target account — funding, hiring, scaling, M&amp;A, product moves and layoff alerts.</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Window</span>
              <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value) as WindowDays)} disabled={refreshing} className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#6800FF] disabled:opacity-50">
                <option value={7}>Last 7 days</option>
                <option value={14}>Last 14 days</option>
                <option value={30}>Last 30 days</option>
                <option value={60}>Last 60 days</option>
              </select>
            </div>
            {readOnly ? null : batch ? (
              <button onClick={() => { cancelRef.current = true; }} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg">
                <X size={12} /> Stop batch
              </button>
            ) : (
              <>
                <button onClick={() => runBatchedRefresh(false)} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 rounded-lg shadow-sm" title={`Process ${data.totals.accounts} accounts in batches of ${BATCH_SIZE}`}>
                  {refreshing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                  {refreshing ? "Fetching…" : `Refresh all`}
                </button>
                <button onClick={() => runBatchedRefresh(true)} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50" title="Force-refresh every account even if fresh">
                  <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Force
                </button>
              </>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 grid grid-cols-3 sm:grid-cols-5 gap-2.5">
          <StatCell label="Accounts" value={data.totals.accounts} accent />
          <StatCell label="With news" value={data.totals.withNews} />
          <StatCell label="Stale" value={data.totals.stale} warn={data.totals.stale > 0} />
          <StatCell label="News items" value={totalCategoryCount} />
          <StatCell label="Sources" value={(data.providers?.length || 0)} hint={(data.providers || []).map((p) => p === "serpapi" ? "Google News" : p).join(" · ") || "—"} />
        </div>

        {batch && (
          <div className="px-5 pb-4">
            <div className="bg-[#6800FF]/5 border border-[#6800FF]/15 rounded-xl p-3">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Loader2 size={11} className="animate-spin text-[#6800FF]" />
                  Batch {batch.current} of {batch.total} · {batch.processed}/{batch.accounts} accounts processed
                </span>
                <span className="text-[10.5px] text-slate-500 tabular-nums">
                  {batch.found} with news{batch.failed ? ` · ${batch.failed} failed` : ""} · {windowDays}d window
                </span>
              </div>
              <div className="h-1.5 bg-white rounded-full overflow-hidden">
                <div className="h-full bg-[#6800FF] rounded-full transition-all" style={{ width: `${batch.total > 0 ? (batch.current / batch.total) * 100 : 0}%` }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Controls ── */}
      <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2 flex-wrap shadow-sm">
        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[11.5px] font-semibold bg-slate-50">
          <button onClick={() => setViewMode("category")} className={`px-3 py-1.5 inline-flex items-center gap-1.5 ${viewMode === "category" ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-white"}`}><Layers size={12} /> By category</button>
          <button onClick={() => setViewMode("feed")} className={`px-3 py-1.5 inline-flex items-center gap-1.5 border-l border-slate-200 ${viewMode === "feed" ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-white"}`}><Newspaper size={12} /> Feed</button>
          <button onClick={() => setViewMode("accounts")} className={`px-3 py-1.5 inline-flex items-center gap-1.5 border-l border-slate-200 ${viewMode === "accounts" ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-white"}`}><UsersIcon size={12} /> By account</button>
        </div>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={viewMode === "feed" ? "Search headlines, companies, sources…" : "Search company, domain, or industry…"} className="w-full pl-8 pr-3 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-[#6800FF] focus:bg-white" />
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Category</span>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as NewsCategory | "all")} className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#6800FF]">
            <option value="all">All ({totalCategoryCount})</option>
            {(["funding", "acquisition", "hiring", "scaling", "product", "layoff"] as NewsCategory[]).map((cat) => (
              <option key={cat} value={cat}>{CATEGORY_META[cat].label} ({data.categoryCounts[cat] || 0})</option>
            ))}
          </select>
        </div>
        {viewMode === "accounts" && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-medium focus:outline-none focus:border-[#6800FF]">
              <option value="with-news">With news</option>
              <option value="stale">Stale</option>
              <option value="empty">Not fetched</option>
              <option value="all">All accounts</option>
            </select>
          </div>
        )}
        <span className="text-[10.5px] font-bold text-[#6800FF] bg-[#6800FF]/10 px-2.5 py-1 rounded-lg whitespace-nowrap">
          {viewMode === "accounts" ? `${filteredAccounts.length} · ${totalItems} items` : viewMode === "category" ? `${byCategory.length} categories · ${feedItems.length} items` : `${feedItems.length} item${feedItems.length === 1 ? "" : "s"}`}
        </span>
      </div>

      {!data.configured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-[11.5px] text-amber-800">
          <p className="font-semibold inline-flex items-center gap-1.5"><AlertTriangle size={12} /> SerpAPI not configured</p>
          <p className="mt-1">Add <code className="px-1 py-0.5 bg-amber-100 rounded">SERPAPI_API_KEY</code> to <code className="px-1 py-0.5 bg-amber-100 rounded">.env.local</code> — get one at <a href="https://serpapi.com" target="_blank" rel="noopener noreferrer" className="underline">serpapi.com</a> (scrapes Google News). Restart the dev server after adding the key.</p>
        </div>
      )}
      {refreshMsg && (
        <div className="px-3.5 py-2 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 bg-[#6800FF]/10 text-[#6800FF] font-semibold border border-[#6800FF]/15">
          <Sparkles size={11} /> {refreshMsg}
        </div>
      )}

      {/* ── By category: clean news-portal layout — category chips + card grid ── */}
      {viewMode === "category" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setCategoryFilter("all")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors border ${categoryFilter === "all" ? "bg-[#6800FF] text-white border-[#6800FF]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
            >
              All <span className={`text-[10.5px] tabular-nums ${categoryFilter === "all" ? "text-white/80" : "text-slate-400"}`}>{categoryChips.total}</span>
            </button>
            {CATEGORY_ORDER.filter((c) => (categoryChips.counts[c] || 0) > 0).map((c) => {
              const meta = CATEGORY_META[c] || CATEGORY_META.other;
              const Icon = meta.icon;
              const on = categoryFilter === c;
              return (
                <button
                  key={c}
                  onClick={() => setCategoryFilter(c)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors border ${on ? "bg-[#6800FF] text-white border-[#6800FF]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                >
                  <Icon size={11} /> {meta.label} <span className={`text-[10.5px] tabular-nums ${on ? "text-white/80" : "text-slate-400"}`}>{categoryChips.counts[c]}</span>
                </button>
              );
            })}
          </div>
          {feedItems.length === 0 ? (
            <EmptyState configured={data.configured} accounts={data.totals.accounts} />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {feedItems.map(({ account, item }, i) => (
                <NewsCard key={`${account.domain}-${i}`} account={account} item={item} onAddToWatchlist={readOnly ? undefined : (d, co) => setWlTarget({ domain: d, company: co })} />
              ))}
            </div>
          )}
        </div>
      ) : viewMode === "feed" ? (
        feedItems.length === 0 ? (
          <EmptyState configured={data.configured} accounts={data.totals.accounts} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {feedItems.map(({ account, item }, i) => (
              <NewsCard key={`${account.domain}-${i}`} account={account} item={item} onAddToWatchlist={readOnly ? undefined : (d, co) => setWlTarget({ domain: d, company: co })} />
            ))}
          </div>
        )
      ) : filteredAccounts.length === 0 ? (
        <EmptyState configured={data.configured} accounts={data.totals.accounts} accountsView />
      ) : (
        <div className="space-y-3">
          {filteredAccounts.map((a) => (
            <AccountCard
              key={a.domain}
              account={a}
              categoryFilter={categoryFilter}
              expanded={expanded.has(a.domain)}
              onToggle={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(a.domain)) n.delete(a.domain); else n.add(a.domain); return n; })}
              onRefresh={readOnly ? undefined : () => refresh({ domains: [a.domain] })}
            />
          ))}
        </div>
      )}

      <p className="text-[10.5px] text-slate-400 px-1 leading-relaxed">
        Google News from the <strong className="text-slate-500">last {windowDays} days</strong>, brand-verified (only items whose headline or snippet mentions the account name/domain). {viewMode === "feed" ? "Sorted by published date." : "Accounts without in-window news are hidden."} Refresh-all processes {data.totals.accounts} accounts in batches of {BATCH_SIZE}.
      </p>

      {wlTarget && (
        <WatchlistPicker target={wlTarget} actor={actorEmail} projectId={projectId} onClose={() => setWlTarget(null)} />
      )}
    </div>
  );
}

function StatCell({ label, value, accent, warn, hint }: { label: string; value: number; accent?: boolean; warn?: boolean; hint?: string }) {
  return (
    <div className="bg-slate-50/70 border border-slate-200/70 rounded-xl px-3 py-2">
      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-[18px] font-bold tabular-nums leading-tight mt-0.5 ${accent ? "text-[#6800FF]" : warn ? "text-amber-600" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="text-[9.5px] text-slate-400 truncate mt-0.5" title={hint}>{hint}</p>}
    </div>
  );
}

function NewsCard({ account, item, onAddToWatchlist }: { account: AccountWithNews; item: NewsItem; onAddToWatchlist?: (domain: string, company: string) => void }) {
  const meta = CATEGORY_META[item.category] || CATEGORY_META.other;
  const Icon = meta.icon;
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group relative flex flex-col bg-white border border-slate-200 rounded-xl p-4 hover:border-[#6800FF]/40 hover:shadow-lg hover:shadow-[#6800FF]/[0.06] hover:-translate-y-0.5 transition-all duration-200"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${toneClasses(meta.tone)}`}>
          <Icon size={9} /> {meta.label}
        </span>
        <span className="text-[10.5px] font-medium text-slate-400 whitespace-nowrap">{item.publishedAt ? fmtDate(item.publishedAt) : ""}</span>
      </div>

      <div className="flex items-center gap-2 mb-2.5">
        <CompanyAvatar domain={account.domain} company={account.company} size={22} />
        <div className="min-w-0 flex-1">
          <p className="text-[11.5px] font-semibold text-slate-700 truncate" title={account.company}>{account.company}</p>
          {account.industry && <p className="text-[9.5px] text-slate-400 truncate uppercase tracking-wider" title={account.industry}>{account.industry}</p>}
        </div>
        {onAddToWatchlist && (
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onAddToWatchlist(account.domain, account.company); }}
            title="Add this account to a watchlist"
            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition-colors"
          >
            <Star size={11} /> Watchlist
          </button>
        )}
      </div>

      <h3 className="text-[13.5px] font-bold text-slate-900 leading-snug line-clamp-3 group-hover:text-[#6800FF] transition-colors">{item.title}</h3>
      {item.snippet && <p className="text-[11.5px] text-slate-500 mt-1.5 line-clamp-2 leading-relaxed">{item.snippet}</p>}

      <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-[10.5px] border-t border-slate-100 mt-3">
        <span className="text-slate-400 truncate" title={item.source}>{item.source || "News"}</span>
        <span className="inline-flex items-center gap-1 text-[#6800FF] font-semibold opacity-0 group-hover:opacity-100 transition-opacity">Read <ExternalLink size={10} /></span>
      </div>
    </a>
  );
}

function WatchlistPicker({ target, actor, projectId, onClose }: { target: { domain: string; company: string }; actor: string; projectId: string; onClose: () => void }) {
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
        body: JSON.stringify({ actor, projectId, watchlistId, domains: [target.domain], action: "add" }),
      });
      if (res.ok) setDone(`Added ${target.company || target.domain} to "${name}"`);
    } catch { /* ignore */ }
    finally { setBusyId(""); }
  }

  async function createAndAdd() {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const res = await fetch("/api/watchlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, name }),
      });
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
              <p className="text-[11.5px] text-slate-500 truncate">{target.company || target.domain}</p>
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

function EmptyState({ configured, accounts, accountsView }: { configured: boolean; accounts: number; accountsView?: boolean }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl px-5 py-16 text-center">
      <div className="w-12 h-12 rounded-2xl bg-slate-100 mx-auto flex items-center justify-center mb-3">
        <Newspaper size={22} className="text-slate-300" />
      </div>
      <p className="font-semibold text-slate-700 text-[13px]">{accountsView ? "No matching accounts" : "No fresh news"}</p>
      <p className="text-[12px] text-slate-500 mt-1 max-w-sm mx-auto">{accounts === 0 ? "Add accounts to this client to start gathering news." : configured ? "Click ‘Refresh all’ to pull the latest, or relax your filters." : "Configure SERPAPI_API_KEY to fetch news."}</p>
    </div>
  );
}

function AccountCard({ account, categoryFilter, expanded, onToggle, onRefresh }: {
  account: AccountWithNews;
  categoryFilter: NewsCategory | "all";
  expanded: boolean;
  onToggle: () => void;
  onRefresh?: () => void;
}) {
  const visibleItems = useMemo(() => {
    if (categoryFilter === "all") return account.items;
    return account.items.filter((it) => it.category === categoryFilter);
  }, [account.items, categoryFilter]);
  const itemCount = visibleItems.length;
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const it of account.items) m[it.category] = (m[it.category] || 0) + 1;
    return m;
  }, [account.items]);

  return (
    <div className={`bg-white border rounded-xl shadow-sm overflow-hidden transition-colors ${expanded ? "border-[#6800FF]/30" : "border-slate-200"}`}>
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50/60 transition-colors">
        <div className="flex items-center gap-3 min-w-0">
          <CompanyAvatar domain={account.domain} company={account.company} size={34} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-[13px] font-bold text-slate-900 truncate">{account.company}</p>
              {account.industry && <span className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400">{account.industry}</span>}
            </div>
            <p className="text-[10.5px] text-slate-500 truncate">
              <span className="tabular-nums">{account.domain}</span>
              {account.fetchedAt && <span className="ml-2">· synced {fmtDate(account.fetchedAt)}</span>}
              {account.stale && account.fetchedAt && <span className="ml-1.5 text-amber-600 font-semibold">· stale</span>}
              {!account.fetchedAt && <span className="ml-2 text-slate-400">· not fetched yet</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {Object.entries(counts).slice(0, 4).map(([cat, n]) => {
            const meta = CATEGORY_META[cat as NewsCategory] || CATEGORY_META.other;
            const Icon = meta.icon;
            return (
              <span key={cat} className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${toneClasses(meta.tone)}`} title={`${n} ${meta.label}`}>
                <Icon size={9} /> {n}
              </span>
            );
          })}
          <span className="text-[10.5px] tabular-nums font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded ml-1">{itemCount}</span>
          {expanded ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-1 border-t border-slate-100 bg-slate-50/40">
          {account.error && <p className="text-[11.5px] text-rose-700 my-2 inline-flex items-center gap-1"><AlertTriangle size={11} /> {account.error}</p>}
          {visibleItems.length === 0 ? (
            <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-slate-500 py-3">
              <span>{account.items.length === 0 ? "No news fetched for this account yet." : `No items in the "${CATEGORY_META[categoryFilter as NewsCategory]?.label || categoryFilter}" category.`}</span>
              {onRefresh && (
                <button onClick={onRefresh} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#6800FF] bg-[#6800FF]/10 hover:bg-[#6800FF]/15 rounded-lg">
                  <Sparkles size={11} /> Fetch now
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-3">
              {visibleItems.map((it, i) => (
                <NewsCard key={i} account={account} item={it} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CategorySection({ category, items }: { category: NewsCategory; items: Array<{ account: AccountWithNews; item: NewsItem }> }) {
  const meta = CATEGORY_META[category] || CATEGORY_META.other;
  const Icon = meta.icon;
  const companies = new Set(items.map((i) => i.account.domain)).size;
  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-4 py-3 flex items-center gap-3 border-b border-slate-100">
        <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: `${meta.accent}1a`, color: meta.accent }}>
          <Icon size={17} />
        </span>
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-slate-900 leading-tight">{meta.label}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{items.length} signal{items.length === 1 ? "" : "s"} · {companies} compan{companies === 1 ? "y" : "ies"}</p>
        </div>
        <span className="ml-auto text-[13px] font-bold tabular-nums px-2.5 py-1 rounded-lg shrink-0" style={{ backgroundColor: `${meta.accent}14`, color: meta.accent }}>{items.length}</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2">
        {items.map(({ account, item }, i) => (
          <CategoryNewsItem key={`${account.domain}-${i}`} account={account} item={item} category={category} />
        ))}
      </div>
    </section>
  );
}

function CategoryNewsItem({ account, item, category }: { account: AccountWithNews; item: NewsItem; category: NewsCategory }) {
  const amount = (category === "funding" || category === "acquisition") ? extractAmount(`${item.title} ${item.snippet}`) : "";
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group bg-white hover:bg-[#6800FF]/[0.03] px-4 py-3 flex flex-col border-b border-slate-100 lg:odd:border-r lg:odd:border-slate-100 transition-colors"
    >
      <div className="flex items-center gap-2 mb-1.5">
        <CompanyAvatar domain={account.domain} company={account.company} size={20} />
        <span className="text-[11.5px] font-semibold text-slate-700 truncate">{account.company}</span>
        {amount && (
          <span className="inline-flex items-center text-[10.5px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md shrink-0">{amount}</span>
        )}
        <span className="ml-auto text-[10px] text-slate-400 whitespace-nowrap shrink-0">{item.publishedAt ? fmtDate(item.publishedAt) : ""}</span>
      </div>
      <p className="text-[12.5px] font-semibold text-slate-900 leading-snug line-clamp-2 group-hover:text-[#6800FF] transition-colors">{item.title}</p>
      {item.snippet && <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-relaxed">{item.snippet}</p>}
      <span className="text-[10px] text-slate-400 mt-1.5 inline-flex items-center gap-1 min-w-0">
        <span className="truncate">{item.source || "News"}</span>
        <ExternalLink size={9} className="opacity-0 group-hover:opacity-60 shrink-0" />
      </span>
    </a>
  );
}
