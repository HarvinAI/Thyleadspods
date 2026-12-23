"use client";

import SelectBox from "@/components/enterprise/select-box";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, Loader2, Plus, RotateCcw, Search, Trash2, UploadCloud, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, Modal, Pager, PrimaryBtn, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, ScorePill, dbPost, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { changeState } from "@/components/enterprise/data-building/candidates";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { TableLoading } from "@/components/enterprise/table-loading";

type Item = { id: string; domain: string; name: string; source: string; note: string; at: string | null; removable: boolean; restorable?: boolean; projectId?: string; score?: number | null; logoDomain?: string; profile?: string };
type Rule = { id: string; field: string; op: string; value: string; active: boolean; label: string; by: string; at: string | null };
type Resp = Base & { counts: Record<string, number>; total?: number; page?: number; pages?: number; per?: number; items?: Item[]; rules?: Rule[]; fields?: string[]; ops?: string[]; lists?: Record<string, Item[]>; truncated?: Record<string, boolean>; shared?: Record<string, number>; byProfile?: Record<string, Record<string, number>> };

const TABS = [
  { key: "customers", label: "Active customers", kind: "customer", empty: "Active customers are never recommended. Add them here or list them in your Company Profile." },
  { key: "existing", label: "Existing domains", kind: "existing", empty: "Upload domains you already work with, from your CRM, client lists or past campaigns. Harvin skips them when finding new accounts." },
  { key: "opportunities", label: "Active opportunities", kind: "opportunity", empty: "Companies with an open opportunity are kept out of new lists and appear here automatically." },
  { key: "dnc", label: "DNC", kind: "dnc", empty: "Do Not Contact companies are never recommended or emailed." },
  { key: "competitors", label: "Competitors", kind: "competitor", empty: "Competitors are kept out of every list Harvin builds." },
  { key: "rejected", label: "Rejected companies", kind: "rejected", empty: "Companies you reject, archive or replace appear here, so you can see why a company isn't in your Target List." },
  { key: "rules", label: "Custom rules", kind: "", empty: "Rules exclude entire groups, such as companies with fewer than 10 employees or any .gov domain." },
] as const;

const FIELD_LABEL: Record<string, string> = { industry: "Industry", country: "Country", employees: "Employees", revenue: "Annual revenue", domain: "Domain", name: "Company name" };
const OP_LABEL: Record<string, string> = { contains: "contains", equals: "is", not_contains: "does not contain", ends_with: "ends with", lt: "is less than", gt: "is more than" };

async function readEntries(file: File): Promise<string[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  const headers = Object.keys(rows[0] || {});
  const pick = (rx: RegExp) => headers.find((h) => rx.test(h));
  const dom = pick(/domain|website|url|site/i), name = pick(/company|account|name|organi[sz]ation/i);
  if (!dom && !name) return XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 }).map((r) => String(r?.[0] ?? "")).filter(Boolean);
  return rows.map((r) => [String(r[dom || ""] ?? "").trim(), String(r[name || ""] ?? "").trim()].filter(Boolean).join(", ")).filter(Boolean);
}

