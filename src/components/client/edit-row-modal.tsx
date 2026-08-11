"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2, Check, Pencil } from "lucide-react";

export type EditField = { key: string; label: string; type?: string; readOnly?: boolean };

// Reusable "edit this row" modal for Accounts + Leads. Shows each column as an
// editable field and saves only the changed values via onSave.
export default function EditRowModal({ title, subtitle, fields, values, onSave, onClose }: {
  title: string;
  subtitle?: string;
  fields: EditField[];
  values: Record<string, string>;
  onSave: (updates: Record<string, string>) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const d: Record<string, string> = {};
    for (const f of fields) d[f.key] = values[f.key] ?? "";
    return d;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setSaving(true); setErr("");
    try {
      const updates: Record<string, string> = {};
      for (const f of fields) {
        if (f.readOnly) continue;
        const next = (draft[f.key] ?? "").trim();
        if (next !== (values[f.key] ?? "").trim()) updates[f.key] = next;
      }
      if (Object.keys(updates).length === 0) { onClose(); return; }
      await onSave(updates);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg max-h-[86vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center shrink-0"><Pencil size={16} /></span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900 truncate">{title}</h2>
              {subtitle && <p className="text-[11.5px] text-slate-500 truncate">{subtitle}</p>}
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map((f) => (
            <div key={f.key} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">{f.label}</label>
              <input
                value={draft[f.key] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                disabled={f.readOnly}
                className="w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
          ))}
        </div>

        {err && <p className="px-5 text-[12px] text-rose-600">{err}</p>}
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save changes
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
