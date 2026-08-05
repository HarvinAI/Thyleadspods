"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Download, Loader2, FileSpreadsheet, Check, ShieldAlert } from "lucide-react";

type Col = { key: string; label: string; system: boolean; mandatory: boolean };

// Reusable "upload format" modal for Accounts + Leads. Shows the client's own
// columns (from their first linked sheet), a download-template button, and — for
// admins — a mandatory-column picker. Rows missing mandatory fields are rejected
// server-side on upload.
export default function SheetTemplateModal({ kind, projectId, actorEmail, clientName, onClose }: {
  kind: "accounts" | "leads";
  projectId: string;
  actorEmail: string;
  clientName?: string;
  onClose: () => void;
}) {
  const base = kind === "accounts" ? "/api/accounts/template" : "/api/leads/template";
  const [cols, setCols] = useState<Col[]>([]);
  const [mandatory, setMandatory] = useState<Set<string>>(new Set());
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Failed to load"); return; }
      setCols(j.columns || []);
      setMandatory(new Set((j.mandatoryColumns || []).map(String)));
      setCanEdit(!!j.canEditMandatory);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [base, projectId, actorEmail]);

  useEffect(() => { void load(); }, [load]);

  function toggle(key: string) {
    if (!canEdit) return;
    setMandatory((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }

  async function save() {
    setSaving(true); setErr(""); setFlash("");
    try {
      const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, mandatoryColumns: Array.from(mandatory) }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Save failed"); return; }
      setFlash("Mandatory columns saved.");
      setTimeout(() => setFlash(""), 2500);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setSaving(false); }
  }

  const title = kind === "accounts" ? "Accounts" : "Leads";

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg max-h-[86vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center"><FileSpreadsheet size={17} /></span>
            <div>
              <h2 className="text-[15px] font-bold text-slate-900">Upload {title} — format</h2>
              <p className="text-[11.5px] text-slate-500">{clientName ? `${clientName}'s ` : ""}columns. Download the template, fill it, and upload.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 flex-1 overflow-y-auto">
          <div className="flex items-center gap-2 mb-3">
            <a
              href={`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&download=xlsx`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
            >
              <Download size={13} /> Download template (.xlsx)
            </a>
            <a
              href={`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&download=csv`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              <Download size={13} /> .csv
            </a>
          </div>

          <div className="flex items-center gap-2 mb-2">
            <ShieldAlert size={13} className="text-amber-500" />
            <p className="text-[11.5px] text-slate-600">
              <span className="font-semibold">Mandatory columns</span> — rows missing any of these are rejected on upload.
              {canEdit ? " Tick to require." : " Set by an admin."}
            </p>
          </div>

          {loading ? (
            <div className="py-8 text-center text-slate-400"><Loader2 size={16} className="animate-spin inline" /></div>
          ) : err && cols.length === 0 ? (
            <p className="text-[12.5px] text-rose-600 py-4">{err}</p>
          ) : (
            <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-[38vh] overflow-y-auto">
              {cols.map((c) => {
                const on = mandatory.has(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggle(c.key)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ${canEdit ? "hover:bg-slate-50 cursor-pointer" : "cursor-default"}`}
                  >
                    <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-[#6800FF] border-[#6800FF] text-white" : "bg-white border-slate-300"}`}>
                      {on && <Check size={11} />}
                    </span>
                    <span className="text-[13px] text-slate-800 flex-1 truncate">{c.label}</span>
                    {on && <span className="text-[10px] font-bold uppercase tracking-wider text-[#6800FF] bg-[#f0e6ff] rounded px-1.5 py-0.5">Required</span>}
                  </button>
                );
              })}
            </div>
          )}
          {err && cols.length > 0 && <p className="text-[12px] text-rose-600 mt-2">{err}</p>}
          {flash && <p className="text-[12px] text-emerald-600 mt-2 inline-flex items-center gap-1"><Check size={12} /> {flash}</p>}
        </div>

        {canEdit && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
            <button onClick={onClose} className="px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Close</button>
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save mandatory
            </button>
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
