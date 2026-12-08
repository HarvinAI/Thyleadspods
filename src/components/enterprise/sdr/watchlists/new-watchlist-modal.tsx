"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { AccountPicker, Modal, readError, type PickAccount } from "./ui";

export default function NewWatchlistModal({ actor, onClose, onCreated, initial, listType = "accounts" }: {
  actor: string;
  listType?: "accounts" | "people";
  onClose: () => void;
  onCreated: (id: string, name: string) => void;
  initial?: PickAccount[];
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [picked, setPicked] = useState<Map<string, PickAccount>>(() => new Map((initial || []).map((a) => [a.ref, a])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function toggle(a: PickAccount) {
    setPicked((m) => { const n = new Map(m); if (n.has(a.ref)) n.delete(a.ref); else n.set(a.ref, a); return n; });
  }
  function toggleMany(rows: PickAccount[], on: boolean) {
    setPicked((m) => { const n = new Map(m); for (const a of rows) { if (on) n.set(a.ref, a); else n.delete(a.ref); } return n; });
  }

  async function create() {
    if (!name.trim()) { setError("Enter a name for the watchlist."); return; }
    setSaving(true);
    setError("");
    try {
      const r = await fetch("/api/sdr/watchlists", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, listType, name: name.trim(), description: description.trim(), refs: listType === "people" ? [] : Array.from(picked.keys()) }),
      });
      if (!r.ok) throw new Error(await readError(r, "Couldn't create the watchlist. Try again."));
      const j = await r.json();
      onCreated(String(j.id), name.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the watchlist. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const chips = Array.from(picked.values());
  return (
    <Modal
      title="New watchlist"
      subtitle={listType === "people" ? "Save people here from LinkedIn with the Harvin AI extension." : "Group target accounts to find their decision makers and run outreach."}
      onClose={onClose}
      width={listType === "people" ? 520 : 720}
      footer={(
        <>
          {error && <p className="mr-auto text-[12.5px] text-rose-600">{error}</p>}
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" disabled={saving} onClick={() => void create()} className="h-10 px-5 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] disabled:opacity-60 inline-flex items-center gap-2">
            {saving && <Loader2 size={15} className="animate-spin" />}Create watchlist{listType === "accounts" && picked.size > 0 ? ` (${picked.size})` : ""}
          </button>
        </>
      )}
    >
      <div className="grid gap-4">
        <label className="grid gap-1.5">
          <span className="text-[12.5px] font-semibold text-slate-700">Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={listType === "people" ? "e.g. Fintech CFOs" : "e.g. SaaS and fintech accounts"}
            className="h-10 px-3.5 rounded-xl border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[12.5px] font-semibold text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span></span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} rows={2} placeholder={listType === "people" ? "What ties these people together?" : "What ties these accounts together?"}
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-[13.5px] resize-none focus:outline-none focus:border-[#8B2E3A]" />
        </label>
        {listType === "accounts" && <div>
          <p className="text-[12.5px] font-semibold text-slate-700 mb-1.5">Accounts</p>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3 max-h-24 overflow-y-auto">
              {chips.map((a) => (
                <span key={a.ref} className="inline-flex items-center gap-1 pl-2.5 pr-1 h-7 rounded-lg bg-[#FAEFF1] border border-[#F2D6DA] text-[12px] font-medium text-[#70232E]">
                  {a.company}
                  <button type="button" aria-label={`Remove ${a.company}`} onClick={() => toggle(a)} className="w-5 h-5 grid place-items-center rounded hover:bg-[#F2D6DA]"><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          <AccountPicker actor={actor} selected={new Set(picked.keys())} onToggle={toggle} onToggleMany={toggleMany} />
        </div>}
      </div>
    </Modal>
  );
}