const DOMAIN_RX = /(^|[\s,;@/])(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?=$|[\s,;/:?#])/i;

function AddModal({ ctx, kind, label, onClose, onDone }: { ctx: Ctx; kind: string; label: string; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const all = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const lines = all.filter((x) => DOMAIN_RX.test(x));
  const bad = all.length - lines.length;
  async function take(f: File | undefined) {
    if (!f) return;
    try { const list = await readEntries(f); setText((t) => [t.trim(), ...list].filter(Boolean).join("\n")); setFile(f.name); }
    catch { ctx.say(false, `Couldn't read ${f.name}. Save it as CSV or Excel and try again.`); }
    if (ref.current) ref.current.value = "";
  }
  async function save() {
    if (lines.length === 0) { ctx.say(false, "Enter company domains, such as acme.com. Company names aren't accepted."); return; }
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "addExclusions", kind, entries: lines });
    setBusy(false);
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) onDone();
  }
  return (
    <Modal title={`Add to ${label}`} subtitle="Paste one domain per line, such as acme.com, or upload a CSV or Excel file. Company names aren't accepted because many companies share one." onClose={onClose} width={620}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => void save()} disabled={busy || lines.length === 0}>{busy ? "Adding…" : `Add ${lines.length ? lines.length.toLocaleString() : ""} ${lines.length === 1 ? "account" : "accounts"}`}</PrimaryBtn></>}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder={"acme.com\nglobex.com\ninitech.io"}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-[13.5px] font-mono focus:outline-none focus:border-[#8B2E3A]" />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
        <button type="button" onClick={() => ref.current?.click()} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"><FileUp size={15} />Upload a file</button>
        <span className="text-[12.5px] text-slate-500">{file ? `Read ${file}. ` : ""}{lines.length.toLocaleString()} {lines.length === 1 ? "domain" : "domains"}.{bad > 0 && <span className="text-amber-700"> {bad.toLocaleString()} {bad === 1 ? "line has" : "lines have"} no domain and will be skipped.</span>}</span>
      </div>
    </Modal>
  );
}

function DomainDrop({ ctx, compact, onDone }: { ctx: Ctx; compact: boolean; onDone: () => void }) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  async function take(f: File | undefined) {
    if (ref.current) ref.current.value = "";
    if (!f) return;
    let list: string[] = [];
    try { list = await readEntries(f); } catch { ctx.say(false, `Couldn't read ${f.name}. Save it as CSV or Excel and try again.`); return; }
    if (list.length === 0) { ctx.say(false, `No domains found in ${f.name}.`); return; }
    let added = 0;
    for (let i = 0; i < list.length; i += 5000) {
      setBusy(`Adding ${Math.min(i + 5000, list.length).toLocaleString()} of ${list.length.toLocaleString()} from ${f.name}`);
      const r = await dbPost(ctx.actor, { action: "addExclusions", kind: "existing", entries: list.slice(i, i + 5000) });
      if (!r.ok) { setBusy(""); ctx.say(false, String(r.json.error || "Couldn't upload these domains. Try again.")); onDone(); return; }
      added += Number(r.json.added) || 0;
    }
    setBusy("");
    ctx.say(true, `${added.toLocaleString()} new domain${added === 1 ? "" : "s"} added from ${f.name}.${list.length - added > 0 ? ` ${(list.length - added).toLocaleString()} were already on the list.` : ""}`);
    onDone();
  }
  return (
    <div className={cx("p-4", !compact && "pb-2")}>
      <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => void take(e.target.files?.[0])} />
      <button type="button" disabled={!!busy} onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files?.[0]); }}
        className={cx("w-full flex items-center gap-4 rounded-xl border border-dashed text-left transition-colors disabled:cursor-wait",
          compact ? "px-4 py-3" : "flex-col sm:flex-row px-6 py-7",
          over ? "border-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50")}>
        <span className={cx("grid place-items-center shrink-0 rounded-xl bg-white border border-slate-200 text-[#8B2E3A]", compact ? "w-10 h-10" : "w-14 h-14")}>
          {busy ? <Loader2 size={compact ? 18 : 24} className="animate-spin" /> : <UploadCloud size={compact ? 18 : 24} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("block font-semibold text-slate-900", compact ? "text-[13.5px]" : "text-[15px]")}>{busy || (compact ? "Upload more domains" : "Upload the domains you already have")}</span>
          <span className="block text-[12.5px] text-slate-500 mt-0.5">{busy ? "Keep this page open until the upload finishes." : "Drop a CSV or Excel file here, or click to browse. Harvin reads the domain or website column and excludes these companies from every new list."}</span>
        </span>
        {!busy && <span className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[13px] font-semibold text-slate-700"><FileUp size={15} />Choose file</span>}
      </button>
    </div>
  );
}

