"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Loader2, RefreshCw, Users } from "lucide-react";

type LeadColumn = {
  key: string;
  label: string;
  type: "text" | "url";
  sourceHeader?: string;
};

type LeadRow = { id: string; extras: Record<string, string> };

type Response = {
  rows: LeadRow[];
  totals: { uploaded: number };
  columns: LeadColumn[];
  updatedAt: string | null;
};

export default function ClientLeadsPortal({ projectId, clientName }: { projectId: string; clientName: string }) {
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/portal/leads?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load leads"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const rows = useMemo(() => data?.rows || [], [data?.rows]);
  const columns = useMemo<LeadColumn[]>(() => data?.columns || [], [data?.columns]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      for (const v of Object.values(r.extras || {})) {
        if (String(v).toLowerCase().includes(q)) return true;
      }
      return false;
    });
  }, [rows, search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-800">Leads</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {rows.length.toLocaleString()} leads for {clientName}
            {data?.updatedAt && <span className="ml-2 text-slate-400">· last updated {new Date(data.updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="w-44 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <button onClick={fetchData} disabled={loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="min-h-[calc(100vh-220px)] max-h-[calc(100vh-160px)] overflow-auto">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading leads…
          </div>
        ) : error ? (
          <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-sm text-slate-400">
            <Users size={22} className="text-slate-300 mx-auto mb-2" />
            {rows.length === 0 ? "No leads available yet." : "No matches for your search."}
          </div>
        ) : (
          <table className="border-collapse text-[12.5px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0" style={{ minWidth: "100%" }}>
            <thead>
              <tr className="sticky top-0 z-20 bg-white text-slate-700">
                <th className="sticky left-0 z-30 bg-[#f8f9fa] w-12 h-9 px-2 border-b border-r border-slate-300 text-[10.5px] font-bold text-center">#</th>
                {columns.map((c) => (
                  <th key={c.key} className="h-9 px-3 border-b border-r border-slate-300 text-left text-[11.5px] font-semibold min-w-[160px]">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => (
                <tr key={r.id || i} className="hover:bg-[#f0fbff]">
                  <td className="sticky left-0 z-10 bg-[#f8f9fa] w-12 h-8 px-2 border-b border-r border-slate-200 text-[10.5px] font-semibold text-slate-500 text-center tabular-nums">{i + 1}</td>
                  {columns.map((c) => {
                    const v = r.extras?.[c.key] || "";
                    if (!v) return <td key={c.key} className="h-8 px-3 border-b border-r border-slate-200 text-slate-300">—</td>;
                    if (c.type === "url") {
                      const href = v.startsWith("http") ? v : `https://${v}`;
                      return (
                        <td key={c.key} className="h-8 px-3 border-b border-r border-slate-200 text-[#6800FF] truncate max-w-[280px]">
                          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{v}</a>
                        </td>
                      );
                    }
                    return <td key={c.key} className="h-8 px-3 border-b border-r border-slate-200 text-slate-700 truncate max-w-[280px]">{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
