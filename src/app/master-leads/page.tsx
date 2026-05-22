"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { Users, Search, Loader2, RefreshCw, ExternalLink, Building2 } from "lucide-react";

type ClientLink = { projectId: string; clientName: string };

type LeadRow = {
  leadId: string;
  email: string;
  fullName: string;
  jobTitle: string;
  linkedinUrl: string;
  phone: string;
  domain: string;
  account: { accountId: string; companyName: string; domain: string } | null;
  clientCount: number;
  clients: ClientLink[];
  createdAt: string | null;
};

type Response = {
  leads: LeadRow[];
  totals: { leads: number; accounts: number; clientsRepresented: number };
};

export default function MasterLeadsPage() {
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
      const res = await fetch(`/api/admin/master-leads?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load leads"); return; }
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
    return data.leads.filter((l) => {
      if (minClients > 0 && l.clientCount < minClients) return false;
      if (!q) return true;
      const hay = `${l.leadId} ${l.email} ${l.fullName} ${l.jobTitle} ${l.account?.companyName || ""} ${l.clients.map((c) => c.clientName).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data, search, minClients]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Leads.</p></div>;

  const totals = data?.totals || { leads: 0, accounts: 0, clientsRepresented: 0 };

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Users size={18} className="text-[#6800FF]" /> Master Leads
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{totals.leads} leads · {totals.accounts} accounts · {totals.clientsRepresented} clients represented</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lead, email, company, title…"
              className="w-80 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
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
            No leads match these filters.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3 text-left">Lead ID</th>
                  <th className="px-4 py-3 text-left">Lead</th>
                  <th className="px-4 py-3 text-left">Job Title</th>
                  <th className="px-4 py-3 text-left">LinkedIn</th>
                  <th className="px-4 py-3 text-left">Account</th>
                  <th className="px-4 py-3 text-right">Clients</th>
                  <th className="px-4 py-3 text-left">Used by</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.leadId} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono text-xs text-[#6800FF] whitespace-nowrap">{l.leadId}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{l.fullName || <span className="text-slate-400 font-normal">—</span>}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate max-w-[260px]" title={l.email}>{l.email}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{l.jobTitle || <span className="text-slate-300">—</span>}</td>
                    <td className="px-4 py-3">
                      {l.linkedinUrl ? (
                        <a href={l.linkedinUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#0a66c2] hover:underline text-xs font-semibold">
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-sm bg-[#0a66c2] text-white text-[8px] font-bold">in</span>
                          Profile
                        </a>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      {l.account ? (
                        <div className="flex items-center gap-1.5">
                          <Building2 size={11} className="text-slate-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 truncate max-w-[160px]">{l.account.companyName || l.account.domain}</div>
                            <div className="text-[10px] font-mono text-slate-400">{l.account.accountId}</div>
                          </div>
                        </div>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className={`inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-md text-xs font-bold ${
                        l.clientCount >= 2 ? "bg-violet-50 text-[#6800FF] border border-violet-200" : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}>
                        {l.clientCount}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {l.clients.length === 0 ? (
                          <span className="text-slate-400 text-xs">—</span>
                        ) : (
                          l.clients.map((c) => (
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
