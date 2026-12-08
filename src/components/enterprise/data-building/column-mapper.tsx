"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleAlert, FileSpreadsheet, Loader2, Plus, RefreshCw, Sparkles, Trash2, Users, Building2, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { ACCOUNT_FIELDS, LEAD_FIELDS, autoMap, normDomain, resolveColumn, type BuildField, type Mapping } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";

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
    if (!has("domain")) out.push("Map the domain column. Harvin uses it to identify each company.");
    else {
      const col = resolveColumn(u.headers, u.mapping.domain);
      const valid = u.rows.filter((r) => normDomain(String(r[col] ?? ""))).length;
      if (valid === 0) out.push("No rows contain a valid domain, such as acme.com.");
    }
  } else {
    if (!has("full_name") && !has("first_name") && !has("email")) out.push("Map a name or email column so Harvin can identify each lead.");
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

type Tone = "done" | "part" | "harvin" | "later";
const TONE: Record<Tone, { pill: string; bar: string; edge: string }> = {
  done: { pill: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-500", edge: "bg-emerald-500" },
  part: { pill: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-500", edge: "bg-amber-500" },
  harvin: { pill: "bg-[#8B2E3A]/10 text-[#8B2E3A] border-[#8B2E3A]/25", bar: "bg-[#8B2E3A]", edge: "bg-[#8B2E3A]" },
  later: { pill: "bg-slate-50 text-slate-600 border-slate-200", bar: "bg-slate-400", edge: "bg-slate-300" },
};

function toneOf(f: BuildField, cov: Coverage): Tone {
  if (!cov.column) return f.key === "phone" ? "later" : "harvin";
  return cov.pct === 100 ? "done" : "part";
}

const samplesOf = (u: SheetUpload, col: string, n = 3) => {
  if (!col) return [] as string[];
  const out: string[] = [];
  for (const r of u.rows) { const v = String(r[col] ?? "").trim(); if (v && !out.includes(v)) out.push(v); if (out.length >= n) break; }
  return out;
};

function FieldRow({ f, u, onPick, cov, onRemove, note }: { f: BuildField; u: SheetUpload; onPick: (v: { column: string; manual?: boolean } | undefined) => void; cov: Coverage; onRemove?: () => void; note?: string }) {
  const pick = u.mapping[f.key];
  const added = !!f.optional || f.key.startsWith("x_");
  const sel = pick?.column && u.headers.includes(pick.column) ? pick.column : NONE;
  const phone = f.key === "phone";
  const tone = toneOf(f, cov);
  const t = TONE[tone];
  const text = tone === "later" ? "Reveal later" : tone === "harvin" ? (added ? "Harvin researches this" : "Harvin fills this") : tone === "done" ? "Already existed" : phone ? `${cov.pct}% filled` : `${cov.pct}% filled · Harvin fills the rest`;
  const Icon = tone === "done" ? CheckCircle2 : Sparkles;
  const samples = samplesOf(u, cov.column);
  return (
    <div className="group relative grid grid-cols-[minmax(240px,1.25fr)_28px_minmax(170px,0.9fr)_minmax(210px,0.95fr)_32px] items-center gap-x-3 px-4 py-3 border-t border-slate-100 hover:bg-slate-50/60">
      <span className={cx("absolute left-0 top-2 bottom-2 w-[3px] rounded-r", t.edge)} />
      <div className="min-w-0">
        <Dropdown variant="compact" accent value={sel} ariaLabel={`Column for ${f.label}`} menuWidth={300}
          onChange={(v) => onPick(v === NONE ? undefined : { column: v })}
          className={cx("w-full !h-9", !cov.column && "!border-dashed text-slate-500")}
          prefix={<FileSpreadsheet size={14} className={cx("mr-2 shrink-0", cov.column ? "text-emerald-600" : "text-slate-400")} />}
          options={[{ value: NONE, label: "Enrich with Harvin", hint: "No column. Harvin fills it", group: "Harvin" }, ...u.headers.map((h) => {
            const ex = samplesOf(u, h, 1)[0] || "";
            return { value: h, label: h, hint: ex ? `e.g. ${ex.length > 40 ? `${ex.slice(0, 40)}…` : ex}` : "Empty in your file", group: "Columns in your file" };
          })]} />
        <div className="mt-1.5 flex flex-wrap gap-1 min-h-[20px]">
          {samples.length ? samples.map((v) => (
            <span key={v} title={v} className="max-w-[150px] truncate rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[11px] text-slate-500">{v}</span>
          )) : <span className="text-[11px] text-slate-400">{cov.column ? "No values in this column" : "No column picked"}</span>}
        </div>
      </div>
      <span className="grid place-items-center self-start mt-2 h-6 w-6 rounded-full border border-slate-200 bg-white text-slate-400"><ArrowRight size={13} /></span>
      <div className="min-w-0 self-start mt-1.5">
        <p className="text-[13.5px] font-medium text-slate-900 truncate">{f.label}</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {f.required && <span className="rounded px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide bg-rose-50 text-rose-600 border border-rose-200">Required</span>}
          {f.premium && <span title="Charged for each account where Harvin finds a value" className="rounded px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200">Premium</span>}
        </div>
      </div>
      <div className="min-w-0 self-start mt-1">
        <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium whitespace-nowrap", t.pill)}><Icon size={13} />{text}</span>
        {cov.column && (
          <div className="mt-2 flex items-center gap-2 max-w-[220px]">
            <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden"><div className={cx("h-full rounded-full", t.bar)} style={{ width: `${cov.pct}%` }} /></div>
            <span className="text-[11px] tabular-nums text-slate-500">{cov.filled.toLocaleString()}/{u.rows.length.toLocaleString()}</span>
          </div>
        )}
        {note && <span className="block text-[11.5px] text-slate-500 mt-1">{note}</span>}
      </div>
      <div className="self-start mt-1.5">
        {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${f.label}`} title="Remove field" className="p-1 rounded text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-slate-100 hover:text-slate-800"><X size={14} /></button>}
      </div>
    </div>
  );
}

export default function SheetCard({ kind, value, onChange, onError }: { kind: "accounts" | "leads"; value: SheetUpload | null; onChange: (u: SheetUpload | null) => void; onError: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [view, setView] = useState<"all" | "file" | "harvin">("all");
  const fields = fieldsFor(kind, value);
  const Icon = kind === "accounts" ? Building2 : Users;

  async function take(file: File | undefined) {
    if (!file) return;
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) { onError("Upload a .csv or .xlsx file."); return; }
    setBusy(true);
    try {
      const { headers, rows } = await parseFile(file);
      if (rows.length === 0 || headers.length === 0) { onError(`${file.name} has no rows. Check that the first sheet has a header row.`); return; }
      if (rows.length > MAX_ROWS[kind]) { onError(`${file.name} has ${rows.length.toLocaleString()} rows. Upload up to ${MAX_ROWS[kind].toLocaleString()} at a time.`); return; }
      const mapping = autoMap(allFieldsFor(kind), headers);
      onChange({ fileName: file.name, headers, rows, mapping, active: defaultActive(kind, mapping), custom: [] });
      setView("all");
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
          {busy ? <span className="inline-flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Reading your file…</span> : <>Drop your {kind === "accounts" ? "companies" : "people"} file here, or <button type="button" onClick={() => ref.current?.click()} className="font-medium text-[#8B2E3A] hover:underline">browse</button></>}
        </p>
        <p className="mt-1 text-[12px] text-slate-500">{kind === "accounts" ? "Requires a website domain column." : "Requires a name or email, plus the company."} CSV or Excel, up to {MAX_ROWS[kind].toLocaleString()} rows.</p>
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
  const tones = fields.map((f, i) => toneOf(f, cov[i]));
  const nDone = tones.filter((x) => x === "done").length, nPart = tones.filter((x) => x === "part").length, nHarvin = tones.length - nDone - nPart;
  const shown = fields.map((f, i) => ({ f, i })).filter(({ i }) => view === "all" || (view === "file" ? cov[i].column : !cov[i].column));
  const total = Math.max(1, fields.length);
  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3.5 border-b border-slate-200">
        <span className="grid place-items-center h-10 w-10 rounded-lg bg-emerald-50 border border-emerald-200 shrink-0"><FileSpreadsheet size={19} className="text-emerald-600" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-slate-900 truncate">{value.fileName}</p>
          <p className="text-[12px] text-slate-500">{value.rows.length.toLocaleString()} rows · {value.headers.length} columns in your file</p>
        </div>
        <button type="button" onClick={() => ref.current?.click()} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-600 hover:bg-slate-50"><RefreshCw size={13} />Replace file</button>
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
        <button type="button" onClick={() => onChange(null)} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-600 hover:bg-slate-50"><Trash2 size={13} />Remove</button>
      </header>
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <p className="text-[13px] font-medium text-slate-800">Map your columns <span className="font-normal text-slate-500">· {nDone + nPart} of {fields.length} fields come from your file</span></p>
          <div className="ml-auto inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {([["all", "All fields", fields.length], ["file", "From your file", nDone + nPart], ["harvin", "Harvin fills", nHarvin]] as const).map(([k, l, n]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={cx("h-7 px-2.5 rounded-md text-[12px] font-medium transition-colors", view === k ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}>{l} <span className="opacity-70 tabular-nums">{n}</span></button>
            ))}
          </div>
        </div>
        <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="bg-emerald-500" style={{ width: `${(nDone / total) * 100}%` }} />
          <div className="bg-amber-500" style={{ width: `${(nPart / total) * 100}%` }} />
          <div className="bg-[#8B2E3A]" style={{ width: `${(nHarvin / total) * 100}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />{nDone} already existed</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" />{nPart} partly filled</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#8B2E3A]" />{nHarvin} Harvin fills</span>
        </div>
      </div>
      {problems.length > 0 && (
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-100 space-y-1">
          {problems.map((p) => <p key={p} className="text-[13px] text-rose-700 flex items-center gap-2"><CircleAlert size={14} />{p}</p>)}
        </div>
      )}
      <div className="overflow-x-auto">
        <div className="min-w-[820px]">
          <div className="grid grid-cols-[minmax(240px,1.25fr)_28px_minmax(170px,0.9fr)_minmax(210px,0.95fr)_32px] gap-x-3 px-4 h-9 items-center text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">
            <span>Column in your file</span><span /><span>Harvin field</span><span>Status</span><span />
          </div>
          {shown.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-slate-500 border-t border-slate-100">{view === "file" ? "None of these fields come from your file yet." : "Every field comes from your file."}</p>}
          {shown.map(({ f, i }) => (
            <FieldRow key={f.key} f={f} u={value} cov={cov[i]} onPick={(v) => onChange({ ...value, mapping: { ...value.mapping, [f.key]: v } })}
              onRemove={removable(f.key) ? () => setActive(active.filter((k) => k !== f.key)) : undefined}
              note={kind === "leads" && f.key === "email" && cov[i].pct < 100 ? `${creditsLabel(CREDIT_RATES.verifiedEmail)} per email found. Remove to reveal emails later instead.` : undefined} />
          ))}
        </div>
      </div>
      <AddColumn kind={kind} hidden={hidden} onAdd={(k) => setActive([...active, k])} onCustom={addCustom} />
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
      <span className="text-[12px] text-slate-500">{kind === "accounts" ? "For example, MAU or funding stage. Harvin researches it for every account." : "For example, seniority or department. Harvin researches it for every lead."}</span>
      {open && (
        <div className="absolute left-4 bottom-full mb-1 z-30 w-80 bg-white border border-slate-200 rounded-md shadow-[0_8px_24px_rgba(15,23,42,0.12)] py-1">
          {hidden.length === 0 && <p className="px-3.5 py-2 text-[12.5px] text-slate-500">Name the column you want Harvin to fill.</p>}
          {hidden.map((f) => (
            <button key={f.key} type="button" onClick={() => { onAdd(f.key); setOpen(false); }} className="w-full flex items-center justify-between gap-2 text-left px-3.5 py-2 text-[13.5px] text-slate-800 hover:bg-slate-50">{f.label}{f.premium && <span className="text-[11px] font-semibold text-amber-700">Premium · 1 credit per account</span>}</button>
          ))}
          {(
            <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { onCustom(custom.trim()); setCustom(""); setOpen(false); } }} className="flex gap-2 px-3 py-2 border-t border-slate-100 mt-1">
              <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={kind === "accounts" ? "Custom column, e.g. App downloads" : "Custom column, e.g. Department"} maxLength={60}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-slate-200 text-[13px] focus:outline-none focus:border-slate-400" />
              <button type="submit" className="h-8 px-3 rounded-md bg-[#8B2E3A] text-white text-[12.5px] font-medium hover:bg-[#70232E]">Add</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
