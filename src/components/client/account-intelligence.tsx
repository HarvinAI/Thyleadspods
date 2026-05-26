"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Sparkles, Loader2, RefreshCw, ExternalLink, AlertTriangle, Search, DollarSign, Users as UsersIcon, TrendingUp, Briefcase, Rocket, ChevronDown, ChevronUp, Filter } from "lucide-react";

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

const CATEGORY_META: Record<NewsCategory, { label: string; bg: string; text: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  funding: { label: "Funding", bg: "bg-emerald-50 text-emerald-700", text: "text-emerald-700", icon: DollarSign },
  hiring: { label: "Hiring", bg: "bg-violet-50 text-violet-700", text: "text-violet-700", icon: UsersIcon },
  scaling: { label: "Scaling", bg: "bg-sky-50 text-sky-700", text: "text-sky-700", icon: TrendingUp },
  acquisition: { label: "M&A", bg: "bg-amber-50 text-amber-700", text: "text-amber-700", icon: Briefcase },
  product: { label: "Product", bg: "bg-indigo-50 text-indigo-700", text: "text-indigo-700", icon: Rocket },
  layoff: { label: "Layoffs", bg: "bg-rose-50 text-rose-700", text: "text-rose-700", icon: AlertTriangle },
  other: { label: "Other", bg: "bg-slate-100 text-slate-600", text: "text-slate-600", icon: Sparkles },
};