function Rules({ ctx, data, onChange }: { ctx: Ctx; data: Resp | null; onChange: () => void }) {
  const [field, setField] = useState("employees");
  const [op, setOp] = useState("lt");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const rules = data?.rules || [];
  async function add() {
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "saveRule", field, op, value });
    setBusy(false);
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) { setValue(""); onChange(); }
  }
  async function call(body: Record<string, unknown>) { const r = await dbPost(ctx.actor, body); if (!r.ok) ctx.say(false, String(r.json.error || "")); onChange(); }
  const sel = "h-10 min-w-[150px] pl-3 rounded-lg text-[13.5px]";
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
        <span className="text-[13px] font-semibold text-slate-700 mr-1">Exclude companies where</span>
        <Dropdown variant="custom" value={field} onChange={setField} ariaLabel="Field" className={sel} searchable={false} options={(data?.fields || Object.keys(FIELD_LABEL)).map((f) => ({ value: f, label: FIELD_LABEL[f] || f }))} />
        <Dropdown variant="custom" value={op} onChange={setOp} ariaLabel="Condition" className={sel} searchable={false} options={(data?.ops || Object.keys(OP_LABEL)).filter((o) => (field === "employees" || field === "revenue") ? ["lt", "gt", "equals"].includes(o) : !["lt", "gt"].includes(o)).map((o) => ({ value: o, label: OP_LABEL[o] || o }))} />
        <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} placeholder={field === "employees" ? "10" : field === "domain" ? ".gov" : "Government"} className={cx(sel, "w-48")} />
        <Btn variant="primary" onClick={() => void add()} busy={busy} disabled={!value.trim()} icon={<Plus size={15} />} className="h-10">Add rule</Btn>
      </div>
      {rules.length === 0 ? <p className="px-1 py-10 text-center text-[13.5px] text-slate-500">{TABS.find((t) => t.key === "rules")!.empty}</p> : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={r.active} onChange={() => void call({ action: "saveRule", id: r.id, field: r.field, op: r.op, value: r.value, active: !r.active })} className="w-4 h-4 accent-[var(--select)]" />
                <span className={cx("text-[13.5px] font-semibold", r.active ? "text-slate-900" : "text-slate-400 line-through")}>{r.label}</span>
              </label>
              <span className="text-[12px] text-slate-400">{r.by}{r.at ? ` · ${fmtAgo(r.at)}` : ""}</span>
              <button type="button" onClick={() => void call({ action: "deleteRule", id: r.id })} className="ml-auto p-2 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete rule ${r.label}`}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Exclusions({ ctx }: { ctx: Ctx }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("customers");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [checked, setChecked] = useState<Map<string, Item>>(new Map());
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState(0);
  const [cprofile, setCprofile] = useState("own");
  const companyProfiles = useCompanyContext(ctx.actor);
  const whole = useDb<Resp>(ctx.actor, { view: "exclusions", all: 1 }, ctx.version + v);
  const scoped = useMemo(() => {
    if (!whole.data?.lists) return null;
    const keep = (i: Item) => !i.profile || cprofile === "all" || i.profile === cprofile;
    const lists = Object.fromEntries(Object.entries(whole.data.lists).map(([k, l]) => [k, l.filter(keep)]));
    const counts = { ...whole.data.counts };
    for (const [k, l] of Object.entries(lists)) {
      if (cprofile === "all") continue;
      const shared = whole.data.shared?.[k];
      if (shared != null) counts[k] = shared + (whole.data.byProfile?.[k]?.[cprofile] || 0);
      else if (!whole.data.truncated?.[k]) counts[k] = l.length;
    }
    return { ...whole.data, lists, counts };
  }, [whole.data, cprofile]);
  const big = !!whole.data?.truncated?.[tab];
  useEffect(() => { if (!big) return; const t = window.setTimeout(() => setDebQ(q), 250); return () => window.clearTimeout(t); }, [q, big]);
  const paged = useDb<Resp>(big ? ctx.actor : "", { view: "exclusions", tab, q: debQ, page, per, cprofile }, ctx.version + v);
  const local = useMemo(() => {
    if (!scoped || big) return null;
    const ql = q.trim().toLowerCase();
    const list = (scoped.lists[tab] || []).filter((i) => !ql || i.name.toLowerCase().includes(ql) || i.domain.includes(ql));
    const pages = Math.max(1, Math.ceil(list.length / per));
    const p = Math.min(Math.max(1, page), pages);
    return { ...scoped, total: list.length, page: p, pages, per, items: list.slice((p - 1) * per, p * per) };
  }, [scoped, big, q, tab, page, per]);
  const data: Resp | null = big ? (paged.data ? { ...paged.data, counts: scoped?.counts || paged.data.counts } : null) : local;
  const loading = big ? paged.loading : whole.loading;
  const error = whole.error || (big ? paged.error : "");
  const meta = TABS.find((t) => t.key === tab)!;
  const rows = data?.items || [];
  const restorable = rows.filter((r) => r.restorable);
  const allRestorable = big ? restorable : (scoped?.lists[tab] || []).filter((r) => r.restorable && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()) || r.domain.includes(q.trim().toLowerCase())));
  const selected = Array.from(checked.values());

  async function restore(list: Item[]) {
    setBusy(true);
    if (await changeState(ctx, list.map((r) => ({ projectId: r.projectId || "", domain: r.domain })), "candidate")) { setChecked(new Map()); setV((x) => x + 1); }
    setBusy(false);
  }
  async function remove(r: Item) {
    const res = await dbPost(ctx.actor, { action: "removeExclusion", id: r.id });
    ctx.say(res.ok, String(res.json.message || res.json.error || ""));
    setV((x) => x + 1);
  }

  const th = "h-10 px-4 text-left text-[11.5px] font-medium uppercase tracking-wide text-slate-500 border-b border-slate-200 whitespace-nowrap";
  const td = "px-4 py-2.5 border-b border-slate-100 text-[13.5px]";
  const showSearch = !(tab === "existing" && data && !(data.counts.existing || 0));

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div role="tablist" className="flex flex-wrap items-end gap-x-6 gap-y-1 border-b border-slate-200 mb-5">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setPage(1); setChecked(new Map()); }}
            className={cx("relative pb-2.5 text-[14px] font-medium whitespace-nowrap transition-colors", tab === t.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {t.label}<span className="ml-1.5 text-slate-400 tabular-nums">{(data?.counts[t.key] || 0).toLocaleString()}</span>
            {tab === t.key && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full bg-[var(--select)]" />}
          </button>
        ))}
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2.5 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] text-slate-900">{meta.label}</h2>
            <p className="mt-0.5 text-[13px] text-slate-500 max-w-[720px]">{meta.empty}</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            {companyProfiles.profiles.length > 1 && tab !== "rules" && (
              <Dropdown value={cprofile} onChange={(val) => { setCprofile(val); setPage(1); setChecked(new Map()); }} ariaLabel="Company profile" menuWidth={240} variant="field"
                className="!w-auto min-w-[220px]" prefix={<span className="text-slate-500 mr-1.5 shrink-0">Profile</span>}
                options={[{ value: "all", label: "All profiles" }, ...companyProfiles.profiles.map((p) => ({ value: p.id, label: p.own ? `${p.name} (you)` : p.name }))]} />
            )}
            {meta.kind && <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-[#8B2E3A] text-[13.5px] font-medium text-white hover:bg-[#7A2833]"><Plus size={15} />{tab === "existing" ? "Paste domains" : "Add companies"}</button>}
          </div>
        </div>
        {tab === "rules" ? <div className="border-t border-slate-200"><Rules ctx={ctx} data={data} onChange={() => setV((x) => x + 1)} /></div> : (
          <>
            {tab === "existing" && data && <div className="border-t border-slate-200"><DomainDrop ctx={ctx} compact={(data.counts.existing || 0) > 0} onDone={() => setV((x) => x + 1)} /></div>}
            {showSearch && (
              <div className="flex flex-wrap items-center gap-2.5 px-5 py-3 border-t border-slate-200">
                <label className="flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[360px] focus-within:border-[var(--focus)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]">
                  <Search size={15} className="text-slate-400 shrink-0" />
                  <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search by name or domain" aria-label={`Search ${meta.label.toLowerCase()}`} className="flex-1 min-w-0 text-[13.5px] bg-transparent focus:outline-none" />
                  {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(""); setPage(1); }} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
                </label>
                {data && <span className="text-[12.5px] text-slate-500 tabular-nums">{(data.total || 0).toLocaleString()} {(data.total || 0) === 1 ? "company" : "companies"}</span>}
                {selected.length > 0 && <Btn variant="primary" busy={busy} onClick={() => restore(selected)} icon={<RotateCcw size={15} />} className="ml-auto h-9">Restore {selected.length}</Btn>}
              </div>
            )}
            {data && (data.counts[tab] || 0) === 0 && tab === "existing" ? null : data && (data.counts[tab] || 0) === 0 ? (
              <div className="border-t border-slate-200 px-6 py-14 text-center">
                <p className="text-[14px] text-slate-800">No {meta.label.toLowerCase()} yet</p>
                {meta.kind && <button type="button" onClick={() => setAdding(true)} className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50"><Plus size={14} />Add companies</button>}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px]">
                  <thead><tr className="border-t border-slate-200">
                    {tab === "rejected" && <th className={cx(th, "w-12")}><SelectBox noun="companies" rows={restorable} total={allRestorable.length} all={allRestorable} isPicked={(r) => checked.has(r.id)} count={checked.size}
                    onPick={(list, replace) => setChecked((m) => { const n = new Map(replace ? [] : m); for (const r of list) n.set(r.id, r); return n; })} onClear={() => setChecked(new Map())} /></th>}
                    <th className={cx(th, "pl-5")}>Company</th><th className={th}>Source</th>{tab === "rejected" && <th className={th}>Fit score</th>}<th className={th}>Added</th><th className={cx(th, "pr-5 text-right")}><span className="sr-only">Action</span></th>
                  </tr></thead>
                  <tbody>
                    {loading && !data && <tr><td colSpan={6} className="p-0"><TableLoading rows={7} label="Loading excluded companies" /></td></tr>}
                    {data && rows.length === 0 && <tr><td colSpan={6} className="px-5 py-12 text-center text-[13.5px] text-slate-500">No companies match your search.</td></tr>}
                    {rows.map((r) => {
                      const on = checked.has(r.id);
                      return (
                        <tr key={r.id} className="group hover:bg-slate-50">
                          {tab === "rejected" && <td className={td}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(r.id); else n.set(r.id, r); return n; })} /></td>}
                          <td className={cx(td, "pl-5")}><span className="flex items-center gap-3 min-w-0"><Logo domain={r.domain || r.logoDomain || ""} name={r.name} size={26} rounded="rounded-md" /><span className="min-w-0"><span className="block text-slate-900 truncate max-w-[300px]">{r.name}</span>{r.domain && r.domain !== r.name && <span className="block text-[12px] text-slate-500">{r.domain}</span>}</span></span></td>
                          <td className={cx(td, "text-slate-700")}><span className="block">{r.source}</span>{r.note && <span className="block text-[12px] text-slate-500">{r.note}</span>}</td>
                          {tab === "rejected" && <td className={td}>{r.score == null ? <span className="text-[12px] text-slate-400">Not scored</span> : <ScorePill n={r.score} />}</td>}
                          <td className={cx(td, "text-slate-500 whitespace-nowrap")}>{r.at ? fmtAgo(r.at) : "—"}</td>
                          <td className={cx(td, "pr-5 text-right")}>
                            {r.restorable ? <button type="button" disabled={busy} onClick={() => restore([r])} className="h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">Restore</button>
                              : r.removable ? <button type="button" onClick={() => void remove(r)} className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 opacity-70 group-hover:opacity-100 focus-visible:opacity-100">Remove</button>
                                : <span className="text-[12px] text-slate-400">Managed elsewhere</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {data && (data.total || 0) > 0 && <Pager page={data.page || 1} pages={data.pages || 1} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`${(data.total || 0).toLocaleString()} ${meta.label.toLowerCase()}`} />}
          </>
        )}
      </section>
      {adding && meta.kind && <AddModal ctx={ctx} kind={meta.kind} label={meta.label} onClose={() => setAdding(false)} onDone={() => { setAdding(false); setV((x) => x + 1); }} />}
    </div>
  );
}
