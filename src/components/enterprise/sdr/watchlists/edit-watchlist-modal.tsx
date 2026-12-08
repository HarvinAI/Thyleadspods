"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { AccountPicker, Logo, Modal, readError, type PickAccount } from "./ui";

type Member = { ref: string; domain: string; company: string };

export default function EditWatchlistModal({ actor, id, name, onClose, onSaved }: {
  actor: string; id: string; name: string; onClose: () => void; onSaved: (count: number) => void;
}) {
  const [members, setMembers] = useState<Map<string, Member>>(new Map());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [initial, setInitial] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}?actor=${encodeURIComponent(actor)}&all=1&sort=name&dir=asc`, { cache: "no-store" });
        if (!r.ok) throw new Error(await readError(r, "Couldn't load this watchlist. Try again."));
        const j = await r.json();
        if (cancelled) return;
        const m = new Map<string, Member>();
        for (const row of j.rows || []) m.set(row.ref, { ref: row.ref, domain: row.domain, company: row.company });
        setMembers(m);
        setInitial(new Set(m.keys()));
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't load this watchlist. Try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [actor, id]);

  function toggle(a: PickAccount | Member) {
    setMembers((m) => { const n = new Map(m); if (n.has(a.ref)) n.delete(a.ref); else n.set(a.ref, { ref: a.ref, domain: a.domain, company: a.company }); return n; });
  }
  function toggleMany(rows: PickAccount[], on: boolean) {
    setMembers((m) => { const n = new Map(m); for (const a of rows) { if (on) n.set(a.ref, { ref: a.ref, domain: a.domain, company: a.company }); else n.delete(a.ref); } return n; });
  }

  const added = Array.from(members.keys()).filter((k) => !initial.has(k));
  const removed = Array.from(initial).filter((k) => !members.has(k));

  async function save() {
    if (added.length === 0 && removed.length === 0) { onClose(); return; }
    setSaving(true);
    setError("");
    try {
      const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, add: added, remove: removed }),
      });
      if (!r.ok) throw new Error(await readError(r, "Couldn't save the watchlist. Try again."));
      const j = await r.json();
      onSaved(Number(j.count) || 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the watchlist. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const list = Array.from(members.values());
  return (
    <Modal
      title="Edit watchlist"
      subtitle={`Add or remove accounts in ${name}.`}
      onClose={onClose}
      width={760}
      footer={(
        <>
          {error ? <p className="mr-auto text-[12.5px] text-rose-600">{error}</p>
            : <p className="mr-auto text-[12.5px] text-slate-500">{added.length} to add · {removed.length} to remove</p>}
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" disabled={saving || loading} onClick={() => void save()} className="h-10 px-5 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-60 inline-flex items-center gap-2">
            {saving && <Loader2 size={15} className="animate-spin" />}Save changes
          </button>
        </>
      )}
    >
      <div className="grid gap-5 @min-[820px]:grid-cols-2">
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-slate-700 mb-2">In this watchlist ({list.length})</p>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-[400px] overflow-y-auto">
            {loading ? <div className="py-10 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
              : list.length === 0 ? <p className="py-8 text-center text-[13px] text-slate-500">No accounts yet. Choose some below.</p>
                : list.map((a) => (
                  <div key={a.ref} className="flex items-center gap-3 px-3.5 py-2">
                    <Logo domain={a.domain} name={a.company} size={28} rounded="rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-800 truncate">{a.company}</span>
                      <span className="block text-[11.5px] text-slate-500 truncate">{a.domain}</span>
                    </span>
                    <button type="button" aria-label={`Remove ${a.company}`} onClick={() => toggle(a)} className="w-7 h-7 grid place-items-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><X size={14} /></button>
                  </div>
                ))}
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-slate-700 mb-2">Add from your accounts</p>
          <AccountPicker actor={actor} selected={new Set(members.keys())} onToggle={toggle} onToggleMany={toggleMany} />
        </div>
      </div>
    </Modal>
  );
}