function CompanyAvatar({ domain, company, size = 28 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const initials = (company || domain || "?").trim().slice(0, 2).toUpperCase();
  const clean = (domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (errored || !clean) {
    return <span className="shrink-0 rounded-md bg-gradient-to-br from-violet-100 to-indigo-100 text-violet-700 inline-flex items-center justify-center font-bold" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{initials}</span>;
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
        body: JSON.stringify({ projectId, actor: actorEmail, force: opts?.force, domains: opts?.domains }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Refresh failed");
      if (json.refreshed === 0 && json.message) setRefreshMsg(json.message);
      else setRefreshMsg(`✓ Refreshed ${json.refreshed}/${json.total} accounts${json.failed ? ` · ${json.failed} failed` : ""}`);
      await load();
    } catch (e) {
      setRefreshMsg(e instanceof Error ? e.message : "Refresh failed");
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(""), 6000);
    }
  }

  const filteredAccounts = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.accounts.filter((a) => {
      if (q && !`${a.company} ${a.domain} ${a.industry}`.toLowerCase().includes(q)) return false;
      if (categoryFilter === "all") return true;
      return a.items.some((it) => it.category === categoryFilter);
    });
  }, [data, search, categoryFilter]);

  const totalItems = useMemo(() => filteredAccounts.reduce((s, a) => s + a.items.length, 0), [filteredAccounts]);

  if (loading && !data) {
    return <div className="bg-white border border-slate-200 rounded-xl py-20 flex items-center justify-center text-sm text-slate-500"><Loader2 size={14} className="animate-spin mr-2" /> Loading account intelligence…</div>;
  }
  if (error) return <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] font-bold text-slate-900 inline-flex items-center gap-2"><Sparkles size={16} className="text-[#6800FF]" /> Account Intelligence</h2>
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 rounded">{data.totals.accounts} accounts</span>
          </div>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            Live news for every account — funding, hiring, scaling, layoffs, acquisitions and product moves.
            {data.totals.withNews > 0 && <> · <strong className="text-slate-700">{data.totals.withNews}</strong> with news</>}
            {data.totals.stale > 0 && <> · <strong className="text-amber-700">{data.totals.stale}</strong> stale</>}
            {data.providers && data.providers.length > 0 && (
              <> · Sources: {data.providers.map((p) => (
                <span key={p} className="ml-1 inline-flex items-center px-1.5 py-0 rounded text-[10px] font-bold uppercase tracking-wider bg-violet-50 text-[#6800FF]">{p === "serpapi" ? "Google News" : p}</span>
              ))}</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => refresh()} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 rounded-lg">
            {refreshing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            {refreshing ? "Fetching…" : "Refresh news"}
          </button>
          <button onClick={() => refresh({ force: true })} disabled={refreshing || !data.configured} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50" title="Force-refresh even fresh accounts">
            <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Force refresh
          </button>
        </div>
      </header>

      {!data.configured && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-800">
          <p className="font-semibold inline-flex items-center gap-1.5"><AlertTriangle size={12} /> No news provider configured</p>
          <p className="mt-1">Add at least one to <code className="px-1 py-0.5 bg-amber-100 rounded">.env.local</code> (using both gives broader coverage):</p>
          <ul className="mt-1 ml-4 list-disc space-y-0.5">
            <li><code className="px-1 py-0.5 bg-amber-100 rounded">TAVILY_API_KEY</code> — get one at <a href="https://tavily.com" target="_blank" rel="noopener noreferrer" className="underline">tavily.com</a></li>
            <li><code className="px-1 py-0.5 bg-amber-100 rounded">SERPAPI_API_KEY</code> — get one at <a href="https://serpapi.com" target="_blank" rel="noopener noreferrer" className="underline">serpapi.com</a> (scrapes Google News)</li>
          </ul>
          <p className="mt-1">Restart the dev server after adding keys.</p>
        </div>
      )}
      {refreshMsg && <div className={`px-3 py-2 rounded-lg text-[12px] inline-flex items-center gap-1.5 ${refreshMsg.startsWith("✓") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>{refreshMsg}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2">
        <CategoryPill label="All" count={Object.values(data.categoryCounts).reduce((s, n) => s + n, 0)} active={categoryFilter === "all"} onClick={() => setCategoryFilter("all")} bg="bg-slate-100 text-slate-700" icon={Filter} />
        {(["funding", "hiring", "scaling", "acquisition", "product", "layoff"] as NewsCategory[]).map((cat) => {
          const meta = CATEGORY_META[cat];
          const count = data.categoryCounts[cat] || 0;
          const Icon = meta.icon;
          return <CategoryPill key={cat} label={meta.label} count={count} active={categoryFilter === cat} onClick={() => setCategoryFilter(categoryFilter === cat ? "all" : cat)} bg={meta.bg} icon={Icon} />;
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company or industry…" className="w-full pl-8 pr-3 py-1.5 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
        </div>
        <span className="text-[11px] text-slate-500">{filteredAccounts.length} accounts · {totalItems} news items</span>
      </div>

      <div className="space-y-2">
        {filteredAccounts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl px-5 py-16 text-center">
            <Sparkles size={28} className="text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700 text-[13px]">No matching accounts</p>
            <p className="text-[12px] text-slate-500 mt-1">{data.totals.accounts === 0 ? "Add accounts to this client to start gathering news." : data.configured ? "Click 'Refresh news' to pull the latest." : "Configure TAVILY_API_KEY to fetch news."}</p>
          </div>
        ) : filteredAccounts.map((a) => (
          <AccountNewsCard
            key={a.domain}
            account={a}
            categoryFilter={categoryFilter}
            expanded={expanded.has(a.domain)}
            onToggle={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(a.domain)) n.delete(a.domain); else n.add(a.domain); return n; })}
            onRefresh={() => refresh({ domains: [a.domain] })}
          />
        ))}
      </div>
    </div>
  );
}

function CategoryPill({ label, count, active, onClick, bg, icon: Icon }: { label: string; count: number; active: boolean; onClick: () => void; bg: string; icon: React.ComponentType<{ size?: number; className?: string }> }) {
  return (
    <button onClick={onClick} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold transition-all ${active ? "ring-2 ring-[#6800FF]/30 " + bg : bg + " opacity-90 hover:opacity-100"}`}>
      <Icon size={11} />
      <span>{label}</span>
      <span className="tabular-nums opacity-70">({count})</span>
    </button>
  );
}

function AccountNewsCard({ account, categoryFilter, expanded, onToggle, onRefresh }: {
  account: AccountWithNews;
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

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/60 transition-colors text-left">
        <div className="flex items-center gap-3 min-w-0">
          <CompanyAvatar domain={account.domain} company={account.company} size={32} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-[14px] font-semibold text-slate-900 truncate">{account.company}</p>
              {account.industry && <span className="text-[10.5px] text-slate-500">{account.industry}</span>}
            </div>
            <p className="text-[10.5px] text-slate-500 truncate">
              {account.domain}
              {account.fetchedAt && <span className="ml-2">· last synced {fmtDate(account.fetchedAt)}</span>}
              {account.stale && account.fetchedAt && <span className="ml-1.5 text-amber-600">(stale)</span>}
              {!account.fetchedAt && <span className="ml-2 text-slate-400">· not fetched yet</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {Object.entries(counts).slice(0, 5).map(([cat, n]) => {
            const meta = CATEGORY_META[cat as NewsCategory] || CATEGORY_META.other;
            return <span key={cat} className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${meta.bg}`} title={`${n} ${meta.label}`}>{meta.label} {n}</span>;
          })}
          <span className="text-[11px] tabular-nums text-slate-500">{itemCount} item{itemCount === 1 ? "" : "s"}</span>
          {expanded ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-100 px-4 py-3 bg-slate-50/30">
          {account.error && <p className="text-[11.5px] text-rose-700 mb-2 inline-flex items-center gap-1"><AlertTriangle size={11} /> {account.error}</p>}
          {visibleItems.length === 0 ? (
            <div className="flex items-center justify-between gap-2 flex-wrap text-[12px] text-slate-500 py-3">
              <span>{account.items.length === 0 ? "No news fetched for this account yet." : `No items in the "${categoryFilter}" category.`}</span>
              <button onClick={onRefresh} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-[#6800FF] bg-violet-50 hover:bg-violet-100 rounded">
                <Sparkles size={11} /> Fetch now
              </button>
            </div>
          ) : (
            <ul className="space-y-2">
              {visibleItems.map((it, i) => {
                const meta = CATEGORY_META[it.category] || CATEGORY_META.other;
                const Icon = meta.icon;
                return (
                  <li key={i} className="bg-white border border-slate-200 rounded-lg p-3 hover:border-slate-300 transition-colors">
                    <div className="flex items-start gap-2.5">
                      <span className={`shrink-0 w-7 h-7 rounded-md inline-flex items-center justify-center ${meta.bg}`}><Icon size={12} /></span>
                      <div className="min-w-0 flex-1">
                        <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-slate-900 hover:text-[#6800FF] inline-flex items-start gap-1">
                          <span className="line-clamp-2">{it.title}</span>
                          <ExternalLink size={11} className="shrink-0 mt-0.5 opacity-50" />
                        </a>
                        {it.snippet && <p className="text-[11.5px] text-slate-600 mt-1 line-clamp-2">{it.snippet}</p>}
                        <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-400">
                          <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider ${meta.bg}`}>{meta.label}</span>
                          {it.source && <span>{it.source}</span>}
                          {it.publishedAt && <span>· {fmtDate(it.publishedAt)}</span>}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
