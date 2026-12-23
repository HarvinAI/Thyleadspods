"use client";

import { useEffect, useRef, useState } from "react";
import { ListPlus, Loader2, Plus, Search } from "lucide-react";
import { ALL_LISTS, useRuns } from "@/components/enterprise/data-building/builds-list";
import { n, saveCompanies, type Picked } from "@/components/enterprise/data-building/explore/api";

export default function SaveList({ actor, profileId, picked, onSaved }: { actor: string; profileId: string; picked: Map<string, Picked>; onSaved: (r: { id: string; message: string }) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label="Save to list" data-save-list
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-800 whitespace-nowrap hover:border-slate-300">
        <ListPlus size={15} /><span data-label>Save to list</span>
      </button>
      {open && <Panel actor={actor} profileId={profileId} picked={picked} onClose={() => setOpen(false)} onSaved={(r) => { setOpen(false); onSaved(r); }} />}
    </div>
  );
}

function Panel({ actor, profileId, picked, onClose, onSaved }: { actor: string; profileId: string; picked: Map<string, Picked>; onClose: () => void; onSaved: (r: { id: string; message: string }) => void }) {
  const runs = useRuns(actor, 0, ALL_LISTS);
  const [name, setName] = useState("");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!(e.target as Element).closest?.("[data-save-list]") && box.current && !box.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  const count = picked.size;
  const lists = (runs || []).filter((r) => (r.status === "done" || r.status === "partial") && r.saved !== false);
  const shown = lists.filter((r) => r.name.toLowerCase().includes(find.trim().toLowerCase()));
  const save = async (to: { id: string } | { name: string }) => {
    if (busy) return;
    setBusy("id" in to ? to.id : "new"); setError("");
    const r = await saveCompanies(actor, Array.from(picked.values()), to, profileId);
    setBusy("");
    if ("error" in r) { setError(r.error); return; }
    onSaved(r);
  };
  const field = "w-full h-9 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400";
  return (
    <div ref={box} role="dialog" aria-label="Save to list" className="absolute right-0 top-11 z-40 w-[320px] rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="px-4 pt-3.5 pb-3">
        <p className="text-[13.5px] font-semibold text-slate-900">{count ? `Save ${n(count)} ${count === 1 ? "company" : "companies"}` : "Save to a list"}</p>
        <p className="mt-0.5 text-[12.5px] text-slate-500">{count ? "Saving is free." : "Select companies in the table first."}</p>
      </div>
      {count > 0 && (
        <>
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save({ name: name.trim() }); }} className="px-4 pb-3.5">
            <label htmlFor="new-list-name" className="block mb-1.5 text-[12.5px] font-medium text-slate-700">New list</label>
            <div className="flex gap-2">
              <input id="new-list-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="List name" className={`${field} px-3`} />
              <button type="submit" disabled={!name.trim() || !!busy} className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[var(--primary)] text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-50">
                {busy === "new" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}Create
              </button>
            </div>
          </form>
          <div className="border-t border-slate-200 px-4 pt-3 pb-2">
            <p className="text-[12.5px] font-medium text-slate-700">Add to an existing list</p>
            {lists.length > 6 && (
              <label className="relative block mt-2">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search lists" aria-label="Search lists" className={`${field} pl-8 pr-3`} />
              </label>
            )}
          </div>
          <ul className="max-h-[240px] overflow-y-auto overscroll-contain px-2 pb-2">
            {runs === null && <li className="px-2 py-2 text-[13px] text-slate-500">Loading lists</li>}
            {runs !== null && shown.length === 0 && <li className="px-2 py-2 text-[13px] text-slate-500">{lists.length ? "No lists match." : "No lists yet. Create one above."}</li>}
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => void save({ id: r.id })} disabled={!!busy} className="w-full flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-[13px] text-slate-800 hover:bg-slate-50 disabled:opacity-60">
                  <span className="min-w-0 truncate" title={r.name}>{r.name || "Untitled list"}</span>
                  {busy === r.id ? <Loader2 size={13} className="shrink-0 animate-spin" /> : <span className="shrink-0 text-[12px] text-slate-400 tabular-nums">{n(r.counts?.resultAccounts || 0)}</span>}
                </button>
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="border-t border-slate-200 px-4 py-2.5 text-[12.5px] text-rose-600">{error}</p>}
        </>
      )}
    </div>
  );
}
