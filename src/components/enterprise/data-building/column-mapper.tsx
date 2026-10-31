"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, CircleAlert, FileSpreadsheet, Loader2, Plus, Sparkles, Trash2, Upload, Users, Building2, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { ACCOUNT_FIELDS, LEAD_FIELDS, autoMap, normDomain, resolveColumn, type BuildField, type Mapping } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES } from "@/lib/enterprise/pricing";

export type SheetUpload = { fileName: string; headers: string[]; rows: Array<Record<string, unknown>>; mapping: Mapping; active?: string[]; custom?: Array<{ key: string; label: string }> };

export const customKey = (label: string) => `x_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40)}`;
const LOCKED: Record<"accounts" | "leads", string[]> = { accounts: ["company_name", "domain"], leads: ["full_name", "company_domain"] };

const MAX_ROWS = { accounts: 5000, leads: 10000 };
const NONE = "__none__";

export const ACCT_PREFIX = "acct_";
const ACCOUNT_IN_LEADS: BuildField[] = ACCOUNT_FIELDS.filter((f) => f.key !== "company_name" && f.key !== "domain")
  .map((f) => ({ ...f, key: `${ACCT_PREFIX}${f.key}`, label: `${f.label} (company)`, optional: true, enrichable: true, aliases: f.key === "location" || f.key === "country" ? [] : f.aliases.filter((a) => !["name", "company", "type", "model", "size", "url", "web", "site", "linkedin", "linkedin url"].includes(a)) }));

export function allFieldsFor(kind: "accounts" | "leads", u?: SheetUpload | null): BuildField[] {
  const base = kind === "accounts" ? ACCOUNT_FIELDS : [...LEAD_FIELDS, ...ACCOUNT_IN_LEADS];
  const custom = (u?.custom || []).map((c) => ({ key: c.key, label: c.label, enrichable: true, aliases: [c.label.toLowerCase()] }));
  return [...base, ...custom];
}

export function fieldsFor(kind: "accounts" | "leads", u?: SheetUpload | null): BuildField[] {
  const all = allFieldsFor(kind, u);
  if (!u?.active) return all.filter((f) => !f.optional);
  return all.filter((f) => u.active!.includes(f.key));
}

export function defaultActive(kind: "accounts" | "leads", mapping: Mapping): string[] {
  return allFieldsFor(kind).filter((f) => !f.optional || mapping[f.key]?.column).map((f) => f.key);
}

export function canonicalRows(kind: "accounts" | "leads", u: SheetUpload): Array<Record<string, string>> {
  const cols = fieldsFor(kind, u).map((f) => [f.key, resolveColumn(u.headers, u.mapping[f.key])] as const).filter(([, c]) => c);
  return u.rows.map((r) => {
    const o: Record<string, string> = {};
    for (const [k, c] of cols) { const v = String(r[c] ?? "").trim(); if (v) o[k] = v; }
    return o;
  }).filter((o) => Object.keys(o).length > 0);
}

export type Coverage = { key: string; label: string; enrichable: boolean; column: string; filled: number; pct: number };

export function coverage(kind: "accounts" | "leads", u: SheetUpload): Coverage[] {
  const n = Math.max(1, u.rows.length);
  return fieldsFor(kind, u).map((f) => {
    const column = resolveColumn(u.headers, u.mapping[f.key]);
    const filled = column ? u.rows.filter((r) => String(r[column] ?? "").trim()).length : 0;
    return { key: f.key, label: f.label, enrichable: !!f.enrichable, column, filled, pct: Math.round((filled / n) * 100) };
  });
}

export function uploadProblems(kind: "accounts" | "leads", u: SheetUpload): string[] {
  const out: string[] = [];
  const has = (k: string) => !!resolveColumn(u.headers, u.mapping[k]);
  if (kind === "accounts") {
    if (!has("domain")) out.push("Map the Domain column. It's how Harvin recognises each company.");
    else {
      const col = resolveColumn(u.headers, u.mapping.domain);
      const valid = u.rows.filter((r) => normDomain(String(r[col] ?? ""))).length;
      if (valid === 0) out.push("None of the rows have a valid domain, like acme.com.");
    }
  } else {
    if (!has("full_name") && !has("first_name") && !has("email")) out.push("Map a name or email column so Harvin can tell leads apart.");
    if (!has("company_domain") && !has("email")) out.push("Map the company domain. Harvin uses it to find each lead's account details.");
  }
  return out;
}

async function parseFile(file: File): Promise<{ headers: string[]; rows: Array<Record<string, unknown>> }> {
  const XLSX = await import("xlsx");
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return { headers: [], rows: [] };
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).filter((h) => h && !/^__EMPTY/.test(h));
  return { headers, rows };
}

