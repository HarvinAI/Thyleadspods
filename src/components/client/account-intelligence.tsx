"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, Loader2, RefreshCw, ExternalLink, AlertTriangle, Search, DollarSign, Users as UsersIcon, TrendingUp, Briefcase, Rocket, ChevronDown, ChevronUp, X } from "lucide-react";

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

const CATEGORY_META: Record<NewsCategory, { label: string; tone: CategoryTone; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  funding: { label: "Funding", tone: "solid", icon: DollarSign },
  acquisition: { label: "M&A", tone: "solid", icon: Briefcase },
  hiring: { label: "Hiring", tone: "soft", icon: UsersIcon },
  scaling: { label: "Scaling", tone: "soft", icon: TrendingUp },
  product: { label: "Product", tone: "soft", icon: Rocket },
  layoff: { label: "Layoffs", tone: "warn", icon: AlertTriangle },
  other: { label: "Other", tone: "muted", icon: Sparkles },
};

function toneClasses(tone: CategoryTone): string {
  if (tone === "solid") return "bg-[#6800FF] text-white";
  if (tone === "soft") return "bg-[#6800FF]/10 text-[#6800FF]";
  if (tone === "warn") return "bg-rose-50 text-rose-700 border border-rose-100";
  return "bg-slate-100 text-slate-600";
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

export default function AccountIntelligence({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [refreshMsg, setRefreshMsg] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<NewsCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"with-news" | "stale" | "empty" | "all">("with-news");
  const [viewMode, setViewMode] = useState<"feed" | "accounts">("feed");
  const [windowDays, setWindowDays] = useState<WindowDays>(30);
  const [batch, setBatch] = useState<null | { current: number; total: number; processed: number; accounts: number; found: number; failed: number }>(null);
  const cancelRef = useRef(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/accounts/intelligence?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId, actorEmail]);

  useEffect(() => { void load(); }, [load]);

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

  if (loading && !data) {
    return <div className="bg-white border border-slate-200 rounded-xl py-20 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading account intelligence…</div>;
  }
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>;
  if (!data) return null;

  const totalCategoryCount = Object.values(data.categoryCounts).reduce((s, n) => s + n, 0);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#6800FF]/5 via-white to-white">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-2 min-w-0">
              <span className="w-1 h-6 bg-[#6800FF] rounded-full" />
              <div>
                <h2 className="text-[14px] font-bold text-slate-900">Account Intelligence</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">Live news per target account — funding, hiring, scaling, M&amp;A, product moves and layoff signals.</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Window</span>
                <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value) as WindowDays)} disabled={refreshing} className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#6800FF] disabled:opacity-50">
                  <option value={7}>Last 7 days</option>
                  <option value={14}>Last 14 days</option>
                  <option value={30}>Last 30 days</option>
                  <option value={60}>Last 60 days</option>
                </select>
              </div>
              {batch ? (
                <button onClick={() => { cancelRef.current = true; }} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded-md">
                  <X size={12} /> Stop batch
                </button>
              ) : (
                <>
                  <button onClick={() => runBatchedRefresh(false)} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 rounded-md" title={`Process ${data.totals.accounts} accounts in batches of ${BATCH_SIZE}`}>
                    {refreshing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                    {refreshing ? "Fetching…" : `Refresh all (${Math.ceil(data.totals.accounts / BATCH_SIZE)} batches)`}
                  </button>
                  <button onClick={() => runBatchedRefresh(true)} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-50" title="Force-refresh every account even if fresh">
                    <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Force refresh all
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2">
            <StatCell label="Accounts" value={data.totals.accounts} accent />
            <StatCell label="With news" value={data.totals.withNews} />
            <StatCell label="Stale" value={data.totals.stale} warn={data.totals.stale > 0} />
            <StatCell label="News items" value={totalCategoryCount} />
            <StatCell label="Sources" value={(data.providers?.length || 0)} hint={(data.providers || []).map((p) => p === "serpapi" ? "Google News" : p).join(" · ") || "—"} />
          </div>

          {batch && (
            <div className="mt-3 bg-white border border-[#6800FF]/20 rounded p-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Loader2 size={11} className="animate-spin text-[#6800FF]" />
                  Batch {batch.current} of {batch.total} · {batch.processed}/{batch.accounts} accounts processed
                </span>
                <span className="text-[10.5px] text-slate-500 tabular-nums">
                  {batch.found} with news{batch.failed ? ` · ${batch.failed} failed` : ""} · {windowDays}d window
                </span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full bg-[#6800FF] rounded-full transition-all" style={{ width: `${batch.total > 0 ? (batch.current / batch.total) * 100 : 0}%` }} />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-b border-slate-200 bg-white flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded border border-slate-200 overflow-hidden text-[11.5px] font-semibold">
            <button onClick={() => setViewMode("feed")} className={`px-3 py-1.5 ${viewMode === "feed" ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>News feed</button>
            <button onClick={() => setViewMode("accounts")} className={`px-3 py-1.5 border-l border-slate-200 ${viewMode === "accounts" ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}>By account</button>
          </div>
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={viewMode === "feed" ? "Search headlines, companies, sources…" : "Search company, domain, or industry…"} className="w-full pl-8 pr-3 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#6800FF]" />
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Category</span>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as NewsCategory | "all")} className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#6800FF]">
              <option value="all">All ({totalCategoryCount})</option>
              {(["funding", "acquisition", "hiring", "scaling", "product", "layoff"] as NewsCategory[]).map((cat) => (
                <option key={cat} value={cat}>{CATEGORY_META[cat].label} ({data.categoryCounts[cat] || 0})</option>
              ))}
            </select>
          </div>
          {viewMode === "accounts" && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#6800FF]">
                <option value="with-news">With news</option>
                <option value="stale">Stale</option>
                <option value="empty">Not fetched</option>
                <option value="all">All accounts</option>
              </select>
            </div>
          )}
          <span className="text-[10.5px] font-semibold text-[#6800FF] bg-[#6800FF]/10 px-2.5 py-1 rounded">
            {viewMode === "feed" ? `${feedItems.length} news item${feedItems.length === 1 ? "" : "s"}` : `${filteredAccounts.length} of ${data.totals.accounts} · ${totalItems} items`}
          </span>
        </div>

        {!data.configured && (
          <div className="mx-5 mt-3 bg-amber-50 border border-amber-200 rounded p-3 text-[11.5px] text-amber-800">
            <p className="font-semibold inline-flex items-center gap-1.5"><AlertTriangle size={12} /> SerpAPI not configured</p>
            <p className="mt-1">Add <code className="px-1 py-0.5 bg-amber-100 rounded">SERPAPI_API_KEY</code> to <code className="px-1 py-0.5 bg-amber-100 rounded">.env.local</code> — get one at <a href="https://serpapi.com" target="_blank" rel="noopener noreferrer" className="underline">serpapi.com</a> (scrapes Google News). Restart the dev server after adding the key.</p>
          </div>
        )}
        {refreshMsg && (
          <div className="mx-5 mt-3 px-3 py-1.5 rounded text-[11.5px] inline-flex items-center gap-1.5 bg-[#6800FF]/10 text-[#6800FF] font-semibold">
            <Sparkles size={11} /> {refreshMsg}
          </div>
        )}

        {viewMode === "feed" ? (
          feedItems.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <Sparkles size={28} className="text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700 text-[13px]">No fresh news</p>
              <p className="text-[12px] text-slate-500 mt-1">{data.totals.accounts === 0 ? "Add accounts to this client to start gathering news." : data.configured ? "Click 'Refresh news' to pull the latest, or relax your filters." : "Configure SERPAPI_API_KEY to fetch news."}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12.5px] border-separate border-spacing-0">
                <thead>
                  <tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="text-left pl-5 pr-2 py-2.5 border-b border-slate-200 w-[88px]">Signal</th>
                    <th className="text-left px-3 py-2.5 border-b border-slate-200 w-[180px]">Account</th>
                    <th className="text-left px-3 py-2.5 border-b border-slate-200">Headline</th>
                    <th className="text-left px-3 py-2.5 border-b border-slate-200 w-[120px]">Source</th>
                    <th className="text-right pl-2 pr-5 py-2.5 border-b border-slate-200 w-[80px]">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {feedItems.map(({ account, item }, i) => {
                    const meta = CATEGORY_META[item.category] || CATEGORY_META.other;
                    const Icon = meta.icon;
                    const zebra = i % 2 === 0 ? "bg-white" : "bg-slate-50/40";
                    return (
                      <tr key={`${account.domain}-${i}`} className={`${zebra} hover:bg-[#6800FF]/5 transition-colors`}>
                        <td className="pl-5 pr-2 py-2.5 border-b border-slate-100 align-top">
                          <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${toneClasses(meta.tone)}`}>
                            <Icon size={9} /> {meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 border-b border-slate-100 align-top">
                          <div className="flex items-center gap-2 min-w-0">
                            <CompanyAvatar domain={account.domain} company={account.company} size={22} />
                            <div className="min-w-0">
                              <p className="text-[12px] font-semibold text-slate-900 truncate" title={account.company}>{account.company}</p>
                              {account.industry && <p className="text-[10px] text-slate-500 truncate" title={account.industry}>{account.industry}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 border-b border-slate-100 align-top">
                          <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold text-slate-900 hover:text-[#6800FF] inline-flex items-start gap-1">
                            <span className="line-clamp-2">{item.title}</span>
                            <ExternalLink size={10} className="shrink-0 mt-0.5 opacity-50" />
                          </a>
                          {item.snippet && <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{item.snippet}</p>}
                        </td>
                        <td className="px-3 py-2.5 border-b border-slate-100 align-top text-[10.5px] text-slate-500 truncate" title={item.source}>{item.source || "—"}</td>
                        <td className="pl-2 pr-5 py-2.5 border-b border-slate-100 align-top text-right text-[10.5px] text-slate-500 whitespace-nowrap">{item.publishedAt ? fmtDate(item.publishedAt) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredAccounts.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <Sparkles size={28} className="text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700 text-[13px]">No matching accounts</p>
            <p className="text-[12px] text-slate-500 mt-1">{data.totals.accounts === 0 ? "Add accounts to this client to start gathering news." : data.configured ? "Adjust filters or click 'Refresh news' to pull the latest." : "Configure SERPAPI_API_KEY to fetch news."}</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filteredAccounts.map((a, i) => (
              <AccountRow
                key={a.domain}
                account={a}
                index={i}
                categoryFilter={categoryFilter}
                expanded={expanded.has(a.domain)}
                onToggle={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(a.domain)) n.delete(a.domain); else n.add(a.domain); return n; })}
                onRefresh={() => refresh({ domains: [a.domain] })}
              />
            ))}
          </ul>
        )}

        <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/60 text-[10.5px] text-slate-500">
          Showing Google News from the <strong className="text-[#6800FF]">last {windowDays} days</strong>, brand-verified (only items whose headline or snippet mentions the account name/domain). {viewMode === "feed" ? "Sorted by published date." : "Accounts without in-window news are hidden."} Refresh-all processes {data.totals.accounts} accounts in batches of {BATCH_SIZE} ({Math.ceil(data.totals.accounts / BATCH_SIZE)} total).
        </div>
      </div>
    </div>
  );
}

function StatCell({ label, value, accent, warn, hint }: { label: string; value: number; accent?: boolean; warn?: boolean; hint?: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded px-2.5 py-1.5">
      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`text-[15px] font-bold tabular-nums leading-tight mt-0.5 ${accent ? "text-[#6800FF]" : warn ? "text-amber-700" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="text-[9.5px] text-slate-500 truncate mt-0.5" title={hint}>{hint}</p>}
    </div>
  );
}

function AccountRow({ account, index, categoryFilter, expanded, onToggle, onRefresh }: {
  account: AccountWithNews;
  index: number;
  categoryFilter: NewsCategory | "all";
  expanded: boolean;
  onToggle: () => void;
  onRefresh: () => void;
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
  const zebra = index % 2 === 0 ? "bg-white" : "bg-slate-50/40";

  return (
    <li className={`${zebra} hover:bg-[#6800FF]/5 transition-colors`}>
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-1 h-9 bg-[#6800FF] rounded-full shrink-0" style={{ opacity: account.items.length > 0 ? 1 : 0.25 }} />
          <CompanyAvatar domain={account.domain} company={account.company} size={32} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-[13px] font-semibold text-slate-900 truncate">{account.company}</p>
              {account.industry && <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">{account.industry}</span>}
            </div>
            <p className="text-[10.5px] text-slate-500 truncate">
              <span className="tabular-nums">{account.domain}</span>
              {account.fetchedAt && <span className="ml-2">· synced {fmtDate(account.fetchedAt)}</span>}
              {account.stale && account.fetchedAt && <span className="ml-1.5 text-amber-700 font-semibold">· stale</span>}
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
          <span className="text-[10.5px] tabular-nums font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded ml-1">{itemCount} item{itemCount === 1 ? "" : "s"}</span>
          {expanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
        </div>
      </button>

      {expanded && (
        <div className="px-5 pb-4 pl-[3.25rem]">
          {account.error && <p className="text-[11.5px] text-rose-700 mb-2 inline-flex items-center gap-1"><AlertTriangle size={11} /> {account.error}</p>}
          {visibleItems.length === 0 ? (
            <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-slate-500 py-2 border-t border-slate-100">
              <span>{account.items.length === 0 ? "No news fetched for this account yet." : `No items in the "${CATEGORY_META[categoryFilter as NewsCategory]?.label || categoryFilter}" category.`}</span>
              <button onClick={onRefresh} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#6800FF] bg-[#6800FF]/10 hover:bg-[#6800FF]/15 rounded">
                <Sparkles size={11} /> Fetch now
              </button>
            </div>
          ) : (
            <table className="w-full text-[12px] border-separate border-spacing-0 mt-1">
              <thead>
                <tr className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="text-left pl-3 pr-2 py-1.5 border-y border-slate-200 bg-slate-50 w-[88px]">Category</th>
                  <th className="text-left px-2 py-1.5 border-y border-slate-200 bg-slate-50">Headline</th>
                  <th className="text-left px-2 py-1.5 border-y border-slate-200 bg-slate-50 w-[110px]">Source</th>
                  <th className="text-right pl-2 pr-3 py-1.5 border-y border-slate-200 bg-slate-50 w-[78px]">Date</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((it, i) => {
                  const meta = CATEGORY_META[it.category] || CATEGORY_META.other;
                  const Icon = meta.icon;
                  return (
                    <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-slate-50/40"}>
                      <td className="pl-3 pr-2 py-2 border-b border-slate-100 align-top">
                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${toneClasses(meta.tone)}`}>
                          <Icon size={9} /> {meta.label}
                        </span>
                      </td>
                      <td className="px-2 py-2 border-b border-slate-100 align-top">
                        <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-[12px] font-semibold text-slate-900 hover:text-[#6800FF] inline-flex items-start gap-1">
                          <span className="line-clamp-2">{it.title}</span>
                          <ExternalLink size={10} className="shrink-0 mt-0.5 opacity-50" />
                        </a>
                        {it.snippet && <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{it.snippet}</p>}
                      </td>
                      <td className="px-2 py-2 border-b border-slate-100 align-top text-[10.5px] text-slate-500 truncate" title={it.source}>{it.source || "—"}</td>
                      <td className="pl-2 pr-3 py-2 border-b border-slate-100 align-top text-right text-[10.5px] text-slate-500 whitespace-nowrap">{it.publishedAt ? fmtDate(it.publishedAt) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </li>
  );
}
