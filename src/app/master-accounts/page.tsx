"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Building2, Search, RefreshCw, Filter, ChevronDown, ChevronUp, Megaphone, Trash2 } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { PageLoader } from "@/components/page-loader";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";
import MasterLeadsView from "@/components/client/master-leads-view";

type ClientLink = { projectId: string; clientName: string };
type Column = { key: string; label: string; type: "text" | "number" | "url" };
type MasterAccount = {
  rootKey: string;
  displayDomain: string;
  company: string;
  extras: Record<string, string>;
  clients: ClientLink[];
  clientCount: number;
  campaigns: string[];
  leadCount: number;
  score: number;
};

function ScorePill({ value }: { value: number }) {
  const cls = value >= 80 ? "bg-emerald-50 text-emerald-700"
    : value >= 60 ? "bg-sky-50 text-sky-700"
    : value >= 40 ? "bg-amber-50 text-amber-700"
    : "bg-rose-50 text-rose-700";
  return <span className={`inline-flex items-center justify-center min-w-[34px] px-2 py-0.5 rounded-md text-[11.5px] font-bold tabular-nums ${cls}`}>{Math.round(value)}</span>;
}
type Response = {
  accounts: MasterAccount[];
  columns: Column[];
  totals: { accounts: number; shown: number; clientsRepresented: number; sharedAccounts: number };
  truncated: boolean;
  builtAt?: string | null;
  cleared?: boolean;
  building?: boolean;
};

