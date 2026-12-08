"use client";

import { useEffect, useState } from "react";
import { Building2, Check, Loader2, Plus } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Modal, readError } from "./ui";

type Wl = { id: string; name: string; count: number; description: string };

export default function AddToWatchlistModal({ actor, refs, label, onClose, onDone }: {
  actor: string; refs: string[]; label: string; onClose: () => void; onDone: (text: string) => void;
}) {
  const [lists, setLists] = useState<Wl[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/watchlists?actor=${encodeURIComponent(actor)}&type=accounts&limit=100&sort=updated&dir=desc`, { cache: "no-store" });
        if (!r.ok) throw new Error(await readError(r, "Couldn't load your watchlists. Try again."));
        const j = await r.json();
        if (!cancelled) setLists(j.demo ? [] : j.watchlists || []);
      } catch (e) {
        if (!cancelled) { setLists([]); setError(e instanceof Error ? e.message : "Couldn't load your watchlists. Try again."); }
      }
    })();
    return () => { cancelled = true; };
  }, [actor]);

  async function addTo(w: Wl) {
    setBusy(w.id);
    setError("");
    try {
      const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(w.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, add: refs }) });
      if (!r.ok) throw new Error(await readError(r, "Couldn't add to the watchlist. Try again."));
      onDone(`Added ${label} to ${w.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add to the watchlist. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function createNew() {
    const n = name.trim();
    if (!n) { setError("Enter a name for the new watchlist."); return; }
    setBusy("new");
    setError("");
    try {
      const r = await fetch("/api/sdr/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, name: n, refs }) });
      if (!r.ok) throw new Error(await readError(r, "Couldn't create the watchlist. Try again."));
      onDone(`Created ${n} with ${label}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the watchlist. Try again.");
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal title="Add to watchlist" subtitle={`Choose where to add ${label}.`} onClose={onClose} width={520}>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
        {lists === null ? <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
          : lists.length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">No watchlists yet. Create one below.</p>
            : lists.map((w) => (
              <button key={w.id} type="button" disabled={!!busy} onClick={() => void addTo(w)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 disabled:opacity-60">
                <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0"><Building2 size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-slate-800 truncate">{w.name}</span>
                  <span className="block text-[11.5px] text-slate-500 truncate">{w.count} account{w.count === 1 ? "" : "s"}{w.description ? ` · ${w.description}` : ""}</span>
                </span>
                {busy === w.id ? <Loader2 size={15} className="animate-spin text-slate-400" /> : <Check size={15} className="text-slate-300" />}
              </button>
            ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void createNew(); }} className="flex items-center gap-2 mt-4">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="New watchlist name"
          className="flex-1 min-w-0 h-10 px-3.5 rounded-xl border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#C94C1E]" />
        <button type="submit" disabled={!!busy} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#C94C1E] text-white text-[13px] font-semibold hover:bg-[#A93D18] disabled:opacity-60")}>
          {busy === "new" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={15} />}Create
        </button>
      </form>
      {error && <p className="mt-3 text-[12.5px] text-rose-600">{error}</p>}
    </Modal>
  );
}
