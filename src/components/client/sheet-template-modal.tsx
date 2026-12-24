"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { autoMatch } from "@/lib/column-match";
import { X, Download, Loader2, FileSpreadsheet, Check, ShieldAlert, Plus, Info, ChevronUp, ChevronDown, Trash2, RotateCcw } from "lucide-react";

type Col = { key: string; label: string; system?: boolean; mandatory: boolean; optional?: boolean; custom?: boolean };

function sampleFor(label: string): [string, string] {
  const s = label.toLowerCase();
  const p = (a: string, b: string): [string, string] => [a, b];
  if (/full name/.test(s)) return p("Rahul Sharma", "Priya Nair");
  if (/first name/.test(s)) return p("Rahul", "Priya");
  if (/last name/.test(s)) return p("Sharma", "Nair");
  if (/secondary email/.test(s)) return p("rahul.s@acme.com", "priya.n@zenith.io");
  if (/e-?mail/.test(s)) return p("rahul@acme.com", "priya@zenith.io");
  if (/contact linkedin/.test(s)) return p("linkedin.com/in/rahulsharma", "linkedin.com/in/priyanair");
  if (/company linkedin/.test(s)) return p("linkedin.com/company/acme", "linkedin.com/company/zenith");
  if (/linkedin/.test(s)) return p("linkedin.com/in/rahulsharma", "linkedin.com/in/priyanair");
  if (/company name/.test(s)) return p("Acme Analytics", "Zenith Retail");
  if (/company address/.test(s)) return p("12 MG Road", "45 Linking Rd");
  if (/company city/.test(s)) return p("Bengaluru", "Mumbai");
  if (/company country/.test(s)) return p("India", "USA");
  if (/company phone|secondary phone|phone/.test(s)) return p("+91 98765 43210", "+1 415 555 0134");
  if (/website traffic|monthly visits/.test(s)) return p("1,200,000", "850,000");
  if (/website|domain/.test(s)) return p("acme.com", "zenith.io");
  if (/category or segment|^category/.test(s)) return p("SaaS", "E-commerce");
  if (/sub-?category|sub-?segment/.test(s)) return p("Analytics", "Fashion");
  if (/sub-?department/.test(s)) return p("Demand Gen", "Field Sales");
  if (/department/.test(s)) return p("Marketing", "Sales");
  if (/seniority/.test(s)) return p("Director", "Manager");
  if (/job title|^title/.test(s)) return p("VP Marketing", "Head of Growth");
  if (/india headquarters|headquarter/.test(s)) return p("Bengaluru", "Mumbai");
  if (/location|geography/.test(s)) return p("APAC", "North America");
  if (/^city/.test(s)) return p("Bengaluru", "Mumbai");
  if (/^state|company state/.test(s)) return p("Karnataka", "Maharashtra");
  if (/^country/.test(s)) return p("India", "USA");
  if (/app presence/.test(s)) return p("Yes", "No");
  if (/cart presence/.test(s)) return p("Yes", "No");
  if (/mau|monthly active/.test(s)) return p("1,200,000", "850,000");
  if (/employee|employees/.test(s)) return p("500", "1,200");
  if (/annual revenue/.test(s)) return p("$50M", "$120M");
  if (/total funding|latest funding|funding \(in millions\)|funding in millions/.test(s)) return p("$25M", "$12M");
  if (/funding status/.test(s)) return p("Series B", "Series A");
  if (/priority/.test(s)) return p("High", "Medium");
  if (/twitter/.test(s)) return p("twitter.com/acme", "twitter.com/zenith");
  if (/criteria/.test(s)) return p("ICP match", "High intent");
  if (/subsidiary of organization/.test(s)) return p("Acme Group", "—");
  if (/subsidiary of/.test(s)) return p("Yes", "No");
  if (/sic code/.test(s)) return p("7372", "5651");
  if (/naics code/.test(s)) return p("511210", "448140");
  return p("Sample", "Example");
}

