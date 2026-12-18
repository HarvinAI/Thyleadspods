"use client";

import { GlideIndicator } from "@/components/ui/motion";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { RevealSignalsCell } from "@/components/enterprise/reveal-signals";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Archive, Ban, Download, Eye, MoreVertical, Plus, RefreshCw, Search, ShieldBan, Target, UserCog, X,
} from "lucide-react";
import DbLeads from "@/components/enterprise/data-building/db-leads";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import AssignModal from "@/components/enterprise/data-building/assign-modal";
import WatchlistButton from "@/components/enterprise/data-building/watchlist-button";
import { CellLoading } from "@/components/enterprise/cell-loading";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Field, GhostBtn, KebabMenu, Modal, Pager, PrimaryBtn, type Option } from "@/components/enterprise/sdr/accounts/ui";
import {
  Btn, Checkbox, ColResizer, CompanyLinks, PeopleStack, SortLabel, EnrichColumnsButton, EnrichCompanies, EmptyState, stickyTd, stickyTh, useColumnWidths, ScorePill, SelectAllBar, TableShell, dbPost, tdCls, thCls, useDb,
  type AccountRow, type Base, type ProfileOption, type Summary,
} from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { FilterSidebar, FilterToggleButton, OptionRow, chipsFor, countActive, serializeFilters, type AccountFilters, type FacetCounts } from "@/components/enterprise/data-building/filter-sidebar";

type Resp = Base & {
  summary: Summary;
  stats: { total: number; relevant: number; review: number; notRelevant: number; strong?: number; medium?: number; low?: number; rejected: number; archived: number; all: number; netNew: number };
  options: { industries: Option[]; countries: Option[]; missing: Option[]; categories?: Option[]; tech?: Option[]; funding?: Option[]; territories?: Option[]; locations?: Option[]; owners?: Array<{ email: string; name: string }> };
  total: number; page: number; pages: number; per: number; locked?: boolean; items: Row[]; unscored: number;
  formatColumns?: Array<{ key: string; label: string }>;
  extraColumns?: Array<{ key: string; label: string }>;
  latest?: { id: string; name: string; at: string | null } | null;
  builds?: Array<{ value: string; label: string; count: number }>;
  facets?: FacetCounts;
};

type Metrics = { category?: string; business_type?: string; mau?: string; store_count?: string; funding_stage?: string };
type Row = AccountRow & { people?: Array<{ name: string; photo?: string }>; fields?: Record<string, string>; extra?: Record<string, string>; metrics?: Metrics; linkedin?: string; category?: string; hq?: string };

export const BASE_DUPES = new Set(["industry", "employee_count", "annual_revenue", "location", "country", "store_count", "mau", "funding_stage", "business_type", "category"]);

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
      }}>Move and re-score</PrimaryBtn></>}>
      {profiles.length === 0 ? <p className="text-[13.5px] text-slate-500">Create a Target Profile first.</p> : (
        <Field label="Target Profile">
          <Dropdown value={id} onChange={setId} ariaLabel="Target Profile" className="rounded-xl" options={profiles.map((p) => ({ value: p.id, label: p.name, hint: p.status === "paused" ? "Paused" : undefined }))} />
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
    <span className="inline-flex" style={{ width: width || 176 }}>
      <Dropdown variant="custom" value={value} onChange={onChange} ariaLabel={label} menuWidth={Math.max(240, width || 176)}
        prefix={<span className="pr-1 font-normal text-slate-500 whitespace-nowrap">{label}</span>}
        className={cx("h-8 w-full pl-2.5 rounded-md text-[13px] font-medium", on && "!border-slate-400 text-slate-900")}
        options={[{ value: "", label: allLabel }, ...options.map((o) => ({ value: o.value, label: o.label || o.value, count: o.count ?? null }))]} />
    </span>
  );
}

