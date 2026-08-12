"use client";

import { useEffect, useState } from "react";
import { X, Settings2, Check, Trash2, Plus, Loader2, Save, Star } from "lucide-react";

export type ManageColumn = {
  key: string;
  label: string;
  type: "text" | "number" | "url";
  needles?: string[];
  system?: boolean;
  custom?: boolean;
  sourceHeader?: string;
};

// Shared "Manage Columns" modal used by both the Accounts and Leads tabs so the
// two behave identically: it shows the ACTUAL columns mapped from the uploaded
// sheet/file (not a hardcoded catalog), lets you hide/show each, add custom
// fields, and persists hidden columns via the given API path.
export default function ManageColumnsModal({ apiPath, scopeLabel, allowNumber = false, persistAllColumns = false, actor, projectId, current, initialHidden, initialMandatory, onClose, onSaved }: {
  apiPath: string;
  scopeLabel: string;
  allowNumber?: boolean;
  persistAllColumns?: boolean;
  actor: string;
  projectId: string;
  current: ManageColumn[];
  initialHidden: string[];
  initialMandatory?: string[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [selected, setSelected] = useState<ManageColumn[]>(current.filter((c) => c.custom));
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden));
  const [mandatory, setMandatory] = useState<Set<string>>(() => new Set(initialMandatory || []));
  useEffect(() => {
    let off = false;
    fetch(`${apiPath}?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off && Array.isArray(j.mandatoryColumns)) setMandatory(new Set(j.mandatoryColumns.map(String))); })
      .catch(() => {});
    return () => { off = true; };
  }, [apiPath, projectId]);
  const [customLabel, setCustomLabel] = useState("");
  const [customType, setCustomType] = useState<"text" | "number" | "url">("text");
  const [customNeedles, setCustomNeedles] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const defaults = current.filter((c) => !c.custom && !c.system);
  const enabledKeys = new Set(selected.map((c) => c.key));
  const hiddenDefaultCount = defaults.filter((c) => hidden.has(c.key)).length;
  const visibleDefaultCount = defaults.length - hiddenDefaultCount;

  function removeColumn(key: string) {
    setSelected((prev) => prev.filter((c) => c.key !== key));
  }
  function toggleDefault(key: string) {
    setHidden((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }
  function toggleMandatory(key: string) {
    setMandatory((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  }
  function addCustom() {
    const label = customLabel.trim();
    if (!label) return;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!key) return;
    if (enabledKeys.has(key) || defaults.some((c) => c.key === key)) { setErr("That column already exists."); return; }
    const needles = customNeedles.split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
    setSelected((prev) => [...prev, { key, label, type: customType, needles: needles.length > 0 ? needles : [label.toLowerCase()], custom: true }]);
    setCustomLabel(""); setCustomNeedles(""); setCustomType("text"); setErr("");
  }

  async function save() {
    setSaving(true);
    setErr("");
    try {
      const columnsToSave = persistAllColumns ? [...defaults, ...selected] : selected;
      const validKeys = new Set([...defaults.map((c) => c.key), ...selected.map((c) => c.key)]);
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, columns: columnsToSave, hiddenDefaultKeys: Array.from(hidden), mandatoryColumns: Array.from(mandatory).filter((k) => validKeys.has(k)) }),
      });
      const json = await res.json();
      if (!res.ok) { setErr(json.error || "Failed to save columns"); return; }
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Settings2 size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Manage columns · {scopeLabel}</h2>
              <p className="text-[11px] text-slate-500">Toggle columns on/off, ★ star to make a column mandatory (rows missing it are rejected on import), or add your own.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"><X size={15} /></button>
        </div>
        <div className="px-5 py-4 space-y-5 max-h-[65vh] overflow-y-auto">
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mapped columns ({visibleDefaultCount}/{defaults.length} visible)</p>
              {hiddenDefaultCount > 0 && (
                <button onClick={() => setHidden((prev) => { const next = new Set(prev); for (const c of defaults) next.delete(c.key); return next; })} className="text-[10.5px] font-semibold text-[#C94C1E] hover:underline">Show all</button>
              )}
            </div>
            <p className="text-[10.5px] text-slate-500 mb-2">Click a column to hide it from the table. Hidden columns aren&apos;t deleted — re-enable them anytime.</p>
            {defaults.length === 0 ? (
              <p className="text-[11.5px] text-slate-400 italic">No columns mapped yet — upload a file or connect a sheet first.</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {defaults.map((c) => {
                  const isHidden = hidden.has(c.key);
                  const isReq = mandatory.has(c.key);
                  return (
                    <div
                      key={c.key}
                      className={`pl-2.5 pr-1.5 py-1.5 rounded-lg border text-[12px] transition-colors flex items-center gap-1.5 ${
                        isHidden
                          ? "bg-white border-slate-200 text-slate-400 hover:border-slate-300"
                          : "bg-[#f0e6ff] border-[#6800FF]/30 text-[#6800FF] hover:bg-[#e6d5ff]"
                      }`}
                    >
                      <button type="button" onClick={() => toggleDefault(c.key)} title={isHidden ? `Show "${c.label}"` : `Hide "${c.label}"`} className="flex items-center gap-1.5 min-w-0 flex-1 text-left">
                        <span className={`shrink-0 w-3.5 h-3.5 rounded border flex items-center justify-center ${isHidden ? "border-slate-300 bg-white" : "border-[#6800FF] bg-[#6800FF] text-white"}`}>
                          {!isHidden && <Check size={9} strokeWidth={3} />}
                        </span>
                        <span className={`truncate ${isHidden ? "line-through" : ""}`}>{c.label}</span>
                      </button>
                      <button type="button" onClick={() => toggleMandatory(c.key)} title={isReq ? "Mandatory — click to make optional" : "Mark as mandatory"} className="shrink-0 p-0.5">
                        <Star size={12} className={isReq ? "fill-amber-400 text-amber-500" : "text-slate-300 hover:text-amber-400"} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Custom columns ({selected.length})</p>
            </div>
            {selected.length === 0 ? (
              <p className="text-[11.5px] text-slate-400 italic">No custom columns yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {selected.map((c) => {
                  const isReq = mandatory.has(c.key);
                  return (
                  <li key={c.key} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-slate-800 truncate">{c.label}</p>
                      <p className="text-[10.5px] text-slate-500 truncate">{c.type} · matches: {(c.needles || []).join(", ") || c.label.toLowerCase()}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => toggleMandatory(c.key)} title={isReq ? "Mandatory — click to make optional" : "Mark as mandatory"} className="p-1.5 rounded hover:bg-amber-50">
                        <Star size={13} className={isReq ? "fill-amber-400 text-amber-500" : "text-slate-300 hover:text-amber-400"} />
                      </button>
                      <button onClick={() => removeColumn(c.key)} className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="border-t border-slate-200 pt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Add a custom column</p>
            <div className="grid grid-cols-[1fr_120px] gap-2 mb-2">
              <input value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Column label (e.g. Phone)" className="px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10" />
              <select value={customType} onChange={(e) => setCustomType(e.target.value as "text" | "number" | "url")} className="px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]">
                <option value="text">Text</option>
                {allowNumber && <option value="number">Number</option>}
                <option value="url">URL</option>
              </select>
            </div>
            <input value={customNeedles} onChange={(e) => setCustomNeedles(e.target.value)} placeholder="Header aliases, comma separated (e.g. phone, mobile, contact number)" className="w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 mb-2" />
            <button onClick={addCustom} disabled={!customLabel.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50">
              <Plus size={12} /> Add column
            </button>
          </div>
          {err && <div className="text-[12px] px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{err}</div>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Cancel</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg transition-colors">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save & re-sync
          </button>
        </div>
      </div>
    </div>
  );
}
