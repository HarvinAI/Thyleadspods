"use client";

import { useMemo, useState } from "react";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Users, Search, Loader2, RefreshCw } from "lucide-react";

type ClientLink = { projectId: string; clientName: string };
type Column = { key: string; label: string; type: "text" | "number" | "url" };
type MasterLead = {
  email: string;
  name: string;
  company: string;
  extras: Record<string, string>;
  clients: ClientLink[];
  clientCount: number;
};
type Response = {
  leads: MasterLead[];
  columns: Column[];
  totals: { leads: number; shown: number; clientsRepresented: number };
  truncated: boolean;
  builtAt: string | null;
  cleared: boolean;
  building: boolean;
};

export default function MasterLeadsView({ actorEmail, header }: { actorEmail: string; header: React.ReactNode }) {
  const [search, setSearch] = useState("");
  const [emailFilter, setEmailFilter] = useState<"all" | "has" | "none">("all");
  const [renderLimit, setRenderLimit] = useState(100);
  const [rebuilding, setRebuilding] = useState(false);
  const fetchKey = actorEmail ? `/api/admin/master-leads?actor=${encodeURIComponent(actorEmail)}` : null;
  const { data, loading, error, refresh } = useCachedFetch<Response>(fetchKey);

  const columns = useMemo<Column[]>(() => data?.columns || [], [data?.columns]);
  const leads = useMemo<MasterLead[]>(() => data?.leads || [], [data?.leads]);
  const totals = data?.totals || { leads: 0, shown: 0, clientsRepresented: 0 };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (emailFilter === "has" && !l.email) return false;
      if (emailFilter === "none" && l.email) return false;
      if (q && ![l.email, l.name, l.company, ...l.clients.map((c) => c.clientName), ...Object.values(l.extras)].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [leads, search, emailFilter]);

  const visible = useMemo(() => filtered.slice(0, renderLimit), [filtered, renderLimit]);

  async function rebuild() {
    if (!actorEmail) return;
    setRebuilding(true);
    try {
      await fetch(`/api/admin/master-leads?actor=${encodeURIComponent(actorEmail)}&refresh=1`);
      await refresh();
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Users size={18} className="text-[#6800FF]" /> Master Leads
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {totals.leads.toLocaleString()} unique leads · {totals.clientsRepresented} clients
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {header}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lead, email, company, client…"
              className="w-72 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <select value={emailFilter} onChange={(e) => setEmailFilter(e.target.value as "all" | "has" | "none")} className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" title="Filter by email">
            <option value="all">All</option>
            <option value="has">Has email</option>
            <option value="none">No email</option>
          </select>
          <button onClick={rebuild} disabled={rebuilding || loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg" title="Rebuild from clients">
            <RefreshCw size={13} className={rebuilding || loading ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      <div className="shrink-0 px-6 py-2 bg-white border-b border-slate-200 flex items-center gap-3 text-[11.5px]">
        <span className="text-slate-500">Showing {visible.length.toLocaleString()} of {filtered.length.toLocaleString()} matched · {totals.leads.toLocaleString()} total</span>
        {data?.truncated && <span className="text-amber-600">· capped at {totals.shown.toLocaleString()} for performance — use search to narrow</span>}
        {data?.cleared && <span className="text-slate-500">· master data cleared — click refresh to rebuild</span>}
      </div>

      <div className="flex-1 overflow-auto">
        {loading && leads.length === 0 ? (
          <div className="flex items-center justify-center py-20 text-sm text-slate-400"><Loader2 size={14} className="animate-spin mr-2" /> Loading leads…</div>
        ) : error ? (
          <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-sm text-slate-400"><Users size={22} className="text-slate-300 mx-auto mb-2" />{leads.length > 0 ? "No leads match your search." : "No leads in Master yet. Open a client's Verified Database → Verified Leads → “Push to Master Lead”."}</div>
        ) : (
          <table className="w-full text-[12.5px] border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
            <thead className="sticky top-0 z-10 bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
              <tr>
                <th className="px-4 py-2.5 text-left border-b border-slate-200 min-w-[220px]">Lead</th>
                <th className="px-3 py-2.5 text-left border-b border-slate-200 min-w-[160px]">Company</th>
                {columns.map((c) => (
                  <th key={c.key} className="px-3 py-2.5 text-left border-b border-slate-200 whitespace-nowrap min-w-[130px]">{c.label}</th>
                ))}
                <th className="px-3 py-2.5 text-left border-b border-slate-200 min-w-[160px]">Clients</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l, i) => (
                <tr key={`${l.email || "row"}-${i}`} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-4 py-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">{l.name || l.email || "—"}</div>
                      {l.email && <div className="text-[11px] text-slate-400 truncate">{l.email}</div>}
                    </div>
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-700 truncate">{l.company || "—"}</td>
                  {columns.map((c) => (
                    <td key={c.key} className="px-3 py-3 border-b border-slate-100 text-slate-600 truncate max-w-[220px]">{l.extras[c.key] || "—"}</td>
                  ))}
                  <td className="px-3 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-1 flex-wrap">
                      {l.clients.slice(0, 2).map((c) => (
                        <span key={c.projectId} className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#6800FF]/10 text-[#6800FF] max-w-[130px] truncate">{c.clientName}</span>
                      ))}
                      {l.clients.length > 2 && <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">+{l.clients.length - 2}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {filtered.length > visible.length && (
          <div className="flex justify-center py-4">
            <button onClick={() => setRenderLimit((n) => n + 300)} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12px] font-semibold text-[#6800FF] bg-[#6800FF]/5 hover:bg-[#6800FF]/10 rounded-lg">
              Show more ({(filtered.length - visible.length).toLocaleString()} more)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
