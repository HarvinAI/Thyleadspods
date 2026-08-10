"use client";

import { useCallback, useEffect, useState } from "react";
import { Star, X, Plus, Loader2, Check } from "lucide-react";

type WL = { id: string; name: string; count: number };

export default function WatchlistAddModal({ domains, label, actor, projectId, onClose, onDone }: {
  domains: string[];
  label: string;
  actor: string;
  projectId: string;
  onClose: () => void;
  onDone?: () => void;
}) {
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
    if (domains.length === 0) return;
    setBusyId(watchlistId);
    try {
      const res = await fetch("/api/watchlists/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, watchlistId, domains, action: "add" }),
      });
      if (res.ok) { setDone(`Added ${domains.length} account${domains.length === 1 ? "" : "s"} to "${name}"`); onDone?.(); }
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
      const id = json?.id;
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
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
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
