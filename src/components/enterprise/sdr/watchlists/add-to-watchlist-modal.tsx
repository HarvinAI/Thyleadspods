"use client";

import { useEffect, useState } from "react";
import { Building2, Loader2, Plus, UserRound } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Modal, readError } from "./ui";

type Wl = { id: string; name: string; count: number; description: string };

export type WatchCompany = { domain: string; name: string };
export type WatchPerson = { name: string; title: string; company: string; companyDomain: string; location?: string; linkedin: string; email: string; phone: string; photo?: string };

export default function AddToWatchlistModal({ actor, refs, companies, people, label, onClose, onDone }: {
  actor: string; refs?: string[]; companies?: WatchCompany[]; people?: WatchPerson[]; label: string; onClose: () => void; onDone: (text: string, id: string) => void;
}) {
  const type = people ? "people" : "accounts";
  const noun = people ? ["person", "people"] : ["company", "companies"];
  const empty = !(refs?.length || companies?.length || people?.length);
  const what = people ? { people } : companies ? { companies } : { refs };
  const [lists, setLists] = useState<Wl[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/watchlists?actor=${encodeURIComponent(actor)}&type=${type}&limit=100&sort=updated&dir=desc`, { cache: "no-store" });
        if (!r.ok) throw new Error(await readError(r, "Couldn't load your watchlists. Try again."));
        const j = await r.json();
        if (!cancelled) setLists(j.demo ? [] : j.watchlists || []);
      } catch (e) {
        if (!cancelled) { setLists([]); setError(e instanceof Error ? e.message : "Couldn't load your watchlists. Try again."); }
      }
    })();
    return () => { cancelled = true; };
  }, [actor, type]);

  async function addTo(w: Wl) {
    setBusy(w.id);
    setError("");
    try {
      const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(w.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...(refs ? { add: refs } : what) }) });
      if (!r.ok) throw new Error(await readError(r, "Couldn't add to the watchlist. Try again."));
      const j = await r.json().catch(() => ({})) as { added?: number };
      const total = (people || companies)?.length || 0;
      onDone(j.added === 0 ? `Already in ${w.name}` : j.added !== undefined && j.added < total ? `Added ${j.added.toLocaleString("en-US")} ${noun[j.added === 1 ? 0 : 1]} to ${w.name}. The rest were already there.` : `Added ${label} to ${w.name}`, w.id);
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
      const r = await fetch("/api/sdr/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, name: n, listType: type, ...what }) });
      if (!r.ok) throw new Error(await readError(r, "Couldn't create the watchlist. Try again."));
      const j = await r.json().catch(() => ({})) as { id?: string };
      onDone(empty ? `Created ${n}` : `Created ${n} with ${label}`, j.id || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the watchlist. Try again.");
    } finally {
      setBusy("");
    }
  }

  const newForm = (
    <form onSubmit={(e) => { e.preventDefault(); void createNew(); }}>
      <label htmlFor="new-watchlist" className="block mb-1.5 text-[12.5px] font-medium text-slate-700">New watchlist</label>
      <div className="flex items-center gap-2">
        <input id="new-watchlist" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Watchlist name"
          className="flex-1 min-w-0 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400" />
        <button type="submit" disabled={!!busy || !name.trim()} className={cx("inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[var(--primary)] text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-60")}>
          {busy === "new" ? <Loader2 size={14} className="animate-spin" /> : <Plus size={15} />}Create
        </button>
      </div>
    </form>
  );
  if (empty) return (
    <Modal title="Create a watchlist" subtitle={`It starts empty. To add ${noun[1]}, select them in the table first.`} onClose={onClose} width={480}>
      {newForm}
      {error && <p role="alert" className="mt-3 text-[12.5px] text-rose-600">{error}</p>}
    </Modal>
  );
  const Icon = people ? UserRound : Building2;
  return (
    <Modal title="Add to watchlist" subtitle={`Choose where to add ${label}.`} onClose={onClose} width={520}>
      {newForm}
      <p className="mt-4 mb-1.5 text-[12.5px] font-medium text-slate-700">Existing watchlists</p>
      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
        {lists === null ? <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
          : lists.length === 0 ? <p className="py-6 text-center text-[13px] text-slate-500">{people ? "No people watchlists yet." : "No company watchlists yet."}</p>
            : lists.map((w) => (
              <button key={w.id} type="button" disabled={!!busy} onClick={() => void addTo(w)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 disabled:opacity-60">
                <span className="w-9 h-9 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0"><Icon size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-slate-800 truncate">{w.name}</span>
                  <span className="block text-[11.5px] text-slate-500 truncate">{w.count.toLocaleString("en-US")} {noun[w.count === 1 ? 0 : 1]}{w.description ? ` · ${w.description}` : ""}</span>
                </span>
                {busy === w.id ? <Loader2 size={15} className="animate-spin text-slate-400" /> : <Plus size={15} className="text-slate-400" />}
              </button>
            ))}
      </div>
      {error && <p role="alert" className="mt-3 text-[12.5px] text-rose-600">{error}</p>}
    </Modal>
  );
}