export default function SheetTemplateModal({ kind, projectId, actorEmail, clientName, onClose, onUpload, uploading, uploadFlash, uploadError, toVerified, rejectedCount, onViewRejected }: {
  kind: "accounts" | "leads";
  projectId: string;
  actorEmail: string;
  clientName?: string;
  onClose: () => void;
  onUpload?: (file: File, columnsJson?: string, mappingJson?: string) => void | Promise<void>;
  uploading?: boolean;
  uploadFlash?: string;
  uploadError?: string;
  toVerified?: boolean;
  rejectedCount?: number;
  onViewRejected?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const base = kind === "accounts" ? "/api/accounts/template" : "/api/leads/template";
  const [cols, setCols] = useState<Array<Col & { included: boolean }>>([]);
  const [presetLabel, setPresetLabel] = useState("");
  const [deletedCols, setDeletedCols] = useState<string[]>([]);
  const [canEditMandatory, setCanEditMandatory] = useState(false);
  const [newCol, setNewCol] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Failed to load"); return; }
      const excludedSet = new Set<string>(Array.isArray(j.excludedCols) ? j.excludedCols.map(String) : []);
      setCols(((j.columns || []) as Col[]).map((c) => ({ ...c, included: c.mandatory ? true : !excludedSet.has(c.key) })));
      setPresetLabel(String(j.presetLabel || ""));
      setDeletedCols(Array.isArray(j.deletedCols) ? j.deletedCols.map(String) : []);
      setCanEditMandatory(!!j.canEditMandatory);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [base, projectId, actorEmail]);

  useEffect(() => { void load(); }, [load]);

  const chosen = cols.filter((c) => c.included);
  const requiredCount = chosen.filter((c) => !c.optional).length;
  const colsParam = encodeURIComponent(chosen.map((c) => c.label).join("|"));
  const columnsJson = JSON.stringify(chosen.map((c) => ({ label: c.label, optional: !!c.optional })));
  const title = kind === "accounts" ? "Accounts" : "Leads";

  async function persist(patch: Record<string, unknown>) {
    setErr("");
    try {
      const r = await fetch(base, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, ...patch }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setErr(j.error || "That change could not be saved.");
        return false;
      }
      return true;
    } catch {
      setErr("That change could not be saved — check your connection.");
      return false;
    }
  }

  function move(idx: number, dir: -1 | 1) {
    const j = idx + dir;
    if (j < 0 || j >= cols.length) return;
    const next = [...cols];
    [next[idx], next[j]] = [next[j], next[idx]];
    setCols(next);
    void persist({ colOrder: next.map((c) => c.key) });
  }
  function toggleInclude(key: string) {
    const target = cols.find((c) => c.key === key);
    if (!target || target.mandatory) return;
    const next = cols.map((c) => (c.key === key ? { ...c, included: !c.included } : c));
    setCols(next);
    const excluded = next.filter((c) => !c.included).map((c) => c.key);
    void persist({ excludedCols: excluded });
  }
  async function addCustomCol() {
    const label = newCol.trim();
    if (!label) return;
    setNewCol("");
    try {
      if (await persist({ customCols: [{ label }] })) await load();
    } catch {  }
  }
  async function removeCol(key: string, label: string) {
    if (!window.confirm(`Remove the "${label}" column from this format?\n\nUploaded data keeps the field — it just stops being part of the required format. You can put it back from "removed" below.`)) return;
    setCols((prev) => prev.filter((c) => c.key !== key));
    await persist({ deleteCols: [key] });
    await load();
  }

  async function restoreCols() {
    await persist({ restoreCols: deletedCols });
    await load();
  }

  function toggleMandatory(key: string) {
    if (!canEditMandatory) return;
    const next = cols.map((c) => (c.key === key ? { ...c, mandatory: !c.mandatory, optional: c.mandatory, included: c.mandatory ? c.included : true } : c));
    setCols(next);
    const mandatoryCols = next.filter((c) => c.mandatory).map((c) => c.key);
    void persist({ mandatoryCols });
  }
  const [pending, setPending] = useState<{ file: File; headers: string[]; rowCount: number; first: Record<string, unknown> } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [reading, setReading] = useState(false);
  const [readErr, setReadErr] = useState("");

  async function prepare(f: File) {
    setReadErr(""); setReading(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = sheet ? XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }) : [];
      if (rows.length === 0) { setReadErr("That file has no rows."); return; }
      const headers = Object.keys(rows[0]).filter((h) => !/^__EMPTY/.test(h));
      setMapping(autoMatch(chosen.map((c) => c.label), headers, chosen.filter((c) => !c.optional).map((c) => c.label)));
      setPending({ file: f, headers, rowCount: rows.length, first: rows[0] });
    } catch (e) {
      setReadErr(e instanceof Error ? `Couldn't read that file: ${e.message}` : "Couldn't read that file.");
    } finally {
      setReading(false);
    }
  }

  function confirmImport() {
    if (!pending || !onUpload) return;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(mapping)) if (v) clean[k] = v;
    void onUpload(pending.file, columnsJson, JSON.stringify(clean));
    setPending(null);
  }

  const doUpload = (f: File) => { void prepare(f); };
  const missingRequired = pending ? chosen.filter((c) => !c.optional && !mapping[c.label]) : [];
  const unusedHeaders = pending ? pending.headers.filter((h) => !Object.values(mapping).includes(h)) : [];

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[96vw] max-w-6xl h-[90vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-gradient-to-b from-slate-50/80 to-white">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center"><FileSpreadsheet size={18} /></span>
            <div>
              <h2 className="text-[16px] font-bold text-slate-900">Import {title}{toVerified ? " to Verified DB" : ""}</h2>
              <p className="text-[12px] text-slate-500">{clientName ? `${clientName} · ` : ""}{pending ? "Step 2 of 2 — match your file's columns, then import." : "download the template, fill it, then choose your file."}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="px-6 py-5 flex-1 overflow-y-auto space-y-5">
          {!pending && (
          <div className="rounded-xl border border-[#F2D6DA] bg-[#FAEFF1]/30 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#F2D6DA]/70 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[#8B2E3A]"><Info size={14} /> Required Format</span>
              {presetLabel && <span className="text-[10px] font-bold uppercase tracking-wider text-[#8B2E3A] bg-white border border-[#E7B2B9] rounded-full px-2 py-0.5">{presetLabel}</span>}
            </div>
            <div className="px-4 py-3">
              <p className="text-[11.5px] text-slate-600 mb-2.5">
                Choose which columns to include and reorder them, or <span className="font-semibold text-slate-700">add your own</span> below. {canEditMandatory ? <>Click a column&apos;s <span className="font-semibold text-[#8B2E3A]">Req/Opt</span> badge to set which are <span className="font-semibold">mandatory</span> (rows missing them are rejected on import).</> : <><span className="text-[#8B2E3A] font-semibold">Req</span> columns are mandatory and can&apos;t be unselected.</>}
              </p>

              {loading ? (
                <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
              ) : err && cols.length === 0 ? (
                <p className="text-[12.5px] text-rose-600 py-4">{err}</p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden flex flex-col max-h-[46vh]">
                    <div className="px-3 py-2 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                      <span>Columns</span><span>{chosen.length} selected</span>
                    </div>
                    <div className="overflow-y-auto divide-y divide-slate-50">
                      {cols.map((col, i) => (
                        <div key={col.key} className={`flex items-center gap-2 px-2.5 py-2 ${col.included ? "" : "opacity-45"}`}>
                          <button
                            type="button"
                            onClick={() => toggleInclude(col.key)}
                            disabled={col.mandatory}
                            title={col.mandatory ? "Mandatory column — always included" : "Include / exclude this column"}
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${col.mandatory ? "cursor-not-allowed opacity-70" : "cursor-pointer"} ${col.included ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]" : "bg-white border-slate-300"}`}
                          >
                            {col.included && <Check size={11} />}
                          </button>
                          <span className="flex-1 min-w-0 text-[12.5px] text-slate-800 truncate">{col.label}</span>
                          {canEditMandatory ? (
                            <button type="button" onClick={() => toggleMandatory(col.key)} title={col.mandatory ? "Mandatory — click to make optional" : "Optional — click to make mandatory"} className={`text-[8.5px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 shrink-0 border transition-colors ${col.mandatory ? "text-[#8B2E3A] bg-[#FAEFF1] border-[#8B2E3A]/30" : "text-slate-400 bg-white border-slate-200 hover:border-[#8B2E3A]/40"}`}>{col.mandatory ? "Req" : "Opt"}</button>
                          ) : (
                            !col.optional && <span className="text-[8.5px] font-bold uppercase tracking-wider text-[#8B2E3A] bg-[#FAEFF1] rounded px-1.5 py-0.5 shrink-0">Req</span>
                          )}
                          <div className="flex flex-col shrink-0">
                            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="text-slate-300 hover:text-[#8B2E3A] disabled:opacity-30 leading-none"><ChevronUp size={13} /></button>
                            <button type="button" onClick={() => move(i, 1)} disabled={i === cols.length - 1} className="text-slate-300 hover:text-[#8B2E3A] disabled:opacity-30 leading-none"><ChevronDown size={13} /></button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeCol(col.key, col.label)}
                            title="Remove this column from the format"
                            aria-label={`Remove ${col.label}`}
                            className="shrink-0 p-1 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="px-2.5 py-2 border-t border-slate-100 bg-slate-50/50 flex items-center gap-1.5">
                      <input
                        value={newCol}
                        onChange={(e) => setNewCol(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addCustomCol(); } }}
                        placeholder="Add a column…"
                        className="flex-1 min-w-0 px-2 py-1.5 text-[12px] bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#8B2E3A]"
                      />
                      <button type="button" onClick={() => void addCustomCol()} disabled={!newCol.trim()} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] rounded-md disabled:opacity-50 shrink-0"><Plus size={12} /> Add</button>
                      {deletedCols.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void restoreCols()}
                          title={`Put back: ${deletedCols.join(", ")}`}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-slate-500 hover:text-[#8B2E3A] shrink-0"
                        >
                          <RotateCcw size={11} /> Restore {deletedCols.length}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white overflow-auto max-h-[46vh]">
                    <table className="text-left border-collapse min-w-max">
                      <thead className="sticky top-0 z-20">
                        <tr>
                          <th className="sticky left-0 z-30 bg-slate-100 px-3 py-2.5 text-[10px] font-bold text-slate-400 border-b border-r border-slate-200 text-center">#</th>
                          {chosen.map((col) => (
                            <th key={col.key} className={`px-3 py-2 border-b border-r border-slate-200 whitespace-nowrap align-top ${col.optional ? "bg-slate-50" : "bg-[#FAEFF1]"}`}>
                              <div className={`text-[12px] font-bold ${col.optional ? "text-slate-600" : "text-[#8B2E3A]"}`}>{col.label}</div>
                              <div className={`text-[8.5px] font-bold uppercase tracking-wider mt-0.5 ${col.optional ? "text-slate-400" : "text-[#8B2E3A]/70"}`}>{col.optional ? "Optional" : "Required"}</div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[0, 1].map((ri) => (
                          <tr key={ri} className="even:bg-slate-50/40">
                            <td className="sticky left-0 z-10 bg-white even:bg-slate-50 px-3 py-2 text-[11px] text-slate-400 border-r border-slate-100 tabular-nums text-center">{ri + 1}</td>
                            {chosen.map((col) => (
                              <td key={col.key} className="px-3 py-2 text-[12px] text-slate-600 whitespace-nowrap border-r border-slate-50">{sampleFor(col.label)[ri]}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-3 flex-wrap">
                <span className="text-[11px] text-slate-500">{chosen.length} columns · <span className="font-semibold text-slate-700">{requiredCount} required</span></span>
                <div className="flex items-center gap-2">
                  <a
                    href={`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&cols=${colsParam}&download=xlsx`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg"
                  >
                    <Download size={13} /> Download template (.xlsx)
                  </a>
                  <a
                    href={`${base}?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&cols=${colsParam}&download=csv`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <Download size={13} /> .csv
                  </a>
                </div>
              </div>
            </div>
          </div>
          )}

          {onUpload && (
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) { doUpload(f); } if (fileRef.current) fileRef.current.value = ""; }}
            />
          )}

          {onUpload && pending && (
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-[13.5px] font-bold text-slate-900">Match your columns</p>
                  <p className="text-[11.5px] text-slate-500">{pending.file.name} · {pending.rowCount.toLocaleString()} {pending.rowCount === 1 ? "row" : "rows"}. We matched what we could; change any that are wrong.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setPending(null)} className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:text-[#8B2E3A]">Change format</button>
                  <button onClick={() => fileRef.current?.click()} className="px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Choose a different file</button>
                  <button onClick={confirmImport} disabled={uploading} className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-60 rounded-lg">
                    {uploading ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Import {pending.rowCount.toLocaleString()} {pending.rowCount === 1 ? "row" : "rows"}
                  </button>
                </div>
              </div>
              {missingRequired.length > 0 && (
                <p className="px-4 py-2 text-[12px] text-amber-800 bg-amber-50 border-b border-amber-200">
                  Not matched yet: <b>{missingRequired.map((c) => c.label).join(", ")}</b>. Rows without these are set aside as incomplete.
                </p>
              )}
              <div className="max-h-[56vh] overflow-auto">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-white sticky top-0 text-slate-500">
                    <tr className="border-b border-slate-100">
                      <th className="px-4 py-2 text-left font-semibold">Column in {title}</th>
                      <th className="px-4 py-2 text-left font-semibold">Column in your file</th>
                      <th className="px-4 py-2 text-left font-semibold">First row</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {chosen.map((c) => {
                      const v = mapping[c.label] || "";
                      return (
                        <tr key={c.key}>
                          <td className="px-4 py-2 font-medium text-slate-800">{c.label}{!c.optional && <span className="ml-1.5 text-[10px] font-bold text-[#8B2E3A]">REQUIRED</span>}</td>
                          <td className="px-4 py-2">
                            <select value={v} onChange={(e) => setMapping((m) => ({ ...m, [c.label]: e.target.value }))}
                              className={`w-full max-w-[260px] px-2.5 py-1.5 text-[12.5px] border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 ${v ? "border-slate-200" : !c.optional ? "border-amber-300 bg-amber-50/40" : "border-slate-200"}`}>
                              <option value="">— Not in my file —</option>
                              {pending.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </td>
                          <td className="px-4 py-2 text-slate-500 truncate max-w-[240px]">{v ? String(pending.first[v] ?? "") || "—" : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {unusedHeaders.length > 0 && (
                <p className="px-4 py-2 text-[11.5px] text-slate-500 border-t border-slate-100">Also kept as extra columns: {unusedHeaders.slice(0, 12).join(", ")}{unusedHeaders.length > 12 ? ` +${unusedHeaders.length - 12} more` : ""}</p>
              )}
            </div>
          )}

          {onUpload && !pending && (
            <div>
              <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-6 py-7 flex flex-col items-center text-center">
                <span className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-slate-400 flex items-center justify-center mb-3"><FileSpreadsheet size={22} /></span>
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-[13px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-60 rounded-xl"
                >
                  {uploading || reading ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} {uploading ? "Uploading…" : reading ? "Reading file…" : "Choose Excel File"}
                </button>
                <p className="text-[11.5px] text-slate-400 mt-2.5">Your file&apos;s headers are matched to the {chosen.length} chosen columns — extra columns are kept too. Supports .xlsx, .xls, .csv{toVerified ? " — imported straight into the Verified Database" : ""}</p>
              </div>
              {readErr && <div className="mt-3 text-[12px] px-3 py-2 rounded-lg border bg-rose-50 border-rose-200 text-rose-700">{readErr}</div>}
              {(uploadError || uploadFlash) && (
                <div className={`mt-3 text-[12px] px-3 py-2 rounded-lg border flex items-center justify-between gap-3 w-full ${uploadError ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                  <span className="inline-flex items-center gap-1.5">{uploadError ? <ShieldAlert size={13} /> : <Check size={13} />} {uploadError || uploadFlash}</span>
                  {!uploadError && (rejectedCount || 0) > 0 && onViewRejected && (
                    <button onClick={onViewRejected} className="shrink-0 font-semibold text-rose-700 hover:text-rose-800 underline">View {rejectedCount} rejected</button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end">
          <button onClick={onClose} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Close</button>
        </div>
      </div>
    </>,
    document.body,
  );
}
