"use client";

import { RevealSignalsCell } from "@/components/enterprise/reveal-signals";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Archive, Ban, ChevronDown, Download, Eye, MoreVertical, Plus, RefreshCw, Search, ShieldBan, Shuffle, Target, X,
} from "lucide-react";
import DbLeads from "@/components/enterprise/data-building/db-leads";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Field, GhostBtn, KebabMenu, Modal, Pager, PrimaryBtn, downloadCsvOrError, inputCls, type Option } from "@/components/enterprise/sdr/accounts/ui";
import {
  Btn, Checkbox, ColResizer, ColumnsMenu, CompanyLinks, PeopleStack, SortLabel, EnrichColumnsButton, EnrichCompanies, EmptyState, stickyTd, stickyTh, useColumnWidths, ScorePill, SelectAllBar, TableShell, dbPost, tdCls, thCls, useDb,
  type AccountRow, type Base, type ProfileOption, type Summary,
} from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { ENRICH_COLUMN_MAX_ACCOUNTS } from "@/lib/enterprise/build-fields";
import { FilterSidebar, FilterToggleButton, OptionRow, chipsFor, countActive, serializeFilters, type AccountFilters, type FacetCounts } from "@/components/enterprise/data-building/filter-sidebar";

type Resp = Base & {
  summary: Summary;
  stats: { total: number; relevant: number; review: number; notRelevant: number; strong?: number; medium?: number; low?: number; rejected: number; archived: number; all: number; netNew: number };
  options: { industries: Option[]; countries: Option[]; missing: Option[]; categories?: Option[]; tech?: Option[]; funding?: Option[]; territories?: Option[]; locations?: Option[]; owners?: Array<{ email: string; name: string }> };
  total: number; page: number; pages: number; per: number; items: Row[]; unscored: number;
  formatColumns?: Array<{ key: string; label: string }>;
  extraColumns?: Array<{ key: string; label: string }>;
  latest?: { id: string; name: string; at: string | null } | null;
  builds?: Array<{ value: string; label: string; count: number }>;
  facets?: FacetCounts;
};

type Metrics = { category?: string; business_type?: string; mau?: string; store_count?: string; funding_stage?: string };
type Row = AccountRow & { people?: Array<{ name: string; photo?: string }>; fields?: Record<string, string>; extra?: Record<string, string>; metrics?: Metrics; linkedin?: string; category?: string; hq?: string };

const BASE_DUPES = new Set(["industry", "employee_count", "annual_revenue", "location", "country", "store_count", "mau", "funding_stage", "business_type", "category"]);

type View = { status: string; industry: string; country: string; missing: string; owner: string; state: string };
const NO_VIEW: View = { status: "", industry: "", country: "", missing: "", owner: "", state: "" };

export const itemOf = (r: { projectId: string; domain: string }) => ({ projectId: r.projectId, domain: r.domain });

const FIT_ALIAS: Record<string, string> = { relevant: "strong", review: "medium", not_relevant: "low", strong: "strong", medium: "medium", low: "low" };

export function MoveModal({ ctx, profiles, rows, onClose, onDone }: { ctx: Ctx; profiles: ProfileOption[]; rows: Array<{ projectId: string; domain: string }>; onClose: () => void; onDone: () => void }) {
  const [id, setId] = useState(profiles[0]?.id || "");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Move to Target Profile" subtitle={`Re-score ${rows.length === 1 ? "this company" : `${rows.length} accounts`} against another profile.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} disabled={!id} onClick={async () => {
        setBusy(true);
        const r = await dbPost(ctx.actor, { action: "moveProfile", profileId: id, items: rows.map(itemOf) });
        setBusy(false);
        ctx.say(r.ok, String(r.json.message || r.json.error || ""));
        if (r.ok) onDone();
      }}>Move & re-score</PrimaryBtn></>}>
      {profiles.length === 0 ? <p className="text-[13.5px] text-slate-500">Create a Target Profile first.</p> : (
        <Field label="Target Profile">
          <select value={id} onChange={(e) => setId(e.target.value)} className={inputCls}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "paused" ? " (paused)" : ""}</option>)}
          </select>
        </Field>
      )}
    </Modal>
  );
}