function CompanyAvatar({ domain, company, size = 32 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const initials = (company || domain || "?").trim().slice(0, 2).toUpperCase();
  const clean = (domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  if (errored || !clean) {
    return <span className="shrink-0 rounded-md bg-[#C94C1E]/10 text-[#C94C1E] inline-flex items-center justify-center font-bold" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{initials}</span>;
  }
  return (
    <span className="shrink-0 rounded-md bg-white border border-slate-200 inline-flex items-center justify-center overflow-hidden" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(clean)}&sz=64`} alt={company || clean} width={Math.round(size * 0.66)} height={Math.round(size * 0.66)} onError={() => setErrored(true)} className="object-contain" />
    </span>
  );
}

function CampaignsCell({ campaigns }: { campaigns: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  if (campaigns.length === 0) return <span className="text-slate-300 text-[11.5px]">—</span>;

  const show = () => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 288)), top: r.bottom + 4 });
  };

  return (
    <div ref={ref} className="inline-flex items-center gap-1 flex-wrap cursor-default" onMouseEnter={show} onMouseLeave={() => setPos(null)}>
      {campaigns.slice(0, 2).map((c) => (
        <span key={c} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 max-w-[150px] truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" /> <span className="truncate">{c}</span>
        </span>
      ))}
      {campaigns.length > 2 && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">+{campaigns.length - 2}</span>
      )}
      {pos && createPortal(
        <div style={{ position: "fixed", left: pos.left, top: pos.top, width: 280 }} className="z-[80] bg-white border border-slate-200 rounded-lg shadow-2xl py-1.5 text-left">
          <p className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">{campaigns.length} active campaign{campaigns.length === 1 ? "" : "s"}</p>
          <div className="max-h-[260px] overflow-y-auto py-1">
            {campaigns.map((c) => (
              <div key={c} className="flex items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700">
                <Megaphone size={11} className="text-emerald-600 shrink-0" />
                <span className="truncate">{c}</span>
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

export default function MasterAccountsPage() {
  const { user, hydrated } = useAuth();
  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "accounts");
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sharedOnly, setSharedOnly] = useState(false);
  const [emailFilter, setEmailFilter] = useState<"all" | "has" | "none">("all");
  const [channel, setChannel] = useState<Channel>("email");
  const [subTab, setSubTab] = useState<"accounts" | "leads">("accounts");
  const [renderLimit, setRenderLimit] = useState(100);
  const isSuperadmin = user?.role === "superadmin";

  const fetchKey = canAccess && user?.email ? `/api/admin/master-accounts?actor=${encodeURIComponent(user.email)}` : null;
  const { data, loading, error, refresh } = useCachedFetch<Response>(fetchKey);

  const rebuildAccounts = useCallback(async () => {
    if (!user?.email) return;
    await fetch(`/api/admin/master-accounts?actor=${encodeURIComponent(user.email)}&refresh=1`);
    await refresh();
  }, [user?.email, refresh]);

  const deleteMaster = useCallback(async () => {
    if (!isSuperadmin || !user?.email) return;
    const typed = window.prompt("This clears the Master tab's Accounts + Leads snapshot. Client data (accounts, leads, campaigns) is NOT affected — Master stays empty until you click Refresh.\n\nType DELETE to confirm:");
    if (typed !== "DELETE") return;
    const res = await fetch("/api/admin/master-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: user.email, confirm: "DELETE" }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Failed to clear master data"); return; }
    await refresh();
  }, [isSuperadmin, user?.email, refresh]);

  const columns = useMemo<Column[]>(() => data?.columns || [], [data?.columns]);
  const accounts = useMemo<MasterAccount[]>(() => data?.accounts || [], [data?.accounts]);

  const textColumns = useMemo(() => columns.filter((c) => c.type === "text"), [columns]);
  const distinctValuesFor = useCallback((key: string): string[] => {
    const set = new Set<string>();
    for (const a of accounts) { const v = a.extras[key]; if (v) set.add(String(v).trim()); }
    return Array.from(set).sort((x, y) => x.localeCompare(y));
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return accounts.filter((a) => {
      if (sharedOnly && a.clientCount < 2) return false;
      if (emailFilter !== "all") {
        const has = Object.values(a.extras || {}).some((v) => RE.test(String(v || "").trim()));
        if (emailFilter === "has" && !has) return false;
        if (emailFilter === "none" && has) return false;
      }
      if (q) {
        const hay = [a.displayDomain, a.company, ...a.clients.map((c) => c.clientName), ...a.campaigns, ...Object.values(a.extras)].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      for (const [k, v] of Object.entries(filters)) {
        if (!v) continue;
        if (String(a.extras[k] || "").trim() !== v) return false;
      }
      return true;
    });
  }, [accounts, search, filters, sharedOnly, emailFilter]);

  const visible = useMemo(() => filtered.slice(0, renderLimit), [filtered, renderLimit]);

  function clearFilters() { setSearch(""); setFilters({}); setSharedOnly(false); setEmailFilter("all"); setRenderLimit(100); }

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Accounts.</p></div>;

  const controls = (
    <>
      <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[11.5px] font-semibold">
        <button onClick={() => setSubTab("accounts")} className={subTab === "accounts" ? "px-3 py-1.5 bg-[#C94C1E] text-white" : "px-3 py-1.5 bg-white text-slate-600 hover:bg-slate-50"}>Accounts</button>
        <button onClick={() => setSubTab("leads")} className={subTab === "leads" ? "px-3 py-1.5 bg-[#C94C1E] text-white" : "px-3 py-1.5 bg-white text-slate-600 hover:bg-slate-50"}>Leads</button>
      </div>
      <ChannelToggle value={channel} onChange={setChannel} />
    </>
  );

  if (channel === "email" && subTab === "leads") {
    return <MasterLeadsView actorEmail={user?.email || ""} header={controls} />;
  }

  if (channel === "linkedin") {
    return (
      <div className="h-full flex flex-col bg-[#F5F0E6]">
        <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2"><Building2 size={18} className="text-[#0a66c2]" /> Master Accounts</h1>
          <ChannelToggle value={channel} onChange={setChannel} />
        </header>
        <div className="flex-1 overflow-auto px-6 py-4">
          <HeyReachPanel section="accounts" actorEmail={user?.email || ""} />
        </div>
      </div>
    );
  }

  const totals = data?.totals || { accounts: 0, shown: 0, clientsRepresented: 0, sharedAccounts: 0 };

  return (
    <div className="h-full flex flex-col bg-[#F5F0E6]">
      <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Building2 size={18} className="text-[#C94C1E]" /> Master Accounts
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {totals.accounts.toLocaleString()} unique accounts · {totals.clientsRepresented} clients · {totals.sharedAccounts.toLocaleString()} shared across clients
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {controls}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account, domain, client…"
              className="w-72 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
            />
          </div>
          <button onClick={() => setFiltersOpen((o) => !o)} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
            {filtersOpen ? <ChevronUp size={12} /> : <Filter size={12} />} Filters
          </button>
          <button onClick={rebuildAccounts} disabled={loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg" title="Rebuild from clients">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      {filtersOpen && (
        <div className="shrink-0 px-6 py-3 bg-slate-50/60 border-b border-slate-200">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {textColumns.map((c) => {
              const opts = distinctValuesFor(c.key);
              if (opts.length === 0) return null;
              return (
                <label key={c.key} className="flex flex-col gap-1 min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">{c.label}</span>
                  <select
                    value={filters[c.key] || ""}
                    onChange={(e) => setFilters((p) => ({ ...p, [c.key]: e.target.value }))}
                    className="px-2 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]"
                  >
                    <option value="">All</option>
                    {opts.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
              );
            })}
            <label className="flex flex-col gap-1 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sharing</span>
              <select value={sharedOnly ? "shared" : "all"} onChange={(e) => setSharedOnly(e.target.value === "shared")} className="px-2 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]">
                <option value="all">All accounts</option>
                <option value="shared">Shared by 2+ clients</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Email</span>
              <select value={emailFilter} onChange={(e) => setEmailFilter(e.target.value as "all" | "has" | "none")} className="px-2 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]">
                <option value="all">All</option>
                <option value="has">Has email</option>
                <option value="none">No email</option>
              </select>
            </label>
          </div>
        </div>
      )}

      <div className="shrink-0 px-6 py-2 bg-white border-b border-slate-200 flex items-center gap-3 text-[11.5px]">
        <button onClick={clearFilters} className="text-[#C94C1E] font-semibold hover:underline">Clear All</button>
        <span className="text-slate-500">Showing {visible.length.toLocaleString()} of {filtered.length.toLocaleString()} matched · {totals.accounts.toLocaleString()} total</span>
        {data?.truncated && <span className="text-amber-600">· capped at {totals.shown.toLocaleString()} for performance — use search/filters to narrow</span>}
      </div>

      <div className="flex-1 overflow-auto">
        {loading && accounts.length === 0 ? (
          <PageLoader label="Loading accounts" sublabel="Assembling the master account list" />
        ) : error ? (
          <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-sm text-slate-400"><Building2 size={22} className="text-slate-300 mx-auto mb-2" />{accounts.length > 0 ? "No accounts match your filters." : "No accounts in Master yet. Open a client's Verified Database → Verified Accounts → “Push to Master Account”."}</div>
        ) : (
          <table className="w-full text-[12.5px] border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-4 py-2.5 text-left border-b border-slate-200 w-[230px] min-w-[200px] max-w-[230px]">Account</th>
                <th className="px-3 py-2.5 text-center border-b border-slate-200 w-[70px]">Score</th>
                {columns.map((c) => (
                  <th key={c.key} className="px-3 py-2.5 text-left border-b border-slate-200 whitespace-nowrap min-w-[130px]">{c.label}</th>
                ))}
                <th className="px-3 py-2.5 text-left border-b border-slate-200 min-w-[200px]">Campaign</th>
                <th className="px-3 py-2.5 text-left border-b border-slate-200 min-w-[160px]">Clients</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.rootKey} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-4 py-3 border-b border-slate-100 w-[230px] max-w-[230px]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CompanyAvatar domain={a.displayDomain} company={a.company} size={32} />
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-slate-900 truncate">{a.company || a.displayDomain}</p>
                        <p className="text-[10.5px] text-slate-500 truncate">{a.displayDomain}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center border-b border-slate-100"><ScorePill value={a.score} /></td>
                  {columns.map((c) => {
                    const v = String(a.extras?.[c.key] ?? "").trim();
                    return (
                      <td key={c.key} className="px-3 py-3 border-b border-slate-100 text-slate-700 max-w-[260px] truncate min-w-[130px]" title={v}>
                        {v ? v : <span className="text-slate-300 text-[11.5px]">—</span>}
                      </td>
                    );
                  })}
                  <td className="px-3 py-3 border-b border-slate-100">
                    <CampaignsCell campaigns={a.campaigns} />
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-1 flex-wrap">
                      {a.clients.slice(0, 3).map((c) => (
                        <span key={c.projectId} className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#C94C1E]/10 text-[#C94C1E]">{c.clientName}</span>
                      ))}
                      {a.clients.length > 3 && <span className="text-[10px] font-semibold text-slate-500">+{a.clients.length - 3}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {filtered.length > visible.length && (
          <div className="flex justify-center py-4">
            <button onClick={() => setRenderLimit((n) => n + 300)} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold text-[#C94C1E] bg-[#C94C1E]/5 hover:bg-[#C94C1E]/10 rounded-lg">
              Show more ({(filtered.length - visible.length).toLocaleString()} more)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
