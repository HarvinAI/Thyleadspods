"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import {
  Archive, Ban, ChevronDown, Columns3, SlidersHorizontal, Download, Eye, MoreVertical, Plus, RefreshCw, Search, ShieldBan, Shuffle, Target, X,
} from "lucide-react";
import { LinkedInGlyph } from "@/components/enterprise/sdr/accounts/ui";
import DbLeads from "@/components/enterprise/data-building/db-leads";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Field, GhostBtn, KebabMenu, Modal, Pager, PrimaryBtn, downloadCsv, inputCls, type Option } from "@/components/enterprise/sdr/accounts/ui";
import {
  Btn, Checkbox, ConfidencePill, EmptyState, ScorePill, SelectAllBar, TableShell, dbPost, tdCls, thCls, useDb,
  type AccountRow, type Base, type ProfileOption, type Summary,
} from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { FiltersPanel } from "@/components/enterprise/data-building/active-tal";

type Resp = Base & {
  summary: Summary;
  stats: { total: number; relevant: number; review: number; notRelevant: number; rejected: number; archived: number; all: number; netNew: number };
  options: { industries: Option[]; countries: Option[]; missing: Option[]; categories?: Option[]; tech?: Option[]; funding?: Option[]; territories?: Option[]; locations?: Option[]; owners?: Array<{ email: string; name: string }> };
  total: number; page: number; pages: number; per: number; items: Row[]; unscored: number;
  formatColumns?: Array<{ key: string; label: string }>;
  latest?: { id: string; name: string; at: string | null } | null;
  builds?: Array<{ value: string; label: string; count: number }>;
};

type Row = AccountRow & { fields?: Record<string, string>; linkedin?: string; category?: string; hq?: string };

type View = { status: string; industry: string; country: string; missing: string; owner: string; state: string };
const NO_VIEW: View = { status: "", industry: "", country: "", missing: "", owner: "", state: "" };

export const itemOf = (r: { projectId: string; domain: string }) => ({ projectId: r.projectId, domain: r.domain });

export function MoveModal({ ctx, profiles, rows, onClose, onDone }: { ctx: Ctx; profiles: ProfileOption[]; rows: Array<{ projectId: string; domain: string }>; onClose: () => void; onDone: () => void }) {
  const [id, setId] = useState(profiles[0]?.id || "");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Move to ICP profile" subtitle={`Re-score ${rows.length === 1 ? "this company" : `${rows.length} accounts`} against another profile.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} disabled={!id} onClick={async () => {
        setBusy(true);
        const r = await dbPost(ctx.actor, { action: "moveProfile", profileId: id, items: rows.map(itemOf) });
        setBusy(false);
        ctx.say(r.ok, String(r.json.message || r.json.error || ""));
        if (r.ok) onDone();
      }}>Move & re-score</PrimaryBtn></>}>
      {profiles.length === 0 ? <p className="text-[13.5px] text-slate-500">Create an ICP profile first.</p> : (
        <Field label="ICP profile">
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

export function DbStat({ label, sub, value, active, onClick, tone = "text-slate-900" }: { label: string; sub: string; value: number | undefined; active: boolean; onClick: () => void; tone?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("w-[260px] max-w-full text-left bg-white rounded-2xl border px-5 py-3.5 transition-colors", active ? "border-[#C94C1E] ring-2 ring-[#C94C1E]/10" : "border-slate-200/80 hover:border-slate-300")}>
      <span className="block text-[13px] text-slate-500">{label}</span>
      <span className={cx("block text-[26px] font-bold leading-none mt-1.5 tabular-nums", tone)}>{value == null ? "…" : value.toLocaleString()}</span>
      <span className="block text-[12px] text-slate-400 mt-1.5">{sub}</span>
    </button>
  );
}

const dash = <span className="text-[12.5px] text-slate-400">Not available</span>;
const linkOf = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);

const OPT_COLS = [
  { key: "industry", label: "Industry" }, { key: "employees", label: "Employees" }, { key: "revenue", label: "Revenue" },
  { key: "hq", label: "Headquarters" }, { key: "linkedin", label: "LinkedIn" }, { key: "leads", label: "People" }, { key: "owner", label: "SDR" },
];

