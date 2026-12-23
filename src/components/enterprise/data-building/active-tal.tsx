"use client";

import SelectBox from "@/components/enterprise/select-box";
import { SquashSwitch } from "@/components/ui/motion";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import WatchlistButton from "@/components/enterprise/data-building/watchlist-button";
import { RevealSignalsCell } from "@/components/enterprise/reveal-signals";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Building2, Download, Eye, Flag, MoreHorizontal, MoreVertical, Plus, Radio, Repeat, Search, ShieldBan, Shuffle, ShieldCheck, Target, UserCog, UserMinus, Users, X, Lightbulb, Radar } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, KebabMenu, Modal, Pager, PrimaryBtn, fmtAgo, inputCls } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, ColResizer, CompanyLinks, PeopleStack, SortLabel, EmptyState, PriorityPill, ScorePill, TableShell, TagInput, dbPost, stickyTd, stickyTh, tdCls, thCls, useColumnWidths, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import { BASE_DUPES, FilterSelect, ViewTabs, METRIC_COLS, MetricCell, MoveModal, retryColumn, addDnc, changeState, itemOf } from "@/components/enterprise/data-building/candidates";
import { FilterSidebar, FilterToggleButton, OptionRow, chipsFor, countActive, serializeFilters, type AccountFilters, type FacetCounts } from "@/components/enterprise/data-building/filter-sidebar";
import { useSideOpen } from "@/components/enterprise/data-building/db-leads";
import { AddAccountsModal, ReplaceModal } from "@/components/enterprise/data-building/tal-modals";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import type { TalPriority } from "@/lib/enterprise/data-building-rules";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { TableLoading } from "@/components/enterprise/table-loading";

type Row = {
  projectId: string; domain: string; name: string; workspace: string; profileId: string; profileName: string; linkedin?: string;
  score: number; confidence: string; status: string; priority: TalPriority; ownerEmail: string; ownerName: string; territory: string; reason?: string;
  stakeholders: number; contactable: number; people: string[]; signals: number; outreach: string;
  lastActivity: string | null; lastActivityText: string; addedAt: string | null;
  industry: string; category: string; location: string; country: string; hq: string; employees: string; revenue: string; tech: string[]; funding: string; missing: string[];
  peoplePreview?: Array<{ name: string; photo?: string }>;
  metrics?: Partial<Record<"category" | "business_type" | "mau" | "store_count" | "funding_stage", string>>;
  extra?: Record<string, string>; fields?: Record<string, string>;
};
type Opt = { value: string; count: number };
type Resp = Base & {
  summary: Summary;
  kpis: { all: number; unassigned: number; noStakeholders: number; high: number; outreach: number; review: number };
  options: { industries: Opt[]; categories: Opt[]; countries: Opt[]; tech: Opt[]; funding: Opt[]; territories: Opt[]; owners: Array<{ email: string; name: string }> };
  total: number; page: number; pages: number; per: number; locked?: boolean; items: Row[];
  facets?: FacetCounts; extraColumns?: Array<{ key: string; label: string }>;
};
type Filters = Record<string, string>;

const COLS: Array<{ key: string; label: string; sort?: string; always?: boolean; numeric?: boolean }> = [
  { key: "company", label: "Company", sort: "name", always: true },
  { key: "profile", label: "Target Profile", sort: "profile" },
  { key: "fit", label: "Fit score", sort: "score", numeric: true },
  { key: "priority", label: "Priority", sort: "priority", numeric: true },
  { key: "owner", label: "Owner", sort: "owner" },
  { key: "industry", label: "Industry", sort: "industry" },
  { key: "employees", label: "Employees", sort: "employees", numeric: true },
  { key: "revenue", label: "Revenue", sort: "revenue", numeric: true },
  ...METRIC_COLS.map((c) => ({ key: c.key, label: c.label, sort: c.key, numeric: c.numeric })),
  { key: "hq", label: "Headquarters", sort: "hq" },
  { key: "country", label: "Country", sort: "country" },
  { key: "territory", label: "Territory", sort: "territory" },
  { key: "stakeholders", label: "People", sort: "stakeholders", numeric: true },
  { key: "contactable", label: "Contactable", sort: "contactable", numeric: true },
  { key: "signals", label: "Signals", sort: "signals", numeric: true },
  { key: "outreach", label: "Outreach", sort: "outreach" },
  { key: "activity", label: "Last activity", sort: "activity", numeric: true },
];

const OUTREACH_DOT: Record<string, string> = {
  Active: "bg-emerald-500", Paused: "bg-amber-500", "Not Started": "bg-slate-300", "Meeting Booked": "bg-violet-500",
};

const PANEL_KEYS = ["missing", "industry", "category", "sizeMin", "sizeMax", "revMin", "revMax", "location", "hq", "tech", "funding", "fitMin", "fitMax", "confidence", "signalsMin", "owner", "territory", "stakeMin", "contactableMin", "outreach", "activityDays", "profile", "priority", "addedDays", "card"];

const split = (v?: string) => String(v || "").split("|").filter(Boolean);
const join = (v: string[]) => v.join("|");

