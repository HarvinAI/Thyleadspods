"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, CircleAlert, FileSpreadsheet, Loader2, Plus, Sparkles, Trash2, Users, Building2, X } from "lucide-react";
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
    ? phone ? { text: "Reveal later from the people list", cls: "text-slate-500", icon: Sparkles } : { text: added ? "Harvin researches this" : "Harvin fills this", cls: "text-slate-600", icon: Sparkles }
    : cov.pct === 100 ? { text: "Complete", cls: "text-emerald-600", icon: CheckCircle2 }
      : { text: phone ? `${cov.pct}% filled` : `${cov.pct}% filled, Harvin fills the rest`, cls: "text-slate-600", icon: Sparkles };
  const Icon = status.icon;
  return (
    <tr className="group border-t border-slate-100">
      <td className="px-4 py-2 align-middle">
        <span className="text-[13px] font-medium text-slate-800">{f.label}</span>
        {(f.required || f.premium) && (
          <span className="block text-[11.5px] text-slate-500" title={f.premium ? "Charged for each account where Harvin finds a value" : undefined}>
            {[f.required ? "Required" : "", f.premium ? "Premium" : ""].filter(Boolean).join(" · ")}
          </span>
        )}
      </td>
      <td className="px-4 py-2 align-middle">
        <div className="flex flex-col gap-1.5 min-w-[200px]">
          <span className="relative">
            <select value={sel} aria-label={`Column for ${f.label}`}
              onChange={(e) => { const v = e.target.value; onPick(v === NONE ? undefined : { column: v }); }}
              className={cx("appearance-none w-full h-8 pl-2.5 pr-8 rounded-md border bg-white text-[13px] focus:outline-none focus:border-slate-400", cov.column ? "border-slate-200 text-slate-800" : "border-dashed border-slate-300 text-slate-500")}>
              <option value={NONE}>Enrich with Harvin</option>
              {u.headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </span>
        </div>
      </td>
      <td className="px-4 py-2 align-middle text-[12.5px] text-slate-500 max-w-[220px] truncate" title={sample}>{sample || <span className="text-slate-300">—</span>}</td>
      <td className="px-4 py-2 align-middle">
        <span className={cx("inline-flex items-center gap-1.5 text-[12.5px] whitespace-nowrap", status.cls)}><Icon size={13} />{status.text}</span>
        {note && <span className="block text-[11.5px] text-slate-500 mt-0.5">{note}</span>}
      </td>
      <td className="pr-3 py-2 align-middle w-10">
        {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${f.label}`} title="Remove this column" className="p-1 rounded text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-slate-100 hover:text-slate-800"><X size={14} /></button>}
      </td>
    </tr>
  );
}

export default function SheetCard({ kind, value, onChange, onError }: { kind: "accounts" | "leads"; value: SheetUpload | null; onChange: (u: SheetUpload | null) => void; onError: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const fields = fieldsFor(kind, value);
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
        className={cx("rounded-lg border border-dashed px-6 py-8 text-center transition-colors", drag ? "border-slate-500 bg-slate-50" : "border-slate-300 bg-white")}>
        <Icon size={20} className="mx-auto text-slate-400" />
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
        <p className="mt-2.5 text-[13.5px] text-slate-700">
          {busy ? <span className="inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Reading your file…</span> : <>Drop your {kind === "accounts" ? "companies" : "people"} file here, or <button type="button" onClick={() => ref.current?.click()} className="font-medium text-[#C94C1E] hover:underline">browse</button></>}
        </p>
        <p className="mt-1 text-[12px] text-slate-500">{kind === "accounts" ? "Needs a website domain column." : "Needs a name or email, and the company."} CSV or Excel, up to {MAX_ROWS[kind].toLocaleString()} rows.</p>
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
    <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-200">
        <FileSpreadsheet size={18} className="text-emerald-600 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-slate-900 truncate">{value.fileName}</p>
          <p className="text-[12px] text-slate-500">{value.rows.length.toLocaleString()} rows, {value.headers.length} columns. {mapped} of {fields.length} fields matched.</p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-600 hover:bg-slate-50"><Trash2 size={13} />Remove file</button>
      </header>
      {problems.length > 0 && (
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-100 space-y-1">
          {problems.map((p) => <p key={p} className="text-[13px] text-rose-700 flex items-center gap-2"><CircleAlert size={14} />{p}</p>)}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead><tr className="text-left text-[12px] font-medium text-slate-500">
            <th className="px-4 h-9 w-[200px] font-medium">Field</th><th className="px-4 h-9 font-medium">Your column</th><th className="px-4 h-9 font-medium">Sample</th><th className="px-4 h-9 w-[230px] font-medium">Status</th><th className="w-10" />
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
        <p className="px-4 py-2.5 border-t border-slate-200 text-[12.5px] text-slate-600">
          Harvin will try to fill: {toFill.map((c) => c.label).join(", ")}. Values it can&apos;t verify stay empty.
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
    <div ref={ref} className="relative px-4 py-2.5 border-t border-slate-200 flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">
        <Plus size={14} />Add a column to fill
      </button>
      <span className="text-[12px] text-slate-500">{kind === "accounts" ? "For example MAU or Funding Stage. Harvin researches it for every account." : "For example Seniority or Department. Harvin researches it for every lead."}</span>
      {open && (
        <div className="absolute left-4 bottom-full mb-1 z-30 w-80 bg-white border border-slate-200 rounded-md shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1">
          {hidden.length === 0 && <p className="px-3.5 py-2 text-[12.5px] text-slate-500">Name the column you want Harvin to fill.</p>}
          {hidden.map((f) => (
            <button key={f.key} type="button" onClick={() => { onAdd(f.key); setOpen(false); }} className="w-full flex items-center justify-between gap-2 text-left px-3.5 py-2 text-[13.5px] text-slate-800 hover:bg-slate-50">{f.label}{f.premium && <span className="text-[11px] font-semibold text-amber-700">Premium · 1 credit/account</span>}</button>
          ))}
          {(
            <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(""); setOpen(false); } }} className="flex gap-2 px-3 py-2 border-t border-slate-100 mt-1">
              <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={kind === "accounts" ? "Custom column, e.g. App downloads" : "Custom column, e.g. Department"} maxLength={60}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-slate-200 text-[13px] focus:outline-none focus:border-slate-400" />
              <button type="submit" className="h-8 px-3 rounded-md bg-[#C94C1E] text-white text-[12.5px] font-medium hover:bg-[#A93D18]">Add</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
