"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { Building2, Search, Loader2, RefreshCw, ExternalLink } from "lucide-react";

type ClientLink = { projectId: string; clientName: string };

type AccountRow = {
  accountId: string;
  domain: string;
  companyName: string;
  companyLinkedinUrl: string;
  leadCount: number;
  clientCount: number;
  clients: ClientLink[];
  createdAt: string | null;
};

type Response = {
  accounts: AccountRow[];
  totals: { accounts: number; leads: number; clientsRepresented: number };
};

export default function MasterAccountsPage() {
  const { user, hydrated } = useAuth();
  const canAccess = !!user && ["admin", "superadmin"].includes(user.role);
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [minClients, setMinClients] = useState(0);

  const fetchData = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/master-accounts?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load accounts"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => { if (canAccess) void fetchData(); }, [canAccess, fetchData]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.accounts.filter((a) => {
      if (minClients > 0 && a.clientCount < minClients) return false;
      if (!q) return true;
      const hay = `${a.accountId} ${a.companyName} ${a.domain} ${a.clients.map((c) => c.clientName).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data, search, minClients]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Accounts.</p></div>;

  const totals = data?.totals || { accounts: 0, leads: 0, clientsRepresented: 0 };

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Building2 size={18} className="text-[#6800FF]" /> Master Accounts
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{totals.accounts} accounts · {totals.leads} leads · {totals.clientsRepresented} clients represented</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account, domain, client…"
              className="w-72 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <select
            value={minClients}
            onChange={(e) => setMinClients(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
          >
            <option value={0}>All</option>
            <option value={2}>Shared (2+ clients)</option>
            <option value={3}>3+ clients</option>
          </select>
          <button
            onClick={fetchData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-60"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-auto px-6 py-4">
        {loading && !data ? (
          <div className="flex items-center justify-center py-20 text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-12 text-sm text-slate-500 text-center">
            No accounts match these filters.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3 text-left">Account ID</th>
                  <th className="px-4 py-3 text-left">Company</th>
                  <th className="px-4 py-3 text-left">Domain</th>
                  <th className="px-4 py-3 text-left">LinkedIn</th>
                  <th className="px-4 py-3 text-right">Leads</th>
                  <th className="px-4 py-3 text-right">Clients</th>
                  <th className="px-4 py-3 text-left">Used by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((a) => (
                  <tr key={a.accountId} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono text-xs text-[#6800FF] whitespace-nowrap">{a.accountId}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{a.companyName || <span className="text-slate-400 font-normal">—</span>}</td>
                    <td className="px-4 py-3 text-slate-600 font-mono text-xs">{a.domain || "—"}</td>
                    <td className="px-4 py-3">
                      {a.companyLinkedinUrl ? (
                        <a href={a.companyLinkedinUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#0a66c2] hover:underline text-xs font-semibold">
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-sm bg-[#0a66c2] text-white text-[8px] font-bold">in</span>
                          Profile
                        </a>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-slate-800">{a.leadCount}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className={`inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-md text-xs font-bold ${
                        a.clientCount >= 2 ? "bg-violet-50 text-[#6800FF] border border-violet-200" : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}>
                        {a.clientCount}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {a.clients.length === 0 ? (
                          <span className="text-slate-400 text-xs">—</span>
                        ) : (
                          a.clients.map((c) => (
                            <Link
                              key={c.projectId}
                              href={`/client/${encodeURIComponent(c.projectId)}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-violet-50 text-[#6800FF] border border-violet-200 hover:bg-violet-100"
                            >
                              {c.clientName}
                              <ExternalLink size={9} />
                            </Link>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