export function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 text-left">
      <SquashSwitch on={on} onChange={onChange} label={label} />
      <button type="button" onClick={() => onChange(!on)} className="text-left"><span className="block text-[13.5px] font-semibold text-slate-800">{label}</span>{sub && <span className="block text-[12px] text-slate-500">{sub}</span>}</button>
    </div>
  );
}

export function Range({ label, min, max, onMin, onMax, steps, fmt }: { label: string; min: string; max: string; onMin: (v: string) => void; onMax: (v: string) => void; steps: number[]; fmt: (n: number) => string }) {
  const sel = (v: string, set: (v: string) => void, ph: string) => (
    <Dropdown variant="tall" value={v} onChange={set} ariaLabel={`${label} ${ph}`} placeholder={ph} searchable={false} options={[{ value: "", label: ph }, ...steps.map((n) => ({ value: String(n), label: fmt(n) }))]} />
  );
  return (
    <div>
      <p className="text-[13px] font-semibold text-slate-600 mb-1.5">{label}</p>
      <div className="flex items-center gap-2">{sel(min, onMin, "Min")}<span className="text-slate-400">–</span>{sel(max, onMax, "Max")}</div>
    </div>
  );
}

const money = (n: number) => (n >= 1e9 ? `$${n / 1e9}B` : n >= 1e6 ? `$${n / 1e6}M` : `$${n / 1e3}K`);
const count = (n: number) => n.toLocaleString();

export function Field2({ label, children }: { label: string; children: ReactNode }) {
  return <div><p className="text-[13px] font-semibold text-slate-600 mb-1.5">{label}</p>{children}</div>;
}

export type FilterOptions = { industries?: Opt[]; categories?: Opt[]; countries?: Opt[]; tech?: Opt[]; funding?: Opt[]; territories?: Opt[]; owners?: Array<{ email: string; name: string }>; missing?: Array<{ value: string; label?: string; count?: number }> };