function FieldRow({ f, u, onPick, cov, onRemove, note }: { f: BuildField; u: SheetUpload; onPick: (v: { column: string; manual?: boolean } | undefined) => void; cov: Coverage; onRemove?: () => void; note?: string }) {
  const pick = u.mapping[f.key];
  const added = !!f.optional || f.key.startsWith("x_");
  const sel = pick?.column && u.headers.includes(pick.column) ? pick.column : NONE;
  const phone = f.key === "phone";
  const sample = cov.column ? String(u.rows.find((r) => String(r[cov.column] ?? "").trim())?.[cov.column] ?? "") : "";
  const status = !cov.column
    ? phone ? { text: "Reveal phones from the people list", cls: "text-indigo-600", icon: Sparkles } : { text: added ? "Harvin will research this" : "Harvin will fill this", cls: "text-indigo-600", icon: Sparkles }
    : cov.pct === 100 ? { text: "Complete", cls: "text-emerald-600", icon: CheckCircle2 }
      : { text: phone ? `${cov.pct}% filled` : `${cov.pct}% filled · Harvin fills the rest`, cls: "text-indigo-600", icon: Sparkles };
  const Icon = status.icon;
  return (
    <tr className="border-t border-slate-100">
      <td className="px-4 py-3 align-middle">
        <span className="text-[13.5px] font-semibold text-slate-800">{f.label}</span>
        {f.required && <span className="ml-2 inline-flex h-5 px-1.5 items-center rounded bg-rose-50 text-rose-600 text-[10.5px] font-bold">REQ</span>}
        {f.premium && <span title="1 credit for each account where Harvin finds a value" className="ml-2 inline-flex h-5 px-1.5 items-center rounded bg-amber-50 text-amber-700 text-[10.5px] font-bold">PREMIUM</span>}
      </td>
      <td className="px-4 py-3 align-middle">
        <div className="flex flex-col gap-1.5 min-w-[220px]">
          <span className="relative">
            <select value={sel} aria-label={`Column for ${f.label}`}
              onChange={(e) => { const v = e.target.value; onPick(v === NONE ? undefined : { column: v }); }}
              className={cx("appearance-none w-full h-10 pl-3 pr-9 rounded-lg border text-[13.5px] focus:outline-none focus:border-[#C94C1E]", cov.column ? "border-emerald-200 bg-white" : "border-indigo-200 bg-indigo-50/40 text-indigo-700 font-medium")}>
              <option value={NONE}>Enrich with Harvin</option>
              {u.headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
            <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </span>
        </div>
      </td>
      <td className="px-4 py-3 align-middle text-[12.5px] text-slate-500 max-w-[220px] truncate" title={sample}>{sample || "No sample"}</td>
      <td className="px-4 py-3 align-middle">
        <span className={cx("inline-flex items-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap", status.cls)}><Icon size={14} />{status.text}</span>
        {note && <span className="block text-[11.5px] text-slate-500 mt-0.5">{note}</span>}
      </td>
      <td className="pr-3 py-3 align-middle w-10">
        {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${f.label}`} title="Remove this column" className="p-1.5 rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"><X size={15} /></button>}
      </td>
    </tr>
  );
}

export default function SheetCard({ kind, value, onChange, onError }: { kind: "accounts" | "leads"; value: SheetUpload | null; onChange: (u: SheetUpload | null) => void; onError: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const fields = fieldsFor(kind, value);
  const title = kind === "accounts" ? "Accounts sheet" : "Leads sheet";
  const Icon = kind === "accounts" ? Building2 : Users;

  async function take(file: File | undefined) {
    if (!file) return;
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) { onError("Upload a .csv or .xlsx file."); return; }
    setBusy(true);
    try {
      const { headers, rows } = await parseFile(file);
      if (rows.length === 0 || headers.length === 0) { onError(`${file.name} has no rows. Check the first sheet has a header row.`); return; }
      if (rows.length > MAX_ROWS[kind]) { onError(`${file.name} has ${rows.length.toLocaleString()} rows. Upload up to ${MAX_ROWS[kind].toLocaleString()} at a time.`); return; }
      const mapping = autoMap(allFieldsFor(kind), headers);
      onChange({ fileName: file.name, headers, rows, mapping, active: defaultActive(kind, mapping), custom: [] });
    } catch {
      onError(`Couldn't read ${file.name}. Save it as CSV (UTF-8) or Excel and try again.`);
    } finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  }

  if (!value) {
    return (
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void take(e.dataTransfer.files[0]); }}
        className={cx("rounded-2xl border-2 border-dashed p-6 text-center transition-colors", drag ? "border-[#C94C1E] bg-[#FFFAF7]" : "border-slate-300 bg-white")}>
        <span className="mx-auto w-12 h-12 rounded-xl bg-slate-50 text-slate-600 grid place-items-center"><Icon size={22} /></span>
        <p className="mt-3 text-[15px] font-bold text-slate-900">{title}</p>
        <p className="mt-1 text-[13px] text-slate-500">{kind === "accounts" ? "Companies with at least a website domain. Any other columns help." : "People with a name or email and their company."}</p>
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
        <button type="button" disabled={busy} onClick={() => ref.current?.click()}
          className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}{busy ? "Reading…" : "Choose file or drop it here"}
        </button>
        <p className="mt-2 text-[11.5px] text-slate-400">CSV or Excel · up to {MAX_ROWS[kind].toLocaleString()} rows · optional</p>
      </div>
    );
  }

  const cov = coverage(kind, value);
  const active = value.active || defaultActive(kind, value.mapping);
  const removable = (k: string) => !LOCKED[kind].includes(k);
  const hidden = allFieldsFor(kind, value).filter((f) => !active.includes(f.key) && !f.profile);
  const setActive = (next: string[]) => onChange({ ...value, active: next });
  const addCustom = (label: string) => {
    const key = customKey(label);
    if (key === "x_" || active.includes(key)) return;
    const custom = (value.custom || []).some((c) => c.key === key) ? value.custom || [] : [...(value.custom || []), { key, label }];
    onChange({ ...value, custom, active: [...active, key] });
  };
  const problems = uploadProblems(kind, value);
  const mapped = cov.filter((c) => c.column).length;
  const toFill = cov.filter((c) => c.enrichable && c.pct < 100);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 px-5 py-4 border-b border-slate-100">
        <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center shrink-0"><FileSpreadsheet size={19} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-slate-900">{title}: <span className="font-semibold text-slate-600">{value.fileName}</span></p>
          <p className="text-[12.5px] text-slate-500">{value.rows.length.toLocaleString()} rows · {value.headers.length} columns found · {mapped} of {fields.length} fields matched</p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"><Trash2 size={14} />Remove</button>
      </header>
      {problems.length > 0 && (
        <div className="px-5 py-3 bg-rose-50/70 border-b border-rose-100 space-y-1">
          {problems.map((p) => <p key={p} className="text-[13px] text-rose-700 flex items-center gap-2"><CircleAlert size={14} />{p}</p>)}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead><tr className="bg-slate-50/80 text-left text-[12.5px] font-semibold text-slate-500">
            <th className="px-4 py-2.5 w-[210px]">Harvin field</th><th className="px-4 py-2.5">Your column</th><th className="px-4 py-2.5">Sample</th><th className="px-4 py-2.5 w-[240px]">Status</th><th className="w-10" />
          </tr></thead>
          <tbody>
            {fields.map((f, i) => (
              <FieldRow key={f.key} f={f} u={value} cov={cov[i]} onPick={(v) => onChange({ ...value, mapping: { ...value.mapping, [f.key]: v } })}
                onRemove={removable(f.key) ? () => setActive(active.filter((k) => k !== f.key)) : undefined}
                note={kind === "leads" && f.key === "email" && cov[i].pct < 100 ? `${CREDIT_RATES.verifiedEmail} credits per email found. Remove to reveal emails later instead.` : undefined} />
            ))}
          </tbody>
        </table>
      </div>
      <AddColumn kind={kind} hidden={hidden} onAdd={(k) => setActive([...active, k])} onCustom={addCustom} />
      {toFill.length > 0 && (
        <p className="px-5 py-3 border-t border-slate-100 text-[12.5px] text-indigo-700 bg-indigo-50/40 flex items-center gap-2">
          <Sparkles size={14} />Missing fields Harvin will try to fill: {toFill.map((c) => c.label).join(", ")}. Values that can&apos;t be verified stay empty.
        </p>
      )}
    </section>
  );
}