export async function changeState(ctx: Ctx, rows: Array<{ projectId: string; domain: string }>, state: "active" | "candidate" | "rejected" | "archived", note?: string) {
  const r = await dbPost(ctx.actor, { action: "setState", state, note, items: rows.map(itemOf) });
  ctx.say(r.ok, String(r.json.message || r.json.error || ""));
  if (r.ok) ctx.refresh();
  return r.ok;
}

export async function addDnc(ctx: Ctx, rows: Array<{ projectId: string; domain: string }>) {
  const r = await dbPost(ctx.actor, { action: "dnc", items: rows.map(itemOf) });
  ctx.say(r.ok, String(r.json.message || r.json.error || ""));
  if (r.ok) ctx.refresh(true);
  return r.ok;
}

export function FilterSelect({ label, value, onChange, options, allLabel, width }: { label: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label?: string; count?: number }>; allLabel: string; width?: number }) {
  const on = !!value;
  return (
    <label className={cx("relative inline-flex items-center h-10 rounded-xl border bg-white text-[13px] transition-colors", on ? "border-[#E9B8A3] bg-[#FFFAF7]" : "border-slate-200 hover:border-slate-300")} style={{ width: width || 176 }}>
      <span className="pl-3 pr-1 text-slate-500 whitespace-nowrap">{label}:</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cx("appearance-none bg-transparent pr-8 pl-0.5 h-full min-w-0 w-full flex-1 truncate font-semibold focus:outline-none cursor-pointer", on ? "text-[#C94C1E]" : "text-slate-800")}>
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label || o.value}{o.count != null ? ` (${o.count.toLocaleString()})` : ""}</option>)}
      </select>
      <ChevronDown size={14} className="absolute right-2.5 text-slate-400 pointer-events-none" />
    </label>
  );
}

export function DbStat({ label, value, active, onClick, tone = "text-slate-900" }: { label: string; value: number | undefined; active: boolean; onClick: () => void; tone?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("w-[260px] max-w-full text-left bg-white rounded-2xl border px-5 py-3.5 transition-colors", active ? "border-[#C94C1E] ring-2 ring-[#C94C1E]/10" : "border-slate-200/80 hover:border-slate-300")}>
      <span className="block text-[13px] text-slate-500">{label}</span>
      <span className={cx("block text-[26px] font-bold leading-none mt-1.5 tabular-nums", tone)}>{value == null ? "…" : value.toLocaleString()}</span>
    </button>
  );
}

const dash = <span className="text-[12.5px] text-slate-400">Not available</span>;

export const METRIC_COLS: Array<{ key: string; label: string; field: keyof Metrics; numeric?: boolean }> = [
  { key: "stores", label: "Store count", field: "store_count", numeric: true },
  { key: "mau", label: "MAU", field: "mau", numeric: true },
  { key: "funding", label: "Funding stage", field: "funding_stage" },
  { key: "business_model", label: "Business model", field: "business_type" },
  { key: "category", label: "Category", field: "category" },
];

const OPT_COLS = [
  { key: "industry", label: "Industry" }, { key: "employees", label: "Employees" }, { key: "revenue", label: "Revenue" },
  ...METRIC_COLS.map((c) => ({ key: c.key, label: c.label })),
  { key: "hq", label: "Headquarters" }, { key: "country", label: "Country" }, { key: "leads", label: "People" }, { key: "signals", label: "Signals" }, { key: "owner", label: "SDR" },
];

export function MetricCell({ value, numeric }: { value?: string; numeric?: boolean }) {
  if (!value) return <span className="text-[12.5px] text-slate-400">Not available</span>;
  return <span className={cx("block truncate max-w-[180px]", numeric && "tabular-nums")} title={value}>{value}</span>;
}