export function FiltersPanel({ options, profiles, value, onApply, onClose, include = ["profile", "intel", "owner", "stake", "engage", "tal"], subtitle = "Find the right accounts quickly" }: {
  options?: FilterOptions; profiles?: Array<{ id: string; name: string }>; value: Filters; onApply: (f: Filters) => void; onClose: () => void; include?: string[]; subtitle?: string;
}) {
  const [f, setF] = useState<Filters>(value);
  const [sec, setSec] = useState(include[0] || "profile");
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const multi = (k: string, opts: string[], ph: string) => <TagInput value={split(f[k])} onChange={(v) => set(k, join(v))} options={opts} placeholder={ph} addLabel="Filter by" />;
  const pick = (k: string, opts: Array<[string, string]>, ph = "Any") => (
    <Dropdown variant="tall" value={f[k] || ""} onChange={(v) => set(k, v)} ariaLabel={ph} placeholder={ph} options={[{ value: "", label: ph }, ...opts.map(([v, l]) => ({ value: v, label: l }))]} />
  );
  const o = options;
  const SECTIONS: Array<{ key: string; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { key: "profile", label: "Company Profile", icon: Building2 },
    { key: "intel", label: "Harvin Intelligence", icon: Radar },
    { key: "owner", label: "Ownership", icon: Users },
    { key: "stake", label: "People coverage", icon: UserCog },
    { key: "engage", label: "Engagement", icon: Radio },
    { key: "tal", label: "Target List", icon: Target },
    { key: "data", label: "Data quality", icon: ShieldCheck },
  ].filter((x) => include.includes(x.key) && !(DATA_BUILDING_ONLY && x.key === "owner"));
  const applied = PANEL_KEYS.filter((k) => f[k]).length;
  return (
    <Modal title="Filters" subtitle={applied ? `${applied} filter${applied === 1 ? "" : "s"} set` : subtitle} onClose={onClose} width={980}
      footer={<><button type="button" onClick={() => setF(Object.fromEntries(Object.entries(f).filter(([k]) => !PANEL_KEYS.includes(k))))} className="mr-auto text-[13.5px] font-semibold text-[#8B2E3A] hover:underline">Clear all</button>
        <GhostBtn onClick={() => setF(value)}>Reset</GhostBtn><PrimaryBtn onClick={() => onApply(f)}>Apply filters</PrimaryBtn></>}>
      <div className="grid grid-cols-1 @min-[700px]:grid-cols-[220px_minmax(0,1fr)] gap-6">
        <nav className="flex @min-[700px]:flex-col gap-1 overflow-x-auto">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.key} type="button" onClick={() => setSec(s.key)}
                className={cx("flex items-center gap-3 h-11 px-3.5 rounded-xl text-[13.5px] font-semibold whitespace-nowrap text-left", sec === s.key ? "bg-[var(--select-soft)] text-[var(--select)]" : "text-slate-600 hover:bg-slate-50")}>
                <Icon size={17} />{s.label}
              </button>
            );
          })}
        </nav>
        <div className="min-w-0 min-h-[320px]">
          <h4 className="text-[17px] font-bold text-slate-900 mb-4">{SECTIONS.find((s) => s.key === sec)?.label}</h4>
          {sec === "profile" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Industry">{multi("industry", (o?.industries || []).map((x) => x.value), "Select industries")}</Field2>
              <Field2 label="Category">{multi("category", (o?.categories || []).map((x) => x.value), "Select categories")}</Field2>
              <Range label="Company size" min={f.sizeMin || ""} max={f.sizeMax || ""} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={[10, 50, 200, 500, 1000, 2000, 5000, 10000]} fmt={count} />
              <Range label="Annual revenue" min={f.revMin || ""} max={f.revMax || ""} onMin={(v) => set("revMin", v)} onMax={(v) => set("revMax", v)} steps={[1e6, 5e6, 10e6, 50e6, 100e6, 500e6, 1e9]} fmt={money} />
              <Field2 label="Location">{multi("location", (o?.countries || []).map((x) => x.value), "Select countries")}</Field2>
              <Field2 label="Headquarters"><input value={f.hq || ""} onChange={(e) => set("hq", e.target.value)} placeholder="City or state, e.g. Bengaluru" className={cx(inputCls, "h-[52px]")} /></Field2>
              <Field2 label="Technologies used">{multi("tech", (o?.tech || []).map((x) => x.value), "Select technologies")}</Field2>
              <Field2 label="Funding stage">{multi("funding", (o?.funding || []).map((x) => x.value), "Select funding stages")}</Field2>
            </div>
          )}
          {sec === "intel" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Range label="Fit score" min={f.fitMin || ""} max={f.fitMax || ""} onMin={(v) => set("fitMin", v)} onMax={(v) => set("fitMax", v)} steps={[0, 20, 40, 50, 60, 70, 80, 90, 100]} fmt={String} />
              <Field2 label="Confidence">{multi("confidence", ["High", "Medium", "Low"], "Any confidence")}</Field2>
              <Field2 label="Buying signals (at least)">{pick("signalsMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["4", "4+"]])}</Field2>
            </div>
          )}
          {sec === "owner" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Owner">
                <TagInput value={split(f.owner).map((e) => (e === "unassigned" ? "Unassigned" : o?.owners?.find((x) => x.email === e)?.name || e))}
                  onChange={(names) => set("owner", join(names.map((n) => (n === "Unassigned" ? "unassigned" : o?.owners?.find((x) => x.name === n)?.email || "")).filter(Boolean)))}
                  options={["Unassigned", ...(o?.owners || []).map((x) => x.name)]} placeholder="Select owners" />
              </Field2>
              <Field2 label="Territory">{multi("territory", (o?.territories || []).map((x) => x.value), "Select territories")}</Field2>
            </div>
          )}
          {sec === "stake" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="People (at least)">{pick("stakeMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["5", "5+"], ["10", "10+"]])}</Field2>
              <Field2 label="Contactable (at least)">{pick("contactableMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["5", "5+"]])}</Field2>
              <div className="@min-[700px]:col-span-2"><Toggle on={f.card === "nostake"} onChange={(v) => set("card", v ? "nostake" : "")} label="Only companies without people" /></div>
            </div>
          )}
          {sec === "engage" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Outreach">{multi("outreach", ["Active", "Paused", "Not Started", "Meeting Booked"], "Any outreach status")}</Field2>
              <Field2 label="Last activity within">{pick("activityDays", [["1", "24 hours"], ["7", "7 days"], ["14", "14 days"], ["30", "30 days"], ["90", "90 days"]], "Any time")}</Field2>
            </div>
          )}
          {sec === "tal" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Target Profile">
                <TagInput value={split(f.profile).map((id) => profiles?.find((p) => p.id === id)?.name || id)}
                  onChange={(names) => set("profile", join(names.map((n) => profiles?.find((p) => p.name === n)?.id || "").filter(Boolean)))}
                  options={(profiles || []).map((p) => p.name)} placeholder="Select profiles" />
              </Field2>
              <Field2 label="Priority">{multi("priority", ["high", "medium", "low"], "Any priority")}</Field2>
              <Field2 label="Added to Target List within">{pick("addedDays", [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]], "Any time")}</Field2>
            </div>
          )}
          {sec === "data" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Data completeness">{pick("missing", [["none", "Complete data"], ["any", "Has gaps"], ...((o?.missing || []).map((m) => [m.value, `Missing ${m.label || m.value}`] as [string, string]))])}</Field2>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function AssignModal({ ctx, rows, owners, onClose, onDone }: { ctx: Ctx; rows: Row[]; owners: Array<{ email: string; name: string }>; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"one" | "distribute">("one");
  const [sdr, setSdr] = useState(owners[0]?.email || "");
  const [strategy, setStrategy] = useState<"even" | "balance">("even");
  const [team, setTeam] = useState<string[]>(owners.map((o) => o.email));
  const [stake, setStake] = useState(true);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setErr("");
    if (mode === "one" && !sdr) { setErr("Select an SDR."); return; }
    if (mode === "distribute" && team.length === 0) { setErr("Select at least one SDR."); return; }
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "assign", mode, sdr, sdrs: team, strategy, stakeholders: stake, notify, items: rows.map(itemOf) });
    setBusy(false);
    if (!r.ok) { setErr(String(r.json.error || "Couldn't assign these companies. Try again.")); return; }
    ctx.say(true, String(r.json.message || "Assigned."));
    onDone();
  }
  return (
    <Modal title={`Assign ${rows.length.toLocaleString()} compan${rows.length === 1 ? "y" : "ies"}`} subtitle={`${rows.length.toLocaleString()} selected`} onClose={onClose} width={620}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={go}>Assign companies</PrimaryBtn></>}>
      {owners.length === 0 ? <p className="text-[13.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">Your team has no SDRs yet. Add them from Team Settings first.</p> : (
        <div className="space-y-5">
          <p className="text-[14px] font-bold text-slate-900">Assignment options</p>
          <div className="grid grid-cols-1 @min-[480px]:grid-cols-[minmax(0,1fr)_240px] gap-x-5 gap-y-4 items-center">
            <label className="flex items-center gap-3 cursor-pointer"><input type="radio" checked={mode === "one"} onChange={() => setMode("one")} className="w-5 h-5 accent-[var(--select)]" /><span className="text-[14px] font-semibold text-slate-800">Assign all to one SDR</span></label>
            <Dropdown value={sdr} onChange={setSdr} disabled={mode !== "one"} ariaLabel="Select SDR" className="rounded-xl" options={[...owners.map((o) => ({ value: o.email, label: o.name })), { value: "unassigned", label: "Unassigned" }]} />
            <label className="flex items-start gap-3 cursor-pointer"><input type="radio" checked={mode === "distribute"} onChange={() => setMode("distribute")} className="w-5 h-5 mt-0.5 accent-[var(--select)]" />
              <span><span className="block text-[14px] font-semibold text-slate-800">Distribute across team</span><span className="block text-[12.5px] text-slate-500">Split companies across your SDRs</span></span></label>
            <Dropdown value={strategy} onChange={(v) => setStrategy(v as "even" | "balance")} disabled={mode !== "distribute"} ariaLabel="Distribution" className="rounded-xl" options={[{ value: "even", label: "Evenly" }, { value: "balance", label: "Balance by current load" }]} />
          </div>
          {mode === "distribute" && (
            <div className="flex flex-wrap gap-2">
              {owners.map((o) => {
                const on = team.includes(o.email);
                return <button key={o.email} type="button" onClick={() => setTeam((t) => (on ? t.filter((x) => x !== o.email) : [...t, o.email]))}
                  className={cx("inline-flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-full border text-[13px] font-semibold", on ? "border-[#E9C3C8] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-500")}>
                  <Avatar name={o.name} size={24} />{o.name}</button>;
              })}
            </div>
          )}
          <div className="space-y-3 pt-1">
            <Toggle on={stake} onChange={setStake} label="Reassign their people too" sub="People at these companies move to the new owner" />
            <Toggle on={notify} onChange={setNotify} label="Notify SDRs about the assignment" sub="Each SDR is notified of their new assignments" />
          </div>
          {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
        </div>
      )}
    </Modal>
  );
}