function AddColumn({ kind, hidden, onAdd, onCustom }: { kind: "accounts" | "leads"; hidden: BuildField[]; onAdd: (k: string) => void; onCustom: (label: string) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div ref={ref} className="relative px-5 py-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-700 hover:bg-slate-50">
        <Plus size={15} />Add Column to Enrich
      </button>
      <span className="text-[12.5px] text-slate-500">{kind === "accounts" ? "Add any column you want filled, like MAU or Funding Stage. Harvin researches it for every account." : "Add any column you want filled, like Seniority or Department. Harvin researches it for every lead."}</span>
      {open && (
        <div className="absolute left-5 bottom-full mb-1.5 z-30 w-80 bg-white border border-slate-200 rounded-lg shadow-lg py-1">
          {hidden.length === 0 && <p className="px-3.5 py-2 text-[12.5px] text-slate-500">Name the column you want Harvin to fill.</p>}
          {hidden.map((f) => (
            <button key={f.key} type="button" onClick={() => { onAdd(f.key); setOpen(false); }} className="w-full flex items-center justify-between gap-2 text-left px-3.5 py-2 text-[13.5px] text-slate-800 hover:bg-slate-50">{f.label}{f.premium && <span className="text-[11px] font-semibold text-amber-700">Premium · 1 credit/account</span>}</button>
          ))}
          {(
            <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(""); setOpen(false); } }} className="flex gap-2 px-3 py-2 border-t border-slate-100 mt-1">
              <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={kind === "accounts" ? "Custom column, e.g. App downloads" : "Custom column, e.g. Department"} maxLength={60}
                className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 text-[13px] focus:outline-none focus:border-slate-900" />
              <button type="submit" className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold">Add</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