export function ViewTabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: Array<{ key: T; label: string; count?: number }> }) {
  const bar = useRef<HTMLDivElement>(null);
  return (
    <div ref={bar} className="relative flex items-end gap-5 px-4 border-b border-slate-200" role="tablist">
      <GlideIndicator containerRef={bar} activeKey={value} underline className="bg-slate-900" />
      {tabs.map((t) => {
        const on = value === t.key;
        return (
          <button key={t.key} type="button" role="tab" aria-selected={on} data-glide-on={on} onClick={() => onChange(t.key)}
            className={cx("inline-flex items-center gap-1.5 h-11 text-[13.5px] whitespace-nowrap transition-colors", on ? "text-slate-900 font-semibold" : "text-slate-500 font-medium hover:text-slate-800")}>
            {t.label}
            <span className={cx("tabular-nums text-[12.5px]", on ? "text-slate-500" : "text-slate-400")}>{t.count == null ? "" : t.count.toLocaleString()}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DbStat({ label, value, active, onClick, tone = "text-slate-900" }: { label: string; value: number | undefined; active: boolean; onClick: () => void; tone?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("w-[260px] max-w-full text-left bg-white rounded-2xl border px-5 py-3.5 transition-colors", active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200/80 hover:border-slate-300")}>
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
  { key: "hq", label: "Headquarters" }, { key: "country", label: "Country" }, { key: "leads", label: "People" }, { key: "signals", label: "Signals" }, { key: "owner", label: "Owner" },
];

export function retryColumn(ctx: Ctx, r: { projectId: string; domain: string; name: string; industry?: string; country?: string }, column: string) {
  return async () => {
    const items = [{ projectId: r.projectId, domain: r.domain, name: r.name, industry: r.industry || "", country: r.country || "" }];
    const res = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "enrichAccounts", columns: [column], items }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) as { error?: string } : {};
    ctx.say(!!res?.ok, res?.ok ? "Searching again. The value will appear here if found." : j.error || "Couldn't retry. Try again later.");
    if (res?.ok) ctx.refresh();
    return !!res?.ok;
  };
}

export function MetricCell({ value, numeric, retry }: { value?: string; numeric?: boolean; retry?: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const t = window.setTimeout(() => setBusy(false), 180_000);
    return () => window.clearTimeout(t);
  }, [busy]);
  if (!value && busy) return <CellLoading />;
  if (!value) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-400 whitespace-nowrap">
        Not available
        {retry && <button type="button" onClick={async (e) => { e.stopPropagation(); setBusy(true); if (!(await retry())) setBusy(false); }}
          title="Search for this value again. Credits are used only if it's found."
          className="underline underline-offset-2 text-slate-500 hover:text-[#8B2E3A]">Retry</button>}
      </span>
    );
  }
  return <span className={cx("block truncate max-w-[180px]", numeric && "tabular-nums")} title={value}>{value}</span>;
}

function ExportAccountsModal({ total, selected, onExport, onClose }: { total: number; selected: number; onExport: (onlySelected: boolean, withLeads: boolean) => Promise<boolean>; onClose: () => void }) {
  const [scope, setScope] = useState<"filtered" | "selected">(selected ? "selected" : "filtered");
  const [busy, setBusy] = useState(false);
  const count = scope === "selected" ? selected : total;
  const radio = (v: typeof scope, label: string, disabled = false) => (
    <label className={cx("flex items-center gap-3 text-[14px] cursor-pointer", disabled ? "text-slate-300 cursor-not-allowed" : "text-slate-700")}>
      <input type="radio" disabled={disabled} checked={scope === v} onChange={() => setScope(v)} className="w-[18px] h-[18px] accent-[var(--select)]" />{label}
    </label>
  );
  async function go() {
    setBusy(true);
    const ok = await onExport(scope === "selected", true);
    setBusy(false);
    if (ok) onClose();
  }
  return (
    <Modal title="Export accounts" onClose={onClose} width={520}
      footer={<><span className="mr-auto text-[12.5px] font-semibold text-[#8B2E3A]">Up to {count.toLocaleString()} credit{count === 1 ? "" : "s"} + leads</span><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={() => void go()}>Export</PrimaryBtn></>}>
      <div className="space-y-5">
        <div className="space-y-2.5">
          <p className="text-[14px] font-bold text-slate-900">Accounts</p>
          {radio("filtered", `All matching filters (${total.toLocaleString()})`)}
          {radio("selected", `Selected accounts (${selected.toLocaleString()})`, selected === 0)}
        </div>
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12.5px] text-slate-500">1 credit per account · 1 credit per lead without an email or phone</p>
      </div>
    </Modal>
  );
}

export default function Database({ ctx }: { ctx: Ctx; initialProfile?: string }) {
  const params = useSearchParams();
  const [kind, setKind] = useState<"accounts" | "leads">(params.get("kind") === "leads" ? "leads" : "accounts");
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100" role="tablist" aria-label="Search">
          {([["accounts", "Companies"], ["leads", "People"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
              className={cx("h-7 px-4 rounded text-[13px] font-medium transition-colors", kind === k ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-slate-500 hover:text-slate-900")}>{label}</button>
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
  const [view, setView] = useState<View>({ ...NO_VIEW, state: "all", status: FIT_ALIAS[params.get("status") || ""] || "" });
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  const [build, setBuild] = useState(params.get("build") || "");
  const [cprofile, setCprofile] = useState(params.get("cprofile") || "");
  const companyProfiles = useCompanyContext(ctx.actor);
  const [allBusy, setAllBusy] = useState(false);
  const cw = useColumnWidths("discover-companies");
  const show = (k: string) => !!k;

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

  const query = { view: "candidates", q: debQ, sort, page, per, status: view.status, state: view.state, build, cprofile, ...panel, f: fParam };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const extraCols = (data?.extraColumns || []).filter((c) => !BASE_DUPES.has(c.key));
  const extraShown = extraCols;
  const rows = data?.items || [];
  const key = (r: AccountRow) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const [assign, setAssign] = useState<AccountRow[] | null>(null);
  const setV = (k: keyof View, v: string) => { setView((x) => ({ ...x, [k]: v })); setPage(1); };
  const anyFilter = !!(debQ || view.status || build || cprofile || Object.keys(panel).length || fParam);

  async function selectAll() {
    setAllBusy(true);
    const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Couldn't select all accounts. Try again."); return; }
    setChecked(new Map(j.items.map((r) => [key(r), r])));
  }

  async function enrichColumns(keys: string[]): Promise<boolean> {
    let list: Row[] = selected;
    if (list.length === 0) {
      const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
      for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
      const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
      if (!j?.items) { ctx.say(false, "Couldn't load accounts to enrich. Try again."); return false; }
      list = j.items;
    }
    if (list.length === 0) { ctx.say(false, "No accounts to enrich."); return false; }
    const items = list.map((r) => ({ projectId: r.projectId, domain: r.domain, name: r.name, industry: r.industry || "", country: r.country || "" }));
    const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: ctx.actor, action: "enrichAccounts", columns: keys, items }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) as { message?: string; error?: string } : {};
    ctx.say(!!r?.ok, j.message || j.error || "Couldn't start the enrichment. Try again.");
    if (!r?.ok) return false;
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

  async function exportAccounts(onlySelected: boolean, withLeads: boolean) {
    if (onlySelected && selected.length === 0) { ctx.say(false, "Select accounts to export."); return false; }
    const fileName = onlySelected ? "accounts-selected.csv" : "accounts.csv";
    if (onlySelected) {
      return creditExport.run((partial) => fetch("/api/data-building", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: ctx.actor, action: "exportAccounts", items: selected.map(itemOf), withLeads, partial }),
      }), fileName);
    }
    const sp = new URLSearchParams({ actor: ctx.actor, format: "csv" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    if (withLeads) sp.set("leads", "1");
    return creditExport.run((partial) => { if (partial) sp.set("partial", "1"); return fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }); }, fileName);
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
      {error && <p className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
      {sideOpen && (
        <FilterSidebar value={filters} onChange={applyFilters} facets={data?.facets} loading={loading} onClose={() => setSideOpen(false)} defaultOpen={["industry"]}
          sections={["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech", "leads"]}
          extra={[
            ...(profiles.length ? [{ id: "profile", title: "Target Profile", count: profile ? 1 : 0, onClear: () => setPanelKey("profile", ""),
              body: <div className="-mx-1 px-1">{profiles.map((p) => <OptionRow key={p.id} label={p.name} on={profile === p.id} onToggle={() => setPanelKey("profile", profile === p.id ? "" : p.id)} />)}</div> }] : []),
            ...(data?.head && (DATA_BUILDING_ONLY || (data.options.owners || []).length) ? [{ id: "owner", title: "Owner", count: panel.owner ? 1 : 0, onClear: () => setPanelKey("owner", ""),
              body: <div className="-mx-1 px-1">{[...(data.options.owners || []).map((o) => ({ value: o.email, label: o.name })), ...(DATA_BUILDING_ONLY ? [{ value: "unassigned", label: "Not assigned" }] : [])].map((o) => <OptionRow key={o.value} label={o.label} on={panel.owner === o.value} onToggle={() => setPanelKey("owner", panel.owner === o.value ? "" : o.value)} />)}</div> }] : []),
          ]} />
      )}
      <section className="flex-1 min-w-0 bg-white rounded-lg border border-slate-200">
        <ViewTabs value={view.state === "all" ? "all" : view.state === "" ? "new" : "other"} onChange={(k) => { if (k === "all") setV("state", "all"); else if (k === "new") setV("state", ""); }}
          tabs={[{ key: "all", label: "All companies", count: st?.all }, { key: "new", label: "Net new", count: st?.netNew }]} />
        {selected.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 bg-slate-50 min-h-[53px]">
            <span className="text-[13px] font-semibold text-slate-900 mr-2 tabular-nums">{selected.length.toLocaleString()} selected</span>
            {DATA_BUILDING_ONLY
              ? data?.head && <Btn variant="primary" onClick={() => setAssign(selected)} icon={<UserCog size={14} />} size="sm">Assign</Btn>
              : <Btn variant="primary" onClick={() => bulk("active", selected)} busy={busy === "active"} icon={<Plus size={14} />} size="sm">Add to Target List</Btn>}
            <WatchlistButton actor={ctx.actor} rows={selected} onDone={(text) => { setChecked(new Map()); ctx.say(true, text); }} />
            <EnrichCompanies actor={ctx.actor} size="sm" label="Enrich signals" companies={selected.map((r) => ({ domain: r.domain, name: r.name }))} />
            <EnrichColumnsButton size="sm" added={[]} accounts={selected.length} scope="the accounts you selected" onEnrich={enrichColumns} />
            <Btn onClick={() => bulk("rejected", selected)} busy={busy === "rejected"} icon={<Ban size={14} />} size="sm">Reject</Btn>
            <Btn onClick={() => bulk("archived", selected)} busy={busy === "archived"} icon={<Archive size={14} />} size="sm">Archive</Btn>
            <Btn onClick={() => setExportOpen(true)} icon={<Download size={14} />} size="sm">Export</Btn>
            <Btn variant="danger" onClick={async () => { setBusy("dnc"); if (await addDnc(ctx, selected)) setChecked(new Map()); setBusy(""); }} busy={busy === "dnc"} icon={<ShieldBan size={14} />} size="sm">Add to DNC</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800"><X size={14} />Clear selection</button>
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 min-h-[53px]">
          <FilterToggleButton count={countActive(filters) + moreCount} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />
          <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-white flex-1 min-w-[140px] max-w-[260px] focus-within:border-slate-400">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="List" value={build} onChange={(v) => { setBuild(v); setPage(1); }} allLabel="All lists" options={data?.builds || []} width={150} />
          <FilterSelect label="Fit" value={view.status} onChange={(v) => setV("status", v)} allLabel="All" width={112}
            options={[{ value: "strong", label: "High fit", count: st?.strong }, { value: "medium", label: "Medium fit", count: st?.medium }, { value: "low", label: "Low fit", count: st?.low }]} />
          {companyProfiles.profiles.length > 1 && <FilterSelect label="Company profile" value={cprofile} onChange={(v) => { setCprofile(v); setPage(1); }} allLabel="All" width={210}
            options={companyProfiles.profiles.map((p) => ({ value: p.id, label: p.own ? `${p.name} (you)` : p.name }))} />}
          {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setPanel({}); setFilters({}); setBuild(""); setCprofile(""); setView((v) => ({ ...NO_VIEW, state: v.state })); setPage(1); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
          <div className="ml-auto flex items-center gap-1.5">
            <EnrichColumnsButton size="sm" align="right" added={[]} accounts={data?.total || 0} scope="every account matching your filters" onEnrich={enrichColumns} />
            <div className="relative">
              <Btn onClick={() => setExportOpen(true)} icon={<Download size={14} />} size="sm" title="1 credit per account, charged once">Export</Btn>
            </div>
          </div>
        </div>


        )}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-200">
            {chips.map((ch) => (
              <span key={ch.id} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-md bg-slate-100 text-[12.5px] font-medium text-slate-800">
                {ch.label}
                <button type="button" onClick={() => applyFilters(ch.remove())} aria-label={`Remove ${ch.label}`} className="w-5 h-5 grid place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"><X size={12} /></button>
              </span>
            ))}
            <button type="button" onClick={() => applyFilters({})} className="ml-1 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear all</button>
          </div>
        )}
        <SelectAllBar pageCount={rows.length} total={data?.total || 0} allPicked={checked.size >= (data?.total || 0)} selectedCount={rows.filter((r) => checked.has(key(r))).length === rows.length ? checked.size : 0}
          busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setChecked(new Map())} />
        {data && data.stats.all === 0 && !anyFilter ? (
          <EmptyState icon={<Target size={26} />} title={data.summary.accounts === 0 ? "Your database is empty" : "Score your accounts"}
            body={data.summary.accounts === 0 ? "Create a list to discover accounts, or enrich a file you already have." : `${data.unscored.toLocaleString()} accounts haven't been scored against a Target Profile yet.`}
            action={data.summary.accounts === 0 ? <Btn variant="primary" onClick={ctx.createProfile} icon={<Plus size={16} />}>Create list</Btn>
              : <Btn variant="primary" onClick={regenerate} busy={busy === "rescore"}>Score now</Btn>} />
        ) : (
          <TableShell loading={loading}>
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
                  {show("owner") && <th className={thCls} style={cw.colStyle("owner")}>{DATA_BUILDING_ONLY ? "Owner" : data?.head ? <SortLabel label="Owner" sortKey="owner" sort={sort} onSort={sortBy} /> : "Stage"}<ColResizer {...cw.handle("owner")} /></th>}
                  <th className={cx(thCls, "w-12")} />
                </tr>
              </thead>
              <tbody>
                {data && rows.length === 0 && <tr><td colSpan={cols} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No companies match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  const inTal = r.state === "active";
                  const hq = r.hq || r.location || (show("country") ? "" : r.country);
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("group cursor-pointer", on ? "bg-[#FCF6F7]" : "hover:bg-slate-50")}>
                      <td className={stickyTd(0, on)}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      <td className={stickyTd(1, on)} style={cw.colStyle("name")}>
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Logo domain={r.domain} name={r.name} size={28} rounded="rounded-md" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5"><span className="font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span><CompanyLinks linkedin={r.linkedin} domain={r.domain} name={r.name} /></span>
                            <span className="flex items-center gap-1.5 text-[12px] text-slate-500"><span className="truncate max-w-[200px]">{r.domain}</span>{inTal && <span className="shrink-0 inline-flex items-center gap-1 text-emerald-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Target List</span>}</span>
                          </span>
                        </span>
                      </td>
                      <td className={tdCls} style={cw.colStyle("fit")}><ScorePill n={r.score} size={32} reason={r.reason || ""} /></td>
                      {show("industry") && (
                      <td className={cx(tdCls, "max-w-[200px]")} style={cw.colStyle("industry")}>
                        {r.industry || r.category ? <span className="block min-w-0"><span className="block truncate text-slate-800">{r.industry || r.category}</span>{r.industry && r.category && r.category !== r.industry && <span className="block truncate text-[12px] text-slate-400">{r.category}</span>}</span> : dash}
                      </td>
                      )}
                      {show("employees") && (
                      <td className={cx(tdCls, "tabular-nums")} style={cw.colStyle("employees")}>{r.employees || dash}</td>
                      )}
                      {show("revenue") && (
                      <td className={cx(tdCls, "tabular-nums")} style={cw.colStyle("revenue")}><MetricCell value={r.revenue} numeric retry={retryColumn(ctx, r, "annual_revenue")} /></td>
                      )}
                      {METRIC_COLS.filter((c) => show(c.key)).map((c) => <td key={c.key} className={tdCls} style={cw.colStyle(c.key)}><MetricCell value={r.metrics?.[c.field]} numeric={c.numeric} retry={retryColumn(ctx, r, c.field)} /></td>)}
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
                      <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")} style={cw.colStyle("owner")}>{DATA_BUILDING_ONLY ? (r.assignedTo ? <span className="inline-flex items-center gap-2"><Avatar name={r.assignedTo} size={22} />{r.assignedTo}</span> : <span className="text-slate-400">Not assigned</span>) : data?.head ? r.owner : r.stage}</td>
                      )}
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View details", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: r.assignedTo ? "Reassign" : "Assign", icon: UserCog, onClick: () => setAssign([r]), hidden: !DATA_BUILDING_ONLY || !data?.head },
                          { label: "Add to Target List", icon: Plus, onClick: () => changeState(ctx, [r], "active"), hidden: inTal || DATA_BUILDING_ONLY },
                          { label: "Restore to net new", icon: RefreshCw, onClick: () => changeState(ctx, [r], "candidate"), hidden: r.state !== "rejected" && r.state !== "archived" },
                          { label: "Reject", icon: Ban, onClick: () => changeState(ctx, [r], "rejected"), hidden: r.state === "rejected" },
                          { label: "Archive", icon: Archive, onClick: () => changeState(ctx, [r], "archived"), hidden: r.state === "archived" },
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
          <Pager page={data.page} pages={data.pages} locked={data.locked} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }}
            summary={data.locked ? `Showing ${data.items.length.toLocaleString()} of ${data.total.toLocaleString()} companies` : `Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} companies`} />
        )}
      </section>
      </div>

      {exportOpen && <ExportAccountsModal total={data?.total || 0} selected={selected.length} onExport={exportAccounts} onClose={() => setExportOpen(false)} />}
      {assign && <AssignModal ctx={ctx} rows={assign} onClose={() => setAssign(null)} onDone={() => { setAssign(null); setChecked(new Map()); ctx.refresh(); }} />}
      {creditExport.modal}
    </div>
  );
}
