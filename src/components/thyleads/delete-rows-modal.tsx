"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Trash2, X } from "lucide-react";

export default function DeleteRowsModal({ kind, count, linkedLeads, busy, onCancel, onConfirm }: {
  kind: "accounts" | "leads"; count: number; linkedLeads?: number | null; busy: boolean;
  onCancel: () => void; onConfirm: (alsoLeads: boolean) => void;
}) {
  const [alsoLeads, setAlsoLeads] = useState(false);
  const [typed, setTyped] = useState("");
  const needsTyping = count >= 25;
  const label = kind === "accounts" ? (count === 1 ? "account" : "accounts") : (count === 1 ? "lead" : "leads");
  const ready = !busy && (!needsTyping || typed.trim().toUpperCase() === "DELETE");
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/40" onClick={() => { if (!busy) onCancel(); }}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h3 className="text-[15.5px] font-bold text-slate-900 flex items-center gap-2"><Trash2 size={16} className="text-rose-600" /> Delete {count.toLocaleString()} {label}?</h3>
          <button type="button" disabled={busy} onClick={onCancel} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="px-5 py-4 space-y-3 text-[13.5px] text-slate-600">
          <p className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2.5 text-rose-800">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>This permanently removes the selected {label} from this client. A linked Google Sheet won&apos;t bring {count === 1 ? "it" : "them"} back on its next sync; uploading {count === 1 ? "it" : "them"} again will.</span>
          </p>
          {kind === "accounts" && (
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={alsoLeads} onChange={(e) => setAlsoLeads(e.target.checked)} className="mt-0.5" />
              <span>Also delete the leads linked to {count === 1 ? "this account" : "these accounts"}{linkedLeads == null ? "" : ` (${linkedLeads.toLocaleString()})`}. If you keep them, {count === 1 ? "the account" : "the accounts"} can reappear as created from those leads.</span>
            </label>
          )}
          {needsTyping && (
            <label className="block text-[12.5px] font-semibold text-slate-700">Type DELETE to confirm
              <input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus placeholder="DELETE"
                className="mt-1 w-full h-10 px-3 rounded-lg border border-slate-200 text-[14px] font-normal focus:outline-none focus:border-rose-400" />
            </label>
          )}
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-100">
          <button type="button" disabled={busy} onClick={onCancel} className="h-10 px-4 rounded-lg border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" disabled={!ready} onClick={() => onConfirm(alsoLeads)}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[13.5px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete {label}
          </button>
        </div>
      </div>
    </div>
  );
}