export default function Database({ ctx }: { ctx: Ctx; initialProfile?: string }) {
  const params = useSearchParams();
  const [kind, setKind] = useState<"accounts" | "leads">(params.get("kind") === "leads" ? "leads" : "accounts");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex items-center p-1 rounded-xl border border-slate-200 bg-white" role="tablist" aria-label="Database">
          {(["accounts", "leads"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
              className={cx("h-9 px-5 rounded-lg text-[13.5px] font-semibold capitalize transition-colors", kind === k ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900")}>{k}</button>
          ))}
        </div>
        <div ref={setSlot} className="flex flex-wrap items-center gap-2.5 empty:hidden" />
      </div>
      {kind === "accounts" ? <Accounts ctx={ctx} slot={slot} /> : <DbLeads ctx={ctx} />}
    </div>
  );
}

function Accounts({ ctx, slot }: { ctx: Ctx; slot: HTMLElement | null }) {
  const params = useSearchParams();
  const [panel, setPanel] = useState<Record<string, string>>(() => { const out: Record<string, string> = {}; const pr = params.get("profile"); if (pr) out.profile = pr; return out; });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const profile = panel.profile && !panel.profile.includes("|") ? panel.profile : "";
  const setP = (k: string, v: string) => { setPanel((x) => { const n = { ...x }; if (v) n[k] = v; else delete n[k]; return n; }); setPage(1); };
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [view, setView] = useState<View>({ ...NO_VIEW, status: params.get("status") || "" });
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [move, setMove] = useState<AccountRow[] | null>(null);
  const [busy, setBusy] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [build, setBuild] = useState(params.get("build") || "");
  const [allBusy, setAllBusy] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const colKey = `db.discovery.cols.${ctx.actor}`;
  useEffect(() => {
    const t = window.setTimeout(() => { try { setHidden(JSON.parse(localStorage.getItem(colKey) || "[]")); } catch {} }, 0);
    return () => window.clearTimeout(t);
  }, [colKey]);
  const persistCols = (next: string[]) => { setHidden(next); try { localStorage.setItem(colKey, JSON.stringify(next)); } catch {} };
  const show = (k: string) => !hidden.includes(k);

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const query = { view: "candidates", q: debQ, sort, page, per, status: view.status, state: view.state, build, ...panel };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const rows = data?.items || [];
  const key = (r: AccountRow) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const setV = (k: keyof View, v: string) => { setView((x) => ({ ...x, [k]: v })); setPage(1); };
  const anyFilter = !!(debQ || view.status || build || Object.keys(panel).length);

  async function selectAll() {
    setAllBusy(true);
    const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
    setAllBusy(false);
    if (!j?.items) { ctx.say(false, "Could not select every account."); return; }
    setChecked(new Map(j.items.map((r) => [key(r), r])));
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
    if (onlySelected) {
      const head = ["Company", "Domain", "ICP Score", "Industry", "Category", "Employees", "Revenue", "Headquarters", "LinkedIn", "Leads", "SDR"];
      const esc = (v: string | number | null) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const csv = [head, ...selected.map((r) => [r.name, r.domain, r.score, r.industry, r.category || "", r.employees, r.revenue, r.hq || r.location || r.country, r.linkedin || "", r.leads, r.owner])].map((l) => l.map(esc).join(",")).join("\n");
      const href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a"); a.href = href; a.download = "accounts-selected.csv"; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      return;
    }
    const sp = new URLSearchParams({ actor: ctx.actor, format: "csv" });
    for (const [k, v] of Object.entries(query)) if (v !== "" && k !== "page" && k !== "per") sp.set(k, String(v));
    const ok = await downloadCsv(`/api/data-building?${sp.toString()}`, "accounts.csv");
    if (!ok) ctx.say(false, "Export failed.");
  }

  async function regenerate() {
    setBusy("rescore");
    const r = profile ? await dbPost(ctx.actor, { action: "generate", id: profile }) : await dbPost(ctx.actor, { action: "rescore" });
    setBusy("");
    const c = r.json.counts as { analysed: number; relevant: number } | undefined;
    ctx.say(r.ok, r.ok ? (c ? `${c.analysed.toLocaleString()} accounts re-scored, ${c.relevant.toLocaleString()} relevant.` : "Re-scored your database against every active ICP.") : String(r.json.error || ""));
    ctx.refresh(true);
  }

  const st = data?.stats;
  const profiles = data?.profileOptions || [];
  const cols = 4 + OPT_COLS.filter((c) => show(c.key)).length;
  const moreCount = Object.entries(panel).filter(([k, v]) => !(["profile", "industry", "location"].includes(k) && !v.includes("|"))).length;

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      {slot && createPortal(<>
          <Btn variant="primary" busy={busy === "active"} onClick={() => bulk("active", selected.length ? selected : rows.filter((r) => r.status === "relevant" && r.state !== "active"))}
            icon={<Plus size={17} />} className="h-11 px-5 order-2" title={selected.length ? "Add the selected accounts" : "Add the relevant accounts on this page"}>
            Add to Target List{selected.length ? ` (${selected.length})` : ""}
          </Btn>
          <div className="relative order-1">
            <Btn onClick={() => setExportOpen((o) => !o)} icon={<Download size={16} />} className="h-11">Export<ChevronDown size={14} /></Btn>
            {exportOpen && (
              <div className="absolute right-0 mt-1.5 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-1.5">
                <button type="button" onClick={() => exportCsv(false)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">All matching filters ({(data?.total || 0).toLocaleString()})</button>
                <button type="button" onClick={() => exportCsv(true)} className="w-full px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">Selected only ({selected.length})</button>
              </div>
            )}
          </div>
      </>, slot)}

      <div className="flex flex-wrap items-stretch gap-3 mb-4">
        <DbStat label="Total companies discovered" sub="Every company in your database" value={st?.all} active={view.state === "all"} onClick={() => setV("state", "all")} />
        <DbStat label="Net New" sub={data?.latest ? `First found in your latest build: ${data.latest.name}` : "First found in your latest build"} value={st?.netNew} active={view.state === ""} onClick={() => setV("state", "")} tone="text-[#C94C1E]" />
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-white w-[250px] max-w-full focus-within:border-[#C94C1E]">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
          </label>
          <FilterSelect label="List" value={build} onChange={(v) => { setBuild(v); setPage(1); }} allLabel="All lists" options={data?.builds || []} />
          <FilterSelect label="ICP" value={profile} onChange={(v) => setP("profile", v)} allLabel="All" options={profiles.map((p) => ({ value: p.id, label: `${p.name}${p.status === "paused" ? " (paused)" : ""}` }))} />
          <FilterSelect label="Fit" value={view.status} onChange={(v) => setV("status", v)} allLabel="Any"
            options={[{ value: "relevant", label: "Relevant", count: st?.relevant }, { value: "review", label: "Needs review", count: st?.review }, { value: "not_relevant", label: "Not relevant", count: st?.notRelevant }]} />
          <FilterSelect label="Industry" value={panel.industry && !panel.industry.includes("|") ? panel.industry : ""} onChange={(v) => setP("industry", v)} allLabel="All" options={data?.options.industries || []} />
          <FilterSelect label="Location" value={panel.location && !panel.location.includes("|") ? panel.location : ""} onChange={(v) => setP("location", v)} allLabel="All" options={data?.options.countries || []} />
          <FilterSelect label="Show" value={view.state === "all" ? "" : view.state} onChange={(v) => setV("state", v)} allLabel={view.state === "all" ? "All accounts" : "Net new"}
            options={[{ value: "all", label: "All companies" }, { value: "active", label: "In Target List" }, { value: "rejected", label: "Rejected", count: st?.rejected }, { value: "archived", label: "Archived", count: st?.archived }]} />
          <button type="button" onClick={() => { setFiltersOpen(true); setColsOpen(false); }}
            className={cx("h-10 px-3 rounded-xl border text-[13px] font-semibold inline-flex items-center gap-1.5", moreCount ? "border-[#E9B8A3] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            <SlidersHorizontal size={14} />More filters{moreCount ? ` (${moreCount})` : ""}
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setPanel({}); setBuild(""); setView((v) => ({ ...NO_VIEW, state: v.state })); setPage(1); }} className="h-10 px-2.5 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
            <div className="relative">
              <button type="button" onClick={() => setColsOpen((o) => !o)} title="Choose columns" className={cx("h-10 px-3 rounded-xl border text-[13px] font-semibold inline-flex items-center gap-1.5", colsOpen ? "border-slate-300 bg-slate-50 text-slate-900" : "border-slate-200 text-slate-700 hover:bg-slate-50")}><Columns3 size={14} />Columns</button>
              {colsOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setColsOpen(false)} />
                  <div className="absolute right-0 mt-1.5 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-2">
                    {OPT_COLS.map((c) => (
                      <label key={c.key} className="flex items-center gap-2.5 px-3.5 py-1.5 text-[13px] text-slate-700 cursor-pointer hover:bg-slate-50">
                        <Checkbox label={c.label} checked={!hidden.includes(c.key)} onChange={() => persistCols(hidden.includes(c.key) ? hidden.filter((x) => x !== c.key) : [...hidden, c.key])} />{c.key === "owner" && !data?.head ? "Stage" : c.label}
                      </label>
                    ))}
                    <button type="button" onClick={() => persistCols([])} className="w-full text-left px-3.5 pt-2 mt-1 border-t border-slate-100 text-[12.5px] font-semibold text-[#C94C1E]">Show all columns</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            <Btn variant="primary" onClick={() => bulk("active", selected)} busy={busy === "active"} icon={<Plus size={14} />} className="h-8 px-3 text-[12.5px]">Add to Target List</Btn>
            <Btn onClick={() => bulk("rejected", selected)} busy={busy === "rejected"} icon={<Ban size={14} />} className="h-8 px-3 text-[12.5px]">Reject</Btn>
            <Btn onClick={() => bulk("archived", selected)} busy={busy === "archived"} icon={<Archive size={14} />} className="h-8 px-3 text-[12.5px]">Archive</Btn>
            <Btn onClick={() => setMove(selected)} icon={<Shuffle size={14} />} className="h-8 px-3 text-[12.5px]">Move to ICP</Btn>
            <Btn variant="danger" onClick={async () => { setBusy("dnc"); if (await addDnc(ctx, selected)) setChecked(new Map()); setBusy(""); }} busy={busy === "dnc"} icon={<ShieldBan size={14} />} className="h-8 px-3 text-[12.5px]">Add to DNC</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        <SelectAllBar pageCount={rows.length} total={data?.total || 0} allPicked={checked.size >= (data?.total || 0)} selectedCount={rows.filter((r) => checked.has(key(r))).length === rows.length ? checked.size : 0}
          busy={allBusy} onSelectAll={() => void selectAll()} onClear={() => setChecked(new Map())} />
        {data && data.stats.all === 0 && !anyFilter ? (
          <EmptyState icon={<Target size={26} />} title={data.summary.accounts === 0 ? "Your database is empty" : "Score your accounts"}
            body={data.summary.accounts === 0 ? "Build a new list to discover accounts, or enrich a sheet you already have." : `${data.unscored.toLocaleString()} accounts haven't been scored against an ICP yet.`}
            action={data.summary.accounts === 0 ? <Btn variant="primary" onClick={ctx.createProfile} icon={<Plus size={16} />}>Build New List</Btn>
              : <Btn variant="primary" onClick={regenerate} busy={busy === "rescore"}>Score now</Btn>} />
        ) : (
          <TableShell>
            <table className="w-full min-w-[1340px]">
              <thead>
                <tr>
                  <th className={cx(thCls, "w-12")}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((r) => checked.has(key(r)))}
                    onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) rows.forEach((r) => n.delete(key(r))); else rows.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "name" ? "-name" : "name")} className="hover:text-slate-800">Company</button></th>
                  <th className={thCls}><button type="button" onClick={() => setSort(sort === "-score" ? "score" : "-score")} className="hover:text-slate-800">ICP fit {sort.endsWith("score") ? (sort.startsWith("-") ? "↓" : "↑") : ""}</button></th>
                  {show("industry") && <th className={thCls}>Industry</th>}
                  {show("employees") && <th className={thCls}>Employees</th>}
                  {show("revenue") && <th className={thCls}>Revenue</th>}
                  {show("hq") && <th className={thCls}>Headquarters</th>}
                  {show("linkedin") && <th className={cx(thCls, "min-w-[170px]")}>LinkedIn</th>}
                  {show("leads") && <th className={thCls}><button type="button" onClick={() => setSort(sort === "-leads" ? "leads" : "-leads")} className="hover:text-slate-800">People</button></th>}
                  {show("owner") && <th className={thCls}>{data?.head ? "SDR" : "Stage"}</th>}
                  <th className={cx(thCls, "w-12")} />
                </tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={cols} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={cols} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No companies match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  const inTal = r.state === "active";
                  const hq = r.hq || [r.location, r.country].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("cursor-pointer transition-colors", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50/70")}>
                      <td className={tdCls}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      <td className={tdCls}>
                        <span className="flex items-center gap-3 min-w-0">
                          <Logo domain={r.domain} name={r.name} size={32} rounded="rounded-lg" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-2"><span className="font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span>{inTal && <span className="shrink-0 h-5 px-1.5 rounded bg-emerald-50 text-emerald-700 text-[10.5px] font-bold uppercase tracking-wide inline-flex items-center">TAL</span>}</span>
                            <span className="block text-[12px] text-slate-400 truncate max-w-[240px]">{r.domain}</span>
                          </span>
                        </span>
                      </td>
                      <td className={tdCls}><span className="inline-flex items-center gap-2"><ScorePill n={r.score} /><ConfidencePill c={r.confidence} /></span></td>
                      {show("industry") && (
                      <td className={cx(tdCls, "max-w-[200px]")}>
                        {r.industry || r.category ? <span className="block min-w-0"><span className="block truncate text-slate-800">{r.industry || r.category}</span>{r.industry && r.category && r.category !== r.industry && <span className="block truncate text-[12px] text-slate-400">{r.category}</span>}</span> : dash}
                      </td>
                      )}
                      {show("employees") && (
                      <td className={cx(tdCls, "tabular-nums")}>{r.employees || dash}</td>
                      )}
                      {show("revenue") && (
                      <td className={cx(tdCls, "tabular-nums")}>{r.revenue || dash}</td>
                      )}
                      {show("hq") && (
                      <td className={cx(tdCls, "max-w-[220px]")}><span className="block truncate" title={hq}>{hq || dash}</span></td>
                      )}
                      {show("linkedin") && (
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        {r.linkedin ? <a href={linkOf(r.linkedin)} target="_blank" rel="noreferrer" title={r.linkedin} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"><LinkedInGlyph size={13} />Company page</a> : dash}
                      </td>
                      )}
                      {show("leads") && (
                      <td className={cx(tdCls, "tabular-nums")}>{r.leads ? r.leads.toLocaleString() : dash}</td>
                      )}
                      {show("owner") && (
                      <td className={cx(tdCls, "text-slate-600 whitespace-nowrap")}>{data?.head ? r.owner : r.stage}</td>
                      )}
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View details", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Add to Target List", icon: Plus, onClick: () => changeState(ctx, [r], "active"), hidden: inTal },
                          { label: "Restore to Net New", icon: RefreshCw, onClick: () => changeState(ctx, [r], "candidate"), hidden: r.state !== "rejected" && r.state !== "archived" },
                          { label: "Reject", icon: Ban, onClick: () => changeState(ctx, [r], "rejected"), hidden: r.state === "rejected" },
                          { label: "Archive", icon: Archive, onClick: () => changeState(ctx, [r], "archived"), hidden: r.state === "archived" },
                          { label: "Move to ICP", icon: Shuffle, onClick: () => setMove([r]) },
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

      {filtersOpen && (
        <FiltersPanel value={panel} onClose={() => setFiltersOpen(false)} onApply={(f) => { setPanel(Object.fromEntries(Object.entries(f).filter(([, v]) => v))); setPage(1); setFiltersOpen(false); }}
          include={["profile", "intel", "owner", "stake", "engage", "data"]} subtitle="Find the right companies in Discover"
          profiles={profiles} options={{
            industries: (data?.options.industries || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            categories: (data?.options.categories || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            countries: (data?.options.locations || data?.options.countries || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            tech: (data?.options.tech || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            funding: (data?.options.funding || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            territories: (data?.options.territories || []).map((x) => ({ value: x.value, count: x.count || 0 })),
            owners: data?.options.owners || [],
            missing: data?.options.missing || [],
          }} />
      )}
      {move && <MoveModal ctx={ctx} profiles={profiles} rows={move} onClose={() => setMove(null)} onDone={() => { setMove(null); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