export default function Database({ ctx }: { ctx: Ctx; initialProfile?: string }) {
  const params = useSearchParams();
  const [kind, setKind] = useState<"accounts" | "leads">(params.get("kind") === "leads" ? "leads" : "accounts");
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex items-center p-1 rounded-xl border border-slate-200 bg-white" role="tablist" aria-label="Database">
          {(["accounts", "leads"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
              className={cx("h-9 px-5 rounded-lg text-[13.5px] font-semibold capitalize transition-colors", kind === k ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900")}>{k}</button>
          ))}
        </div>
      </div>
      {kind === "accounts" ? <Accounts ctx={ctx} /> : <DbLeads ctx={ctx} />}
    </div>
  );
}

function Accounts({ ctx }: { ctx: Ctx }) {
  const params = useSearchParams();
  const [panel, setPanel] = useState<Record<string, string>>(() => { const out: Record<string, string> = {}; const pr = params.get("profile"); if (pr) out.profile = pr; return out; });
  const [filters, setFilters] = useState<AccountFilters>({});
  const [sideOpen, setSideOpen] = useState(true);
  const profile = panel.profile && !panel.profile.includes("|") ? panel.profile : "";
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [view, setView] = useState<View>({ ...NO_VIEW, status: FIT_ALIAS[params.get("status") || ""] || "" });
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [move, setMove] = useState<AccountRow[] | null>(null);
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [build, setBuild] = useState(params.get("build") || "");
  const [allBusy, setAllBusy] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const colKey = `db.discovery.cols.${ctx.actor}`;
  useEffect(() => {
    const t = window.setTimeout(() => { try { setHidden(JSON.parse(localStorage.getItem(colKey) || "[]")); } catch {} }, 0);
    return () => window.clearTimeout(t);
  }, [colKey]);
  const persistCols = (next: string[]) => { setHidden(next); try { localStorage.setItem(colKey, JSON.stringify(next)); } catch {} };
  const cw = useColumnWidths("discover-companies");
  const show = (k: string) => !hidden.includes(k);
  const [extraOn, setExtraOn] = useState<string[]>([]);
  const extraKey = `db.discovery.extra.${ctx.actor}`;
  useEffect(() => {
    const t = window.setTimeout(() => { try { setExtraOn(JSON.parse(localStorage.getItem(extraKey) || "[]")); } catch {} }, 0);
    return () => window.clearTimeout(t);
  }, [extraKey]);
  const persistExtra = (next: string[]) => { setExtraOn(next); try { localStorage.setItem(extraKey, JSON.stringify(next)); } catch {} };

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => {
    const t = window.setTimeout(() => { if (window.matchMedia("(max-width: 1023px)").matches) setSideOpen(false); }, 0);
    return () => window.clearTimeout(t);
  }, []);
  const fParam = serializeFilters(filters);
  const chips = chipsFor(filters);
  const applyFilters = (next: AccountFilters) => { setFilters(next); setPage(1); };
  const sortBy = (next: string) => { setSort(next); setPage(1); };
  const setPanelKey = (k: string, v: string) => { setPanel((p) => { const n = { ...p }; if (v) n[k] = v; else delete n[k]; return n; }); setPage(1); };

  const query = { view: "candidates", q: debQ, sort, page, per, status: view.status, state: view.state, build, ...panel, f: fParam };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const extraCols = (data?.extraColumns || []).filter((c) => !BASE_DUPES.has(c.key));
  const extraShown = extraCols.filter((c) => extraOn.includes(c.key));
  const rows = data?.items || [];
  const key = (r: AccountRow) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const setV = (k: keyof View, v: string) => { setView((x) => ({ ...x, [k]: v })); setPage(1); };
  const anyFilter = !!(debQ || view.status || build || Object.keys(panel).length || fParam);

  async function selectAll() {
    setAllBusy(true);
    const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Could not select every account."); return; }
    setChecked(new Map(j.items.map((r) => [key(r), r])));
  }

  async function enrichColumns(keys: string[]): Promise<boolean> {
    let list: Row[] = selected;
    if (list.length === 0) {
      const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
      for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
      const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
      if (!j?.items) { ctx.say(false, "Could not load the accounts to enrich."); return false; }
      list = j.items;
    }
    if (list.length === 0) { ctx.say(false, "No accounts to enrich."); return false; }
    const items = list.slice(0, ENRICH_COLUMN_MAX_ACCOUNTS).map((r) => ({ projectId: r.projectId, domain: r.domain, name: r.name, industry: r.industry || "", country: r.country || "" }));
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "enrichAccounts", columns: keys, items }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) as { message?: string; error?: string } : {};
    ctx.say(!!r?.ok, j.message || j.error || "Could not start the enrichment.");
    if (!r?.ok) return false;
    persistExtra(Array.from(new Set([...extraOn, ...keys.filter((k) => !BASE_DUPES.has(k))])));
    if (keys.includes("annual_revenue") && hidden.includes("revenue")) persistCols(hidden.filter((x) => x !== "revenue"));
    ctx.refresh();
    return true;
  }

  async function bulk(state: "active" | "rejected" | "archived", list: AccountRow[]) {
    if (list.length === 0) { ctx.say(false, "Select accounts first."); return; }
    setBusy(state);
    const ok = await changeState(ctx, list, state);
    setBusy("");
    if (ok) setChecked(new Map());
  }

  async function exportCsv(onlySelected: boolean) {
    setExportOpen(false);
    if (onlySelected && selected.length === 0) { ctx.say(false, "Select accounts to export."); return; }
    setBusy("export");
    if (onlySelected) {
      const r = await fetch("/api/data-building", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: ctx.actor, action: "exportAccounts", items: selected.map(itemOf) }),
      }).catch(() => null);
      setBusy("");
      if (!r?.ok) { const j = r ? await r.json().catch(() => ({})) as { error?: string } : {}; ctx.say(false, j.error || "Export failed."); return; }
      const href = URL.createObjectURL(await r.blob());
      const a = document.createElement("a"); a.href = href; a.download = "accounts-selected.csv"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      ctx.say(true, `Exported ${selected.length.toLocaleString()} account${selected.length === 1 ? "" : "s"}.`);
      return;
    }
    const sp = new URLSearchParams({ actor: ctx.actor, format: "csv" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const err = await downloadCsvOrError(`/api/data-building?${sp.toString()}`, "accounts.csv");
    setBusy("");
    if (err) { ctx.say(false, err); return; }
    ctx.say(true, "Export downloaded.");
  }

  async function regenerate() {
    setBusy("rescore");
    const r = profile ? await dbPost(ctx.actor, { action: "generate", id: profile }) : await dbPost(ctx.actor, { action: "rescore" });
    setBusy("");
    const c = r.json.counts as { analysed: number; relevant: number } | undefined;
    ctx.say(r.ok, r.ok ? (c ? `${c.analysed.toLocaleString()} accounts re-scored, ${c.relevant.toLocaleString()} relevant.` : "Re-scored your database against every active Target Profile.") : String(r.json.error || ""));
    ctx.refresh(true);
  }

  const st = data?.stats;
  const profiles = data?.profileOptions || [];
  const cols = 4 + OPT_COLS.filter((c) => show(c.key)).length + extraShown.length;
  const moreCount = Object.values(panel).filter(Boolean).length;

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-stretch gap-3 mb-4">
        <DbStat label="Total companies discovered" value={st?.all} active={view.state === "all"} onClick={() => setV("state", "all")} />
        <DbStat label="Net New" value={st?.netNew} active={view.state === ""} onClick={() => setV("state", "")} tone="text-[#C94C1E]" />
      </div>

      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
      {sideOpen && (
        <FilterSidebar value={filters} onChange={applyFilters} facets={data?.facets} loading={loading} onClose={() => setSideOpen(false)} defaultOpen={["industry"]}
          sections={["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "leads"]}
          extra={[
            ...(profiles.length ? [{ id: "profile", title: "Target Profile", count: profile ? 1 : 0, onClear: () => setPanelKey("profile", ""),
              body: <div className="-mx-1 px-1">{profiles.map((p) => <OptionRow key={p.id} label={p.name} on={profile === p.id} onToggle={() => setPanelKey("profile", profile === p.id ? "" : p.id)} />)}</div> }] : []),
            ...(data?.head && (data.options.owners || []).length ? [{ id: "owner", title: "SDR", count: panel.owner ? 1 : 0, onClear: () => setPanelKey("owner", ""),
              body: <div className="-mx-1 px-1">{(data.options.owners || []).map((o) => <OptionRow key={o.email} label={o.name} on={panel.owner === o.email} onToggle={() => setPanelKey("owner", panel.owner === o.email ? "" : o.email)} />)}</div> }] : []),
          ]} />
      )}
      <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {selected.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-[#F6D3C4] bg-[#FFFAF7] min-h-[65px]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length.toLocaleString()} selected</span>
            <Btn variant="primary" onClick={() => bulk("active", selected)} busy={busy === "active"} icon={<Plus size={14} />} className="h-9 px-3 text-[12.5px]">Add to Target List</Btn>
            <EnrichCompanies actor={ctx.actor} companies={selected.map((r) => ({ domain: r.domain, name: r.name }))} />
            <EnrichColumnsButton className="h-9" added={[]} accounts={selected.length} scope="the accounts you selected" onEnrich={enrichColumns} />
            <Btn onClick={() => bulk("rejected", selected)} busy={busy === "rejected"} icon={<Ban size={14} />} className="h-9 px-3 text-[12.5px]">Reject</Btn>
            <Btn onClick={() => bulk("archived", selected)} busy={busy === "archived"} icon={<Archive size={14} />} className="h-9 px-3 text-[12.5px]">Archive</Btn>
            <Btn onClick={() => setMove(selected)} icon={<Shuffle size={14} />} className="h-9 px-3 text-[12.5px]">Move to Target Profile</Btn>
            <Btn variant="danger" onClick={async () => { setBusy("dnc"); if (await addDnc(ctx, selected)) setChecked(new Map()); setBusy(""); }} busy={busy === "dnc"} icon={<ShieldBan size={14} />} className="h-9 px-3 text-[12.5px]">Add to DNC</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800"><X size={14} />Clear selection</button>
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-3 border-b border-slate-100 min-h-[65px]">
          <FilterToggleButton count={countActive(filters) + moreCount} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-white flex-1 min-w-[140px] max-w-[240px] focus-within:border-[#C94C1E]">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="List" value={build} onChange={(v) => { setBuild(v); setPage(1); }} allLabel="All lists" options={data?.builds || []} width={150} />
          <FilterSelect label="Fit" value={view.status} onChange={(v) => setV("status", v)} allLabel="All" width={112}
            options={[{ value: "strong", label: "Strong fit", count: st?.strong }, { value: "medium", label: "Medium fit", count: st?.medium }, { value: "low", label: "Low fit", count: st?.low }]} />
          <FilterSelect label="Show" value={view.state === "all" ? "" : view.state} onChange={(v) => setV("state", v)} allLabel={view.state === "all" ? "All" : "Net new"} width={140}
            options={[{ value: "all", label: "All companies" }, { value: "active", label: "In Target List" }, { value: "rejected", label: "Rejected", count: st?.rejected }, { value: "archived", label: "Archived", count: st?.archived }]} />
          {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setPanel({}); setFilters({}); setBuild(""); setView((v) => ({ ...NO_VIEW, state: v.state })); setPage(1); }} className="h-10 px-2 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
          <div className="ml-auto flex items-center gap-1.5">
            <EnrichColumnsButton align="right" added={[]} accounts={data?.total || 0} scope="every account matching your filters" onEnrich={enrichColumns} />
            <ColumnsMenu cols={OPT_COLS} hidden={hidden} onChange={persistCols} extra={extraCols} extraOn={extraOn} onExtra={persistExtra} />
            <div className="relative">
              <Btn onClick={() => setExportOpen((o) => !o)} busy={busy === "export"} icon={<Download size={15} />} className="h-10 px-3" title="Exporting accounts is free">Export</Btn>
              {exportOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setExportOpen(false)} />
                  <div className="absolute right-0 mt-1.5 z-30 w-60 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                    <p className="px-3.5 pt-1 pb-2 mb-1 border-b border-slate-100 text-[11.5px] font-semibold text-emerald-700">Exporting accounts is free</p>
                    <button type="button" onClick={() => exportCsv(false)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">All matching filters ({(data?.total || 0).toLocaleString()})</button>
                    <button type="button" onClick={() => exportCsv(true)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Selected only ({selected.length})</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>


        )}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50/50">
            {chips.map((ch) => (
              <span key={ch.id} className="inline-flex items-center gap-1.5 h-8 pl-3 pr-1.5 rounded-full border border-[#F0C9B5] bg-[#FFFAF7] text-[12.5px] font-medium text-slate-800">
                {ch.label}
                <button type="button" onClick={() => applyFilters(ch.remove())} aria-label={`Remove ${ch.label}`} className="w-5 h-5 grid place-items-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700"><X size={12} /></button>
              </span>
            ))}
            <button type="button" onClick={() => applyFilters({})} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline">Clear all</button>
          </div>
        )}
        <SelectAllBar pageCount={rows.length} total={data?.total || 0} allPicked={checked.size >= (data?.total || 0)} selectedCount={rows.filter((r) => checked.has(key(r))).length === rows.length ? checked.size : 0}
          busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setChecked(new Map())} />
        {data && data.stats.all === 0 && !anyFilter ? (
          <EmptyState icon={<Target size={26} />} title={data.summary.accounts === 0 ? "Your database is empty" : "Score your accounts"}
            body={data.summary.accounts === 0 ? "Build a new list to discover accounts, or enrich a sheet you already have." : `${data.unscored.toLocaleString()} accounts haven't been scored against a Target Profile yet.`}
            action={data.summary.accounts === 0 ? <Btn variant="primary" onClick={ctx.createProfile} icon={<Plus size={16} />}>Build New List</Btn>
              : <Btn variant="primary" onClick={regenerate} busy={busy === "rescore"}>Score now</Btn>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[1900px]">
              <thead>
                <tr>
                  <th className={stickyTh(0)}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((r) => checked.has(key(r)))}
                    onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) rows.forEach((r) => n.delete(key(r))); else rows.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                  <th className={stickyTh(1)} style={cw.colStyle("name")}><SortLabel label="Company" sortKey="name" sort={sort} onSort={sortBy} /><ColResizer {...cw.handle("name")} /></th>
                  <th className={thCls} style={cw.colStyle("fit")}><SortLabel label="Fit" sortKey="score" sort={sort} onSort={sortBy} numeric /><ColResizer {...cw.handle("fit")} /></th>
                  {show("industry") && <th className={thCls} style={cw.colStyle("industry")}><SortLabel label="Industry" sortKey="industry" sort={sort} onSort={sortBy} /><ColResizer {...cw.handle("industry")} /></th>}
                  {show("employees") && <th className={thCls} style={cw.colStyle("employees")}><SortLabel label="Employees" sortKey="employees" sort={sort} onSort={sortBy} numeric /><ColResizer {...cw.handle("employees")} /></th>}
                  {show("revenue") && <th className={thCls} style={cw.colStyle("revenue")}><SortLabel label="Revenue" sortKey="revenue" sort={sort} onSort={sortBy} numeric /><ColResizer {...cw.handle("revenue")} /></th>}
                  {METRIC_COLS.filter((c) => show(c.key)).map((c) => <th key={c.key} className={thCls} style={cw.colStyle(c.key)}><SortLabel label={c.label} sortKey={c.key} sort={sort} onSort={sortBy} numeric={c.numeric} /><ColResizer {...cw.handle(c.key)} /></th>)}
                  {show("hq") && <th className={thCls} style={cw.colStyle("hq")}><SortLabel label="Headquarters" sortKey="hq" sort={sort} onSort={sortBy} /><ColResizer {...cw.handle("hq")} /></th>}
                  {show("country") && <th className={thCls} style={cw.colStyle("country")}><SortLabel label="Country" sortKey="country" sort={sort} onSort={sortBy} /><ColResizer {...cw.handle("country")} /></th>}
                  {extraShown.map((c) => <th key={c.key} className={thCls} style={cw.colStyle(`x:${c.key}`)}>{c.label}<ColResizer {...cw.handle(`x:${c.key}`)} /></th>)}
                  {show("leads") && <th className={thCls} style={cw.colStyle("leads")}><SortLabel label="People" sortKey="leads" sort={sort} onSort={sortBy} numeric /><ColResizer {...cw.handle("leads")} /></th>}
                  {show("signals") && <th className={thCls} style={cw.colStyle("signals")}>Signals<ColResizer {...cw.handle("signals")} /></th>}
                  {show("owner") && <th className={thCls} style={cw.colStyle("owner")}>{data?.head ? <SortLabel label="SDR" sortKey="owner" sort={sort} onSort={sortBy} /> : "Stage"}<ColResizer {...cw.handle("owner")} /></th>}
                  <th className={cx(thCls, "w-12")} />
                </tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={cols} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={cols} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No companies match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  const inTal = r.state === "active";
                  const hq = r.hq || r.location || (show("country") ? "" : r.country);
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("group cursor-pointer transition-colors", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50")}>
                      <td className={stickyTd(0, on)}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      <td className={stickyTd(1, on)} style={cw.colStyle("name")}>
                        <span className="flex items-center gap-3 min-w-0">
                          <Logo domain={r.domain} name={r.name} size={32} rounded="rounded-lg" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-2"><span className="font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span><CompanyLinks linkedin={r.linkedin} domain={r.domain} name={r.name} />{inTal && <span className="shrink-0 h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold uppercase tracking-wide inline-flex items-center">TAL</span>}</span>
                          </span>
                        </span>
                      </td>
                      <td className={tdCls} style={cw.colStyle("fit")}><ScorePill n={r.score} reason={r.reason || ""} /></td>
                      {show("industry") && (
                      <td className={cx(tdCls, "max-w-[200px]")} style={cw.colStyle("industry")}>
                        {r.industry || r.category ? <span className="block min-w-0"><span className="block truncate text-slate-800">{r.industry || r.category}</span>{r.industry && r.category && r.category !== r.industry && <span className="block truncate text-[12px] text-slate-400">{r.category}</span>}</span> : dash}
                      </td>
                      )}
                      {show("employees") && (
                      <td className={cx(tdCls, "tabular-nums")} style={cw.colStyle("employees")}>{r.employees || dash}</td>
                      )}
                      {show("revenue") && (
                      <td className={cx(tdCls, "tabular-nums")} style={cw.colStyle("revenue")}>{r.revenue || dash}</td>
                      )}
                      {METRIC_COLS.filter((c) => show(c.key)).map((c) => <td key={c.key} className={tdCls} style={cw.colStyle(c.key)}><MetricCell value={r.metrics?.[c.field]} numeric={c.numeric} /></td>)}
                      {show("hq") && (
                      <td className={cx(tdCls, "max-w-[220px]")} style={cw.colStyle("hq")}><span className="block truncate" title={hq}>{hq || dash}</span></td>
                      )}
                      {show("country") && (
                      <td className={cx(tdCls, "whitespace-nowrap")} style={cw.colStyle("country")}>{r.country || dash}</td>
                      )}
                      {extraShown.map((c) => {
                        const v = r.extra?.[c.key] || r.fields?.[c.key] || "";
                        return <td key={c.key} className={cx(tdCls, "max-w-[260px]")} style={cw.colStyle(`x:${c.key}`)}>{v ? <span className="block truncate" title={v}>{v}</span> : dash}</td>;
                      })}
                      {show("leads") && (
                      <td className={tdCls} style={cw.colStyle("leads")}><PeopleStack people={r.people} total={r.leads} onOpen={() => ctx.openAccount(r)} /></td>
                      )}
                      {show("signals") && (
                      <td className={tdCls} style={cw.colStyle("signals")} onClick={(e) => e.stopPropagation()}><RevealSignalsCell domain={r.domain} name={r.name} /></td>
                      )}
                      {show("owner") && (
                      <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")} style={cw.colStyle("owner")}>{data?.head ? r.owner : r.stage}</td>
                      )}
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View details", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Add to Target List", icon: Plus, onClick: () => changeState(ctx, [r], "active"), hidden: inTal },
                          { label: "Restore to Net New", icon: RefreshCw, onClick: () => changeState(ctx, [r], "candidate"), hidden: r.state !== "rejected" && r.state !== "archived" },
                          { label: "Reject", icon: Ban, onClick: () => changeState(ctx, [r], "rejected"), hidden: r.state === "rejected" },
                          { label: "Archive", icon: Archive, onClick: () => changeState(ctx, [r], "archived"), hidden: r.state === "archived" },
                          { label: "Move to Target Profile", icon: Shuffle, onClick: () => setMove([r]) },
                          { label: "Add to DNC", icon: ShieldBan, danger: true, onClick: () => addDnc(ctx, [r]) },
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        )}

        {data && data.total > 0 && (
          <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} companies`} />
        )}
      </section>
      </div>

      {move && <MoveModal ctx={ctx} profiles={profiles} rows={move} onClose={() => setMove(null)} onDone={() => { setMove(null); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