function ExportModal({ ctx, total, filtered, selected, filters, onClose }: { ctx: Ctx; total: number; filtered: number; selected: Row[]; filters: Filters; onClose: () => void }) {
  const [scope, setScope] = useState<"all" | "filtered" | "selected">(selected.length ? "selected" : "filtered");
  const [withPeople, setWithPeople] = useState(true);
  const [format, setFormat] = useState<"csv" | "xlsx">("xlsx");
  const [busy, setBusy] = useState(false);
  const creditExport = useCreditExport(ctx.actor, ctx.say);
  async function go() {
    setBusy(true);
    const ok = await creditExport.run((partial) => fetch("/api/data-building", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: ctx.actor, action: "export", scope, filters, include: { stakeholders: withPeople }, format, items: selected.map(itemOf), partial }),
    }), format === "xlsx" ? "active-tal.xlsx" : "active-tal.csv");
    setBusy(false);
    if (ok) onClose();
  }
  const cost = scope === "all" ? total : scope === "filtered" ? filtered : selected.length;
  const radio = (v: typeof scope, label: string, disabled = false) => (
    <label className={cx("flex items-center gap-3 text-[14px] cursor-pointer", disabled ? "text-slate-300" : "text-slate-700")}>
      <input type="radio" disabled={disabled} checked={scope === v} onChange={() => setScope(v)} className="w-[18px] h-[18px] accent-[var(--select)]" />{label}
    </label>
  );
  return (
    <>
    {creditExport.modal}
    <Modal title="Export companies" onClose={onClose} width={760}
      footer={<><span className="mr-auto text-[12.5px] font-semibold text-[#8B2E3A]">{withPeople ? "1 credit per account · 1 per lead without an email or phone" : `Up to ${cost.toLocaleString()} credit${cost === 1 ? "" : "s"} · 1 per account`}</span><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={go}>Export</PrimaryBtn></>}>
      <div className="grid grid-cols-1 @min-[600px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6">
        <div className="space-y-5">
          <div className="space-y-2.5">
            <p className="text-[14px] font-bold text-slate-900">Export options</p>
            {radio("all", `All Target List (${total.toLocaleString()} accounts)`)}
            {radio("filtered", `Current filtered view (${filtered.toLocaleString()} accounts)`)}
            {radio("selected", `Selected accounts (${selected.length.toLocaleString()} accounts)`, selected.length === 0)}
          </div>
          <div>
            <p className="text-[14px] font-bold text-slate-900 mb-2.5">Included in export</p>
            <p className="text-[13px] text-slate-600">All available columns for these accounts: company details, enriched fields, Target Profile, fit and priority, signals, territory, engagement and your uploaded fields.</p>
          </div>
        </div>
        <div className="space-y-5 @min-[600px]:border-l @min-[600px]:border-slate-100 @min-[600px]:pl-6">
          <div className="space-y-2.5">
            <p className="text-[14px] font-bold text-slate-900">Export structure</p>
            <label className="flex items-center gap-2.5 text-[13.5px] text-slate-700 cursor-pointer">
              <Checkbox label="Include people" checked={withPeople} onChange={() => setWithPeople((v) => !v)} />Include people
            </label>
            <p className="text-[12px] text-slate-500">Including people exports one row per person, with all person fields (name, title, email, phone, LinkedIn and profile details) alongside the account columns. Leads with a revealed email or phone, and leads exported before, are free.</p>
          </div>
          <div>
            <p className="text-[14px] font-bold text-slate-900 mb-2.5">Format</p>
            <div className="flex gap-6">
              {(["csv", "xlsx"] as const).map((f) => (
                <label key={f} className="flex items-center gap-2.5 text-[14px] text-slate-700 cursor-pointer"><input type="radio" checked={format === f} onChange={() => setFormat(f)} className="w-[18px] h-[18px] accent-[var(--select)]" />{f.toUpperCase()}</label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Modal>
    </>
  );
}

export default function ActiveTal({ ctx }: { ctx: Ctx }) {
  const params = useSearchParams();
  const companyCtx = useCompanyContext(ctx.actor);
  const signalsOn = !companyCtx.data || (companyCtx.plan.features || []).includes("signals");
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [filters, setFilters] = useState<Filters>(() => ({ ...(params.get("card") ? { card: params.get("card") || "" } : {}), ...(params.get("mine") ? { owner: ctx.actor.toLowerCase() } : {}) }));
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [modal, setModal] = useState<"" | "add" | "replace" | "move" | "filters" | "assign" | "export">("");
  const [target, setTarget] = useState<Row[]>([]);
  const [af, setAf] = useState<AccountFilters>({});
  const [sideOpen, setSideOpen] = useSideOpen();

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const fParam = serializeFilters(af);
  const chips = chipsFor(af);
  const query = { view: "tal", q: debQ, sort, page, per, ...filters, f: fParam };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const rows = data?.items || [];
  const k = data?.kpis;
  const key = (r: Row) => `${r.projectId}|${r.domain}`;
  const firstOf = async (): Promise<Row[] | null> => {
    const sp = new URLSearchParams({ actor: ctx.actor, all: "1" });
    for (const [k2, v] of Object.entries(query)) if (v !== "" && v != null && k2 !== "page" && k2 !== "per") sp.set(k2, String(v));
    const j = await fetch(`/api/data-building?${sp.toString()}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { items?: Row[] } | null;
    return j?.items || null;
  };
  const selected = Array.from(checked.values());
  const head = !!data?.head && !DATA_BUILDING_ONLY;
  const extraCols = (data?.extraColumns || []).filter((c) => !BASE_DUPES.has(c.key)).map((c) => ({ key: `x:${c.key}`, label: c.label }));
  const shown: Array<{ key: string; label: string; sort?: string; numeric?: boolean }> = [...COLS.slice(0, COLS.findIndex((c) => c.key === "stakeholders")), ...extraCols, ...COLS.slice(COLS.findIndex((c) => c.key === "stakeholders"))]
    .filter((c) => !(DATA_BUILDING_ONLY && c.key === "owner"));
  const cw = useColumnWidths("tal-companies");
  const anyFilter = !!(debQ || fParam || Object.values(filters).some(Boolean));
  const sortBy = (next: string) => { setSort(next); setPage(1); };
  const setF = (k2: string, v: string) => { setFilters((f) => { const n = { ...f }; if (v) n[k2] = v; else delete n[k2]; return n; }); setPage(1); };
  const pick = (k2: string, v: string, label = v) => <OptionRow key={v} label={label} on={split(filters[k2]).includes(v)} onToggle={() => { const cur = split(filters[k2]); setF(k2, join(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v])); }} />;
  const multi = (id: string, title: string, k2: string, opts: Array<{ value: string; label?: string }>) => ({
    id, title, count: split(filters[k2]).length, onClear: () => setF(k2, ""),
    body: <div className="-mx-1 px-1 max-h-64 overflow-y-auto">{opts.length ? opts.map((o) => pick(k2, o.value, o.label)) : <p className="px-2 py-1.5 text-[12.5px] text-slate-400">No values yet</p>}</div>,
  });
  const extraSections = [
    multi("profile", "Target Profile", "profile", (data?.profileOptions || []).map((p) => ({ value: p.id, label: p.name }))),
    multi("territory", "Territory", "territory", (data?.options.territories || []).map((t) => ({ value: t.value }))),
    multi("priority", "Priority", "priority", [{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]),
    { id: "outreach", title: "Outreach", count: split(filters.outreach).length, onClear: () => setF("outreach", ""), body: <div className="-mx-1 px-1">{["Active", "Meeting Booked", "Paused", "Not Started"].map((v) => pick("outreach", v))}</div> },
    { id: "stake", title: "People at company", count: filters.stakeMin ? 1 : 0, onClear: () => setF("stakeMin", ""), body: <div className="-mx-1 px-1">{["1", "3", "5"].map((n) => <OptionRow key={n} label={`${n}+ people`} on={filters.stakeMin === n} onToggle={() => setF("stakeMin", filters.stakeMin === n ? "" : n)} />)}</div> },
    { id: "contactable", title: "Contactable people", count: filters.contactableMin ? 1 : 0, onClear: () => setF("contactableMin", ""), body: <div className="-mx-1 px-1">{["1", "3", "5"].map((n) => <OptionRow key={n} label={`${n}+ with email or phone`} on={filters.contactableMin === n} onToggle={() => setF("contactableMin", filters.contactableMin === n ? "" : n)} />)}</div> },
    ...(signalsOn ? [{ id: "signals", title: "Signals", count: filters.signalsMin ? 1 : 0, onClear: () => setF("signalsMin", ""), body: <div className="-mx-1 px-1"><OptionRow label="Has intent signals" on={filters.signalsMin === "1"} onToggle={() => setF("signalsMin", filters.signalsMin === "1" ? "" : "1")} /></div> }] : []),
  ];
  const sideCount = countActive(af) + extraSections.reduce((n, e) => n + e.count, 0);


  async function setPrio(list: Row[], p: TalPriority) {
    const r = await dbPost(ctx.actor, { action: "priority", priority: p, items: list.map(itemOf) });
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) ctx.refresh();
  }
  const remove = async (list: Row[]) => { if (await changeState(ctx, list, "candidate")) setChecked(new Map()); };

  const fitOpts = [{ value: "80-100", label: "80 – 100" }, { value: "60-79", label: "60 – 79" }, { value: "0-59", label: "Below 60" }];
  const fitVal = filters.fitMin || filters.fitMax ? `${filters.fitMin || 0}-${filters.fitMax || 100}` : "";
  const ownerOpts = useMemo(() => [{ value: "unassigned", label: "Unassigned" }, ...(data?.options.owners || []).map((o) => ({ value: o.email, label: o.name }))], [data]);

  type Card = "" | "unassigned" | "nostake" | "high" | "outreach";
  const cardTabs: Array<{ key: Card; label: string; count?: number }> = [
    { key: "", label: "All companies", count: k?.all },
    ...(DATA_BUILDING_ONLY ? [] : [{ key: "unassigned" as Card, label: "Unassigned", count: k?.unassigned }]),
    { key: "nostake", label: "Without people", count: k?.noStakeholders },
    { key: "high", label: "High priority", count: k?.high },
    { key: "outreach", label: "In outreach", count: k?.outreach },
  ];
  const cardVal = (cardTabs.some((t) => t.key === filters.card) ? filters.card : "") as Card;

  const headerActions = (
    <>
      <Btn onClick={() => setModal("export")} icon={<Download size={14} />} size="sm" title="1 credit per account · 1 credit per lead without an email or phone">Export</Btn>
      <Btn variant="primary" onClick={() => setModal("add")} icon={<Plus size={14} />} size="sm">Add companies</Btn>
      <KebabMenu width={230} trigger={<span className="grid place-items-center w-8 h-8 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"><MoreHorizontal size={16} /></span>} items={[
        { label: "Assign companies", icon: UserCog, hidden: !head, onClick: () => { if (selected.length === 0) { ctx.say(false, "Select accounts to assign."); return; } setTarget(selected); setModal("assign"); } },
        { label: "Replace companies", icon: Repeat, onClick: () => { if (selected.length === 0) { ctx.say(false, "Select accounts to replace."); return; } setTarget(selected); setModal("replace"); } },
        { label: "Upload file", icon: Plus, onClick: ctx.openUpload },
      ]} />
    </>
  );

  const cell = (c: string, r: Row): ReactNode => {
    switch (c) {
      case "company": return (
        <span className="flex items-center gap-2.5 min-w-0">
          <Logo domain={r.domain} name={r.name} size={28} rounded="rounded-md" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5"><span className="font-medium text-slate-900 truncate max-w-[200px]">{r.name}</span><CompanyLinks linkedin={r.linkedin} domain={r.domain} name={r.name} /></span>
            <span className="block text-[12px] text-slate-500 truncate max-w-[220px]">{r.domain}</span>
          </span>
        </span>
      );
      case "profile": return <span className="block truncate max-w-[160px] text-slate-600">{r.profileName || <span className="text-slate-400">Added manually</span>}</span>;
      case "fit": return <ScorePill n={r.score} reason={r.reason || ""} />;
      case "priority": return <span onClick={(e) => e.stopPropagation()}><KebabMenu width={150} trigger={<PriorityPill p={r.priority} />} items={(["high", "medium", "low"] as TalPriority[]).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), icon: Flag, onClick: () => setPrio([r], p) }))} /></span>;
      case "owner": return r.ownerName ? <span className="flex items-center gap-2 min-w-0"><Avatar name={r.ownerName} size={22} /><span className="truncate max-w-[120px]">{r.ownerName}</span></span>
        : <span className="text-slate-400">Unassigned</span>;
      case "hq": return r.hq || r.location ? <span className="block truncate max-w-[200px] text-slate-600" title={r.hq || r.location}>{r.hq || r.location}</span> : <span className="text-[12.5px] text-slate-400">Not available</span>;
      case "country": return <span className="whitespace-nowrap text-slate-600">{r.country || "Not available"}</span>;
      case "territory": return <span className="whitespace-nowrap text-slate-600">{r.territory || "Not available"}</span>;
      case "industry": return <MetricCell value={r.industry || r.category} />;
      case "employees": return <MetricCell value={r.employees} numeric />;
      case "revenue": return <MetricCell value={r.revenue} numeric retry={retryColumn(ctx, r, "annual_revenue")} />;
      case "stakeholders": return <PeopleStack people={r.peoplePreview || r.people.map((name) => ({ name }))} total={r.stakeholders} onOpen={() => ctx.openAccount(r)} />;
      case "contactable": return (
        <span className="inline-flex items-center gap-2 tabular-nums">
          <span className={cx("w-1.5 h-1.5 rounded-full", r.contactable >= 3 ? "bg-emerald-500" : r.contactable > 0 ? "bg-amber-500" : "bg-rose-500")} />
          <span className="font-medium text-slate-800">{r.contactable}</span>
        </span>
      );
      case "signals": return (
        <span className="inline-flex items-center gap-1.5">
          {r.signals > 0 && <span title="Intent signals" className="font-medium text-slate-800 tabular-nums">{r.signals}</span>}
          <RevealSignalsCell domain={r.domain} name={r.name} />
        </span>
      );
      case "outreach": return <span className="inline-flex items-center gap-2 whitespace-nowrap text-slate-700"><span className={cx("w-1.5 h-1.5 rounded-full", OUTREACH_DOT[r.outreach] || "bg-slate-300")} />{r.outreach}</span>;
      case "activity": return <span className="whitespace-nowrap text-slate-500" title={r.lastActivityText}>{r.lastActivity ? fmtAgo(r.lastActivity) : "Not available"}</span>;
    }
    if (c.startsWith("x:")) {
      const v = r.extra?.[c.slice(2)] || r.fields?.[c.slice(2)] || "";
      return v ? <span className="block truncate max-w-[260px]" title={v}>{v}</span> : <span className="text-[12.5px] text-slate-400">Not available</span>;
    }
    const metric = METRIC_COLS.find((m) => m.key === c);
    if (metric) return <MetricCell value={r.metrics?.[metric.field]} numeric={metric.numeric} retry={retryColumn(ctx, r, metric.field)} />;
    return null;
  };

  return (
    <div>
      {error && <p className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      {filters.card === "review" && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-800">
          <span className="flex-1">Showing Target List companies that no longer meet your Target Profile or are missing key data.</span>
          <button type="button" onClick={() => setF("card", "")} className="font-medium underline underline-offset-2">Show all</button>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-start gap-4">
      {sideOpen && (
        <FilterSidebar value={af} onChange={(next) => { setAf(next); setPage(1); }} facets={data?.facets} loading={loading} onClose={() => setSideOpen(false)} defaultOpen={["industry"]}
          sections={["name", "industry", "location", "size", "revenue", "mau", "funding", "stores", "category", "businessModel", "tech"]} extra={extraSections} />
      )}
      <section className="flex-1 min-w-0 bg-white rounded-lg border border-slate-200">
        <ViewTabs value={cardVal} onChange={(v) => setF("card", v)} tabs={cardTabs} />
        {selected.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 bg-slate-50 min-h-[53px]">
            <span className="text-[13px] font-semibold text-slate-900 mr-2 tabular-nums">{selected.length.toLocaleString()} selected</span>
            {head && <Btn variant="primary" onClick={() => { setTarget(selected); setModal("assign"); }} icon={<UserCog size={14} />} size="sm">Assign</Btn>}
            <KebabMenu width={150} trigger={<span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 bg-white text-[12.5px] font-medium text-slate-700 hover:bg-slate-50"><Flag size={13} />Priority</span>}
              items={(["high", "medium", "low"] as TalPriority[]).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), icon: Flag, onClick: () => setPrio(selected, p) }))} />
            <WatchlistButton actor={ctx.actor} rows={selected} onDone={(text) => { setChecked(new Map()); ctx.say(true, text); }} />
            <Btn onClick={() => { setTarget(selected); setModal("move"); }} icon={<Shuffle size={14} />} size="sm">Move to Target Profile</Btn>
            <Btn onClick={() => { setTarget(selected); setModal("replace"); }} icon={<Repeat size={14} />} size="sm">Replace</Btn>
            <Btn onClick={() => setModal("export")} icon={<Download size={14} />} size="sm" title="1 credit per account · 1 credit per lead without an email or phone">Export</Btn>
            <Btn variant="danger" onClick={() => remove(selected)} icon={<UserMinus size={14} />} size="sm">Remove from Target List</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800"><X size={14} />Clear selection</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-slate-200 min-h-[53px]">
            <FilterToggleButton count={sideCount} open={sideOpen} onClick={() => setSideOpen((o) => !o)} />
            <label className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 bg-white flex-1 min-w-[140px] max-w-[260px] focus-within:border-slate-400">
              <Search size={15} className="text-slate-400 shrink-0" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className="flex-1 min-w-0 text-[13px] bg-transparent focus:outline-none" />
              {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>}
            </label>
            {!DATA_BUILDING_ONLY && <FilterSelect label="Owner" value={split(filters.owner).length === 1 ? filters.owner : ""} onChange={(v) => setF("owner", v)} allLabel="Anyone" options={ownerOpts} width={160} />}
            <FilterSelect label="Fit" value={fitOpts.some((o) => o.value === fitVal) ? fitVal : ""} allLabel="Any" width={120}
              onChange={(v) => { const [a, b] = v ? v.split("-") : ["", ""]; setFilters((f) => { const n = { ...f }; if (a) { n.fitMin = a; n.fitMax = b; } else { delete n.fitMin; delete n.fitMax; } return n; }); setPage(1); }}
              options={fitOpts} />
            {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setFilters({}); setAf({}); setPage(1); }} className="h-8 px-2 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear</button>}
            <div className="ml-auto flex items-center gap-1.5">
              {headerActions}
            </div>
          </div>
        )}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-200">
            {chips.map((ch) => (
              <span key={ch.id} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-md bg-slate-100 text-[12.5px] font-medium text-slate-800">
                {ch.label}
                <button type="button" onClick={() => { setAf(ch.remove()); setPage(1); }} aria-label={`Remove ${ch.label}`} className="w-5 h-5 grid place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"><X size={12} /></button>
              </span>
            ))}
            <button type="button" onClick={() => { setAf({}); setPage(1); }} className="ml-1 text-[12.5px] font-medium text-slate-500 hover:text-slate-900">Clear all</button>
          </div>
        )}

        {data && k?.all === 0 ? (
          <EmptyState icon={<Target size={26} />} title="Your Target List is empty"
            body="Add the companies you want your team to work on. Choose top matches from recommendations, search your database or upload a file."
            action={<><Btn variant="primary" size="sm" onClick={() => ctx.go("candidates", { status: "relevant" })}>Review recommendations</Btn><Btn size="sm" onClick={() => setModal("add")} icon={<Plus size={14} />}>Add companies</Btn></>} />
        ) : (
          <TableShell>
            <table className="w-full" style={{ minWidth: 260 + shown.length * 110 }}>
              <thead>
                <tr>
                  <th className={stickyTh(0)}><SelectBox noun="companies" rows={rows} total={data?.total || 0} max={5000} load={firstOf} isPicked={(r) => checked.has(key(r))} count={checked.size}
                    onPick={(list, replace) => setChecked((m) => { const n = new Map(replace ? [] : m); for (const r of list) n.set(key(r), r); return n; })} onClear={() => setChecked(new Map())} /></th>
                  {shown.map((c) => (
                    <th key={c.key} className={c.key === "company" ? stickyTh(1) : thCls} style={cw.colStyle(c.key)}>
                      {c.sort ? <SortLabel label={c.label} sortKey={c.sort} sort={sort} onSort={sortBy} numeric={c.numeric} /> : c.label}
                      <ColResizer {...cw.handle(c.key)} />
                    </th>
                  ))}
                  <th className={cx(thCls, "w-14 text-center")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data && <tr><td colSpan={shown.length + 2} className="p-0"><TableLoading rows={7} label="Loading companies" /></td></tr>}
                {data && rows.length === 0 && <tr><td colSpan={shown.length + 2} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No Target List companies match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("group cursor-pointer transition-colors", on ? "bg-[#FCF6F7]" : "hover:bg-slate-50")}>
                      <td className={stickyTd(0, on)}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      {shown.map((c) => <td key={c.key} className={c.key === "company" ? stickyTd(1, on) : tdCls} style={cw.colStyle(c.key)}>{cell(c.key, r)}</td>)}
                      <td className={cx(tdCls, "text-center")} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View company", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Assign", icon: UserCog, hidden: !head, onClick: () => { setTarget([r]); setModal("assign"); } },
                          { label: "Move to Target Profile", icon: Shuffle, onClick: () => { setTarget([r]); setModal("move"); } },
                          { label: "Replace", icon: Repeat, onClick: () => { setTarget([r]); setModal("replace"); } },
                          { label: "Remove from Target List", icon: UserMinus, onClick: () => remove([r]) },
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

      {modal === "assign" && <AssignModal ctx={ctx} rows={target} owners={data?.options.owners || []} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
      {modal === "export" && <ExportModal ctx={ctx} total={k?.all || 0} filtered={data?.total || 0} selected={selected} filters={{ ...filters, q: debQ, sort }} onClose={() => setModal("")} />}
      {modal === "add" && <AddAccountsModal ctx={ctx} base={data} onClose={() => setModal("")} />}
      {modal === "replace" && <ReplaceModal ctx={ctx} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
      {modal === "move" && <MoveModal ctx={ctx} profiles={data?.profileOptions || []} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
