"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import {
  Bookmark, Building2, ChevronDown, Columns3, Download, Eye, Flag, MoreHorizontal, MoreVertical, Plus, Radio, Repeat, Search, ShieldBan, Shuffle,
  SlidersHorizontal, Sparkles, Target, Trash2, UserCog, UserMinus, Users, X,
} from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { GhostBtn, KebabMenu, Modal, Pager, PrimaryBtn, fmtAgo, inputCls } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, EmptyState, PriorityPill, ScorePill, TableShell, TagInput, dbPost, tdCls, thCls, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import { MoveModal, addDnc, changeState, itemOf } from "@/components/enterprise/data-building/candidates";
import { AddAccountsModal, ReplaceModal } from "@/components/enterprise/data-building/tal-modals";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { TalPriority } from "@/lib/enterprise/data-building-rules";

type Row = {
  projectId: string; domain: string; name: string; workspace: string; profileId: string; profileName: string;
  score: number; confidence: string; status: string; priority: TalPriority; ownerEmail: string; ownerName: string; territory: string;
  stakeholders: number; contactable: number; people: string[]; signals: number; outreach: string;
  lastActivity: string | null; lastActivityText: string; addedAt: string | null;
  industry: string; category: string; location: string; country: string; hq: string; employees: string; revenue: string; tech: string[]; funding: string; missing: string[];
};
type Opt = { value: string; count: number };
type Resp = Base & {
  summary: Summary;
  kpis: { all: number; unassigned: number; noStakeholders: number; high: number; outreach: number; review: number };
  options: { industries: Opt[]; categories: Opt[]; countries: Opt[]; tech: Opt[]; funding: Opt[]; territories: Opt[]; owners: Array<{ email: string; name: string }> };
  total: number; page: number; pages: number; per: number; items: Row[];
};
type Filters = Record<string, string>;

const COLS: Array<{ key: string; label: string; sort?: string; always?: boolean }> = [
  { key: "company", label: "Company", sort: "name", always: true },
  { key: "profile", label: "ICP Profile" },
  { key: "fit", label: "Fit Score", sort: "score" },
  { key: "priority", label: "Priority", sort: "priority" },
  { key: "owner", label: "Owner", sort: "owner" },
  { key: "territory", label: "Territory" },
  { key: "stakeholders", label: "Stakeholders", sort: "stakeholders" },
  { key: "contactable", label: "Contactable", sort: "contactable" },
  { key: "signals", label: "Signals", sort: "signals" },
  { key: "outreach", label: "Outreach" },
  { key: "activity", label: "Last Activity", sort: "activity" },
];

const OUTREACH_CLS: Record<string, string> = {
  Active: "bg-emerald-50 text-emerald-700", Paused: "bg-rose-50 text-rose-600", "Not Started": "bg-rose-50 text-rose-600", "Meeting Booked": "bg-violet-50 text-violet-700",
};

const PANEL_KEYS = ["industry", "category", "sizeMin", "sizeMax", "revMin", "revMax", "location", "hq", "tech", "funding", "fitMin", "fitMax", "confidence", "signalsMin", "owner", "territory", "stakeMin", "contactableMin", "outreach", "activityDays", "profile", "priority", "addedDays", "card"];
const QUICK_KEYS = ["profile", "owner", "territory", "priority", "card", "fitMin", "fitMax"];

const split = (v?: string) => String(v || "").split("|").filter(Boolean);
const join = (v: string[]) => v.join("|");

function Dropdown({ label, value, options, onChange, width = 180 }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void; width?: number }) {
  return (
    <span className="relative inline-block shrink-0">
      <select value={value} onChange={(e) => onChange(e.target.value)} style={{ width }} aria-label={label}
        className={cx("appearance-none h-11 pl-3.5 pr-9 rounded-xl border bg-white text-[13.5px] font-semibold focus:outline-none focus:border-[#C94C1E] truncate",
          value ? "border-[#F3C3AE] text-slate-900" : "border-slate-200 text-slate-700")}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </span>
  );
}

function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex items-center gap-3 text-left">
      <span className={cx("relative w-11 h-6 rounded-full transition-colors shrink-0", on ? "bg-[#C94C1E]" : "bg-slate-300")}>
        <span className={cx("absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
      </span>
      <span><span className="block text-[13.5px] font-semibold text-slate-800">{label}</span>{sub && <span className="block text-[12px] text-slate-500">{sub}</span>}</span>
    </button>
  );
}

function Range({ label, min, max, onMin, onMax, steps, fmt }: { label: string; min: string; max: string; onMin: (v: string) => void; onMax: (v: string) => void; steps: number[]; fmt: (n: number) => string }) {
  const sel = (v: string, set: (v: string) => void, ph: string) => (
    <select value={v} onChange={(e) => set(e.target.value)} className={cx(inputCls, "h-[52px]")} aria-label={`${label} ${ph}`}>
      <option value="">{ph}</option>
      {steps.map((n) => <option key={n} value={n}>{fmt(n)}</option>)}
    </select>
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

function Field2({ label, children }: { label: string; children: ReactNode }) {
  return <div><p className="text-[13px] font-semibold text-slate-600 mb-1.5">{label}</p>{children}</div>;
}

function FiltersPanel({ data, value, onApply, onClose }: { data: Resp | null; value: Filters; onApply: (f: Filters) => void; onClose: () => void }) {
  const [f, setF] = useState<Filters>(value);
  const [sec, setSec] = useState("profile");
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const multi = (k: string, opts: string[], ph: string) => <TagInput value={split(f[k])} onChange={(v) => set(k, join(v))} options={opts} placeholder={ph} addLabel="Filter by" />;
  const pick = (k: string, opts: Array<[string, string]>, ph = "Any") => (
    <select value={f[k] || ""} onChange={(e) => set(k, e.target.value)} className={cx(inputCls, "h-[52px]")}><option value="">{ph}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );
  const o = data?.options;
  const SECTIONS: Array<{ key: string; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { key: "profile", label: "Account Profile", icon: Building2 },
    { key: "intel", label: "Harvin Intelligence", icon: Sparkles },
    { key: "owner", label: "Ownership", icon: Users },
    { key: "stake", label: "Stakeholder Coverage", icon: UserCog },
    { key: "engage", label: "Engagement", icon: Radio },
    { key: "tal", label: "TAL", icon: Target },
  ];
  const applied = PANEL_KEYS.filter((k) => f[k]).length;
  return (
    <Modal title="Filters" subtitle={applied ? `${applied} filter${applied === 1 ? "" : "s"} set` : "Find the right accounts quickly"} onClose={onClose} width={980}
      footer={<><button type="button" onClick={() => setF(Object.fromEntries(Object.entries(f).filter(([k]) => !PANEL_KEYS.includes(k))))} className="mr-auto text-[13.5px] font-semibold text-[#C94C1E] hover:underline">Clear All</button>
        <GhostBtn onClick={() => setF(value)}>Reset</GhostBtn><PrimaryBtn onClick={() => onApply(f)}>Apply Filters</PrimaryBtn></>}>
      <div className="grid grid-cols-1 @min-[700px]:grid-cols-[220px_minmax(0,1fr)] gap-6">
        <nav className="flex @min-[700px]:flex-col gap-1 overflow-x-auto">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.key} type="button" onClick={() => setSec(s.key)}
                className={cx("flex items-center gap-3 h-11 px-3.5 rounded-xl text-[13.5px] font-semibold whitespace-nowrap text-left", sec === s.key ? "bg-[#FEF3EE] text-[#C94C1E]" : "text-slate-600 hover:bg-slate-50")}>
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
              <Range label="Company Size" min={f.sizeMin || ""} max={f.sizeMax || ""} onMin={(v) => set("sizeMin", v)} onMax={(v) => set("sizeMax", v)} steps={[10, 50, 200, 500, 1000, 2000, 5000, 10000]} fmt={count} />
              <Range label="Annual Revenue" min={f.revMin || ""} max={f.revMax || ""} onMin={(v) => set("revMin", v)} onMax={(v) => set("revMax", v)} steps={[1e6, 5e6, 10e6, 50e6, 100e6, 500e6, 1e9]} fmt={money} />
              <Field2 label="Location">{multi("location", (o?.countries || []).map((x) => x.value), "Select countries")}</Field2>
              <Field2 label="Headquarters"><input value={f.hq || ""} onChange={(e) => set("hq", e.target.value)} placeholder="City or state, e.g. Bengaluru" className={cx(inputCls, "h-[52px]")} /></Field2>
              <Field2 label="Technology (Uses)">{multi("tech", (o?.tech || []).map((x) => x.value), "Select technologies")}</Field2>
              <Field2 label="Funding Stage">{multi("funding", (o?.funding || []).map((x) => x.value), "Select funding stage")}</Field2>
            </div>
          )}
          {sec === "intel" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Range label="Fit Score" min={f.fitMin || ""} max={f.fitMax || ""} onMin={(v) => set("fitMin", v)} onMax={(v) => set("fitMax", v)} steps={[0, 20, 40, 50, 60, 70, 80, 90, 100]} fmt={String} />
              <Field2 label="Confidence">{multi("confidence", ["High", "Medium", "Low"], "Any confidence")}</Field2>
              <Field2 label="Buying signals (at least)">{pick("signalsMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["4", "4+"]])}</Field2>
            </div>
          )}
          {sec === "owner" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Owner">
                <TagInput value={split(f.owner).map((e) => (e === "unassigned" ? "Unassigned" : o?.owners.find((x) => x.email === e)?.name || e))}
                  onChange={(names) => set("owner", join(names.map((n) => (n === "Unassigned" ? "unassigned" : o?.owners.find((x) => x.name === n)?.email || "")).filter(Boolean)))}
                  options={["Unassigned", ...(o?.owners || []).map((x) => x.name)]} placeholder="Select owners" />
              </Field2>
              <Field2 label="Territory">{multi("territory", (o?.territories || []).map((x) => x.value), "Select territories")}</Field2>
            </div>
          )}
          {sec === "stake" && (
            <div className="grid grid-cols-1 @min-[700px]:grid-cols-2 gap-5">
              <Field2 label="Stakeholders (at least)">{pick("stakeMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["5", "5+"], ["10", "10+"]])}</Field2>
              <Field2 label="Contactable (at least)">{pick("contactableMin", [["1", "1+"], ["2", "2+"], ["3", "3+"], ["5", "5+"]])}</Field2>
              <div className="@min-[700px]:col-span-2"><Toggle on={f.card === "nostake"} onChange={(v) => set("card", v ? "nostake" : "")} label="Only accounts without stakeholders" /></div>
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
              <Field2 label="ICP Profile">
                <TagInput value={split(f.profile).map((id) => data?.profileOptions.find((p) => p.id === id)?.name || id)}
                  onChange={(names) => set("profile", join(names.map((n) => data?.profileOptions.find((p) => p.name === n)?.id || "").filter(Boolean)))}
                  options={(data?.profileOptions || []).map((p) => p.name)} placeholder="Select profiles" />
              </Field2>
              <Field2 label="Priority">{multi("priority", ["high", "medium", "low"], "Any priority")}</Field2>
              <Field2 label="Added to TAL within">{pick("addedDays", [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]], "Any time")}</Field2>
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
    if (mode === "one" && !sdr) { setErr("Choose an SDR."); return; }
    if (mode === "distribute" && team.length === 0) { setErr("Pick at least one SDR to distribute to."); return; }
    setBusy(true);
    const r = await dbPost(ctx.actor, { action: "assign", mode, sdr, sdrs: team, strategy, stakeholders: stake, notify, items: rows.map(itemOf) });
    setBusy(false);
    if (!r.ok) { setErr(String(r.json.error || "Could not assign.")); return; }
    ctx.say(true, String(r.json.message || "Assigned."));
    onDone();
  }
  return (
    <Modal title={`Assign ${rows.length.toLocaleString()} Account${rows.length === 1 ? "" : "s"}`} subtitle={`Selected accounts ${rows.length.toLocaleString()}`} onClose={onClose} width={620}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={go}>Assign Accounts</PrimaryBtn></>}>
      {owners.length === 0 ? <p className="text-[13.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">There are no SDRs on your team yet. Add SDRs from Team Settings first.</p> : (
        <div className="space-y-5">
          <p className="text-[14px] font-bold text-slate-900">Assignment Options</p>
          <div className="grid grid-cols-1 @min-[480px]:grid-cols-[minmax(0,1fr)_240px] gap-x-5 gap-y-4 items-center">
            <label className="flex items-center gap-3 cursor-pointer"><input type="radio" checked={mode === "one"} onChange={() => setMode("one")} className="w-5 h-5 accent-[#C94C1E]" /><span className="text-[14px] font-semibold text-slate-800">Assign all to one SDR</span></label>
            <select value={sdr} onChange={(e) => setSdr(e.target.value)} disabled={mode !== "one"} className={cx(inputCls, "disabled:opacity-50")} aria-label="Select SDR">
              {owners.map((o) => <option key={o.email} value={o.email}>{o.name}</option>)}
              <option value="unassigned">Unassigned</option>
            </select>
            <label className="flex items-start gap-3 cursor-pointer"><input type="radio" checked={mode === "distribute"} onChange={() => setMode("distribute")} className="w-5 h-5 mt-0.5 accent-[#C94C1E]" />
              <span><span className="block text-[14px] font-semibold text-slate-800">Distribute across team</span><span className="block text-[12.5px] text-slate-500">Automatically distribute accounts</span></span></label>
            <select value={strategy} onChange={(e) => setStrategy(e.target.value as "even" | "balance")} disabled={mode !== "distribute"} className={cx(inputCls, "disabled:opacity-50")} aria-label="Distribution">
              <option value="even">Evenly</option>
              <option value="balance">Balance by current load</option>
            </select>
          </div>
          {mode === "distribute" && (
            <div className="flex flex-wrap gap-2">
              {owners.map((o) => {
                const on = team.includes(o.email);
                return <button key={o.email} type="button" onClick={() => setTeam((t) => (on ? t.filter((x) => x !== o.email) : [...t, o.email]))}
                  className={cx("inline-flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-full border text-[13px] font-semibold", on ? "border-[#F3C3AE] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-500")}>
                  <Avatar name={o.name} size={24} />{o.name}</button>;
              })}
            </div>
          )}
          <div className="space-y-3 pt-1">
            <Toggle on={stake} onChange={setStake} label="Reassign associated stakeholders as well" sub="Their contacts show the new owner in Stakeholders" />
            <Toggle on={notify} onChange={setNotify} label="Notify SDRs about the assignment" sub="Each SDR gets a notification with their count" />
          </div>
          {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
        </div>
      )}
    </Modal>
  );
}

function ExportModal({ ctx, total, filtered, selected, filters, onClose }: { ctx: Ctx; total: number; filtered: number; selected: Row[]; filters: Filters; onClose: () => void }) {
  const [scope, setScope] = useState<"all" | "filtered" | "selected">(selected.length ? "selected" : "filtered");
  const [inc, setInc] = useState({ account: true, icp: true, scores: true, signals: false, owner: false, fields: false, stakeholders: true, emails: true, phones: false, engagement: false });
  const [format, setFormat] = useState<"csv" | "xlsx">("xlsx");
  const [busy, setBusy] = useState(false);
  const box = (k: keyof typeof inc, label: string) => (
    <label key={k} className="flex items-center gap-2.5 text-[13.5px] text-slate-700 cursor-pointer">
      <Checkbox label={label} checked={inc[k]} onChange={() => setInc((x) => ({ ...x, [k]: !x[k] }))} />{label}
    </label>
  );
  async function go() {
    setBusy(true);
    const r = await fetch("/api/data-building", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: ctx.actor, action: "export", scope, filters, include: inc, format, items: selected.map(itemOf) }),
    }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { const j = r ? await r.json().catch(() => ({})) : {}; ctx.say(false, j.error || "Export failed."); return; }
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = href; a.download = format === "xlsx" ? "active-tal.xlsx" : "active-tal.csv";
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    ctx.say(true, "Export downloaded.");
    onClose();
  }
  const radio = (v: typeof scope, label: string, disabled = false) => (
    <label className={cx("flex items-center gap-3 text-[14px] cursor-pointer", disabled ? "text-slate-300" : "text-slate-700")}>
      <input type="radio" disabled={disabled} checked={scope === v} onChange={() => setScope(v)} className="w-[18px] h-[18px] accent-[#C94C1E]" />{label}
    </label>
  );
  return (
    <Modal title="Export Accounts" onClose={onClose} width={760}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn busy={busy} onClick={go}>Export</PrimaryBtn></>}>
      <div className="grid grid-cols-1 @min-[600px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6">
        <div className="space-y-5">
          <div className="space-y-2.5">
            <p className="text-[14px] font-bold text-slate-900">Export options</p>
            {radio("all", `All Active TAL (${total.toLocaleString()} accounts)`)}
            {radio("filtered", `Current filtered view (${filtered.toLocaleString()} accounts)`)}
            {radio("selected", `Selected accounts (${selected.length.toLocaleString()} accounts)`, selected.length === 0)}
          </div>
          <div>
            <p className="text-[14px] font-bold text-slate-900 mb-2.5">Include in export</p>
            <div className="grid grid-cols-1 @min-[420px]:grid-cols-2 gap-x-4 gap-y-2.5">
              {box("account", "Account information")}{box("icp", "ICP information")}{box("scores", "Fit & priority scores")}{box("signals", "Signals")}
              {box("owner", "Owner & territory")}{box("fields", "Uploaded sheet fields")}
            </div>
          </div>
        </div>
        <div className="space-y-5 @min-[600px]:border-l @min-[600px]:border-slate-100 @min-[600px]:pl-6">
          <div className="space-y-2.5">
            <p className="text-[14px] font-bold text-slate-900">Export structure</p>
            {box("stakeholders", "Stakeholders (basic info)")}{box("emails", "Email addresses")}{box("phones", "Phone numbers")}{box("engagement", "Engagement activity")}
            <p className="text-[12px] text-slate-500">With stakeholders, emails or phones ticked you get one row per stakeholder.</p>
          </div>
          <div>
            <p className="text-[14px] font-bold text-slate-900 mb-2.5">Format</p>
            <div className="flex gap-6">
              {(["csv", "xlsx"] as const).map((f) => (
                <label key={f} className="flex items-center gap-2.5 text-[14px] text-slate-700 cursor-pointer"><input type="radio" checked={format === f} onChange={() => setFormat(f)} className="w-[18px] h-[18px] accent-[#C94C1E]" />{f.toUpperCase()}</label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function People({ names, total }: { names: string[]; total: number }) {
  if (total === 0) return <span className="text-[12.5px] text-amber-700 bg-amber-50 rounded-full px-2.5 py-1 font-semibold whitespace-nowrap">None yet</span>;
  const shownNames = names.slice(0, 3);
  return (
    <span className="inline-flex items-center">
      {shownNames.map((n, i) => <span key={i} className={cx("rounded-full ring-2 ring-white", i > 0 && "-ml-2")}><Avatar name={n} size={26} /></span>)}
      {total > shownNames.length && <span className="-ml-1 inline-flex items-center h-6 px-2 rounded-full bg-indigo-50 text-indigo-700 text-[11.5px] font-bold">+{total - shownNames.length}</span>}
    </span>
  );
}

export default function ActiveTal({ ctx }: { ctx: Ctx }) {
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [filters, setFilters] = useState<Filters>(() => ({ ...(params.get("card") ? { card: params.get("card") || "" } : {}), ...(params.get("mine") ? { owner: ctx.actor.toLowerCase() } : {}) }));
  const [sort, setSort] = useState("-score");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [modal, setModal] = useState<"" | "add" | "replace" | "move" | "filters" | "assign" | "export">("");
  const [target, setTarget] = useState<Row[]>([]);
  const [colsOpen, setColsOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [views, setViews] = useState<Array<{ name: string; filters: Filters; sort: string }>>([]);
  const [viewName, setViewName] = useState("");
  const colKey = `tal.cols.${ctx.actor}`;
  const viewsKey = `tal.views.${ctx.actor}`;

  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      try { setHidden(JSON.parse(localStorage.getItem(colKey) || "[]")); } catch {}
      try { setViews(JSON.parse(localStorage.getItem(viewsKey) || "[]")); } catch {}
    }, 0);
    return () => window.clearTimeout(t);
  }, [colKey, viewsKey]);

  const query = { view: "tal", q: debQ, sort, page, per, ...filters };
  const { data, loading, error } = useDb<Resp>(ctx.actor, query, ctx.version);
  const rows = data?.items || [];
  const k = data?.kpis;
  const key = (r: Row) => `${r.projectId}|${r.domain}`;
  const allOn = rows.length > 0 && rows.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());
  const head = !!data?.head;
  const shown = COLS.filter((c) => c.always || !hidden.includes(c.key));
  const panelCount = PANEL_KEYS.filter((x) => filters[x] && !QUICK_KEYS.includes(x)).length;
  const anyFilter = !!(debQ || Object.values(filters).some(Boolean));

  const setF = (k2: string, v: string) => { setFilters((f) => { const n = { ...f }; if (v) n[k2] = v; else delete n[k2]; return n; }); setPage(1); };
  const persistCols = (next: string[]) => { setHidden(next); try { localStorage.setItem(colKey, JSON.stringify(next)); } catch {} };
  const persistViews = (next: typeof views) => { setViews(next); try { localStorage.setItem(viewsKey, JSON.stringify(next)); } catch {} };

  async function setPrio(list: Row[], p: TalPriority) {
    const r = await dbPost(ctx.actor, { action: "priority", priority: p, items: list.map(itemOf) });
    ctx.say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) ctx.refresh();
  }
  const remove = async (list: Row[]) => { if (await changeState(ctx, list, "candidate")) setChecked(new Map()); };

  const fitOpts = [{ value: "80-100", label: "80 – 100" }, { value: "60-79", label: "60 – 79" }, { value: "0-59", label: "Below 60" }];
  const fitVal = filters.fitMin || filters.fitMax ? `${filters.fitMin || 0}-${filters.fitMax || 100}` : "";
  const ownerOpts = useMemo(() => [{ value: "unassigned", label: "Unassigned" }, ...(data?.options.owners || []).map((o) => ({ value: o.email, label: o.name }))], [data]);

  const kpi = (label: string, value: number | undefined, tone: string, card: string) => (
    <button type="button" onClick={() => setF("card", filters.card === card ? "" : card)} aria-pressed={!!card && filters.card === card}
      className={cx("text-left bg-white rounded-2xl border px-5 py-4 transition-all min-w-0", card && filters.card === card ? "border-[#C94C1E] ring-2 ring-[#C94C1E]/15" : "border-slate-200/80 hover:border-slate-300")}>
      <p className={cx("text-[13.5px] truncate", tone === "text-slate-900" ? "text-slate-600" : tone)}>{label}</p>
      <p className={cx("text-[28px] font-bold leading-none mt-2.5 tabular-nums", tone)}>{loading && !data ? "…" : (value || 0).toLocaleString()}</p>
    </button>
  );

  const headerActions = (
    <>
      <Btn variant="primary" onClick={() => setModal("add")} icon={<Plus size={17} />} className="h-11 px-5">Add Accounts</Btn>
      <Btn onClick={() => ctx.go("candidates", { status: "relevant" })} className="h-11 border-[#F3C3AE] text-[#C94C1E] hover:bg-[#FEF3EE]">Review Recommendations</Btn>
      <Btn onClick={() => setModal("export")} icon={<Download size={16} />} className="h-11">Export</Btn>
      <KebabMenu width={230} trigger={<span className="grid place-items-center w-11 h-11 rounded-xl border border-slate-200 bg-white"><MoreHorizontal size={18} /></span>} items={[
        { label: "Assign accounts", icon: UserCog, hidden: !head, onClick: () => { if (selected.length === 0) { ctx.say(false, "Select the accounts to assign."); return; } setTarget(selected); setModal("assign"); } },
        { label: "Replace accounts", icon: Repeat, onClick: () => { if (selected.length === 0) { ctx.say(false, "Select the accounts you want to replace."); return; } setTarget(selected); setModal("replace"); } },
        { label: "Upload sheet", icon: Plus, onClick: ctx.openUpload },
      ]} />
    </>
  );

  const cell = (c: string, r: Row): ReactNode => {
    switch (c) {
      case "company": return (
        <span className="flex items-center gap-3 min-w-0">
          <Logo domain={r.domain} name={r.name} size={32} rounded="rounded-lg" />
          <span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[200px]">{r.name}</span><span className="block text-[11.5px] text-slate-400 truncate max-w-[200px]">{r.domain}</span></span>
        </span>
      );
      case "profile": return <span className="block truncate max-w-[160px] text-slate-600">{r.profileName || <span className="text-slate-400">Added manually</span>}</span>;
      case "fit": return <ScorePill n={r.score} />;
      case "priority": return <span onClick={(e) => e.stopPropagation()}><KebabMenu width={150} trigger={<PriorityPill p={r.priority} />} items={(["high", "medium", "low"] as TalPriority[]).map((p) => ({ label: p[0].toUpperCase() + p.slice(1), icon: Flag, onClick: () => setPrio([r], p) }))} /></span>;
      case "owner": return r.ownerName ? <span className="flex items-center gap-2 min-w-0"><Avatar name={r.ownerName} size={26} /><span className="truncate max-w-[120px]">{r.ownerName}</span></span>
        : <span className="inline-flex items-center h-7 px-2.5 rounded-lg bg-slate-100 text-slate-500 text-[12.5px] font-semibold">Unassigned</span>;
      case "territory": return <span className="whitespace-nowrap text-slate-600">{r.territory || "—"}</span>;
      case "stakeholders": return <People names={r.people} total={r.stakeholders} />;
      case "contactable": return <span className={cx("inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full text-[12.5px] font-bold", r.contactable >= 3 ? "bg-emerald-50 text-emerald-700" : r.contactable > 0 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-600")}>{r.contactable}</span>;
      case "signals": return <span className="inline-flex items-center justify-center min-w-8 h-7 px-2 rounded-full bg-slate-100 text-slate-700 text-[12.5px] font-bold">{r.signals}</span>;
      case "outreach": return <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap", OUTREACH_CLS[r.outreach] || "bg-slate-100 text-slate-600")}>{r.outreach}</span>;
      case "activity": return <span className="whitespace-nowrap text-slate-500" title={r.lastActivityText}>{r.lastActivity ? fmtAgo(r.lastActivity) : "—"}</span>;
    }
    return null;
  };

  return (
    <div>
      {ctx.headerSlot && createPortal(headerActions, ctx.headerSlot)}
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <div className="grid grid-cols-2 @min-[760px]:grid-cols-3 @min-[1050px]:grid-cols-5 gap-4 mb-5">
        {kpi("All Accounts", k?.all, "text-slate-900", "")}
        {kpi("Unassigned", k?.unassigned, "text-amber-600", "unassigned")}
        {kpi("Without Stakeholders", k?.noStakeholders, "text-rose-600", "nostake")}
        {kpi("High Priority", k?.high, "text-amber-600", "high")}
        {kpi("In Outreach", k?.outreach, "text-emerald-600", "outreach")}
      </div>

      {filters.card === "review" && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">
          <span className="flex-1">Showing Active TAL accounts that no longer meet your ICP or are missing key data.</span>
          <button type="button" onClick={() => setF("card", "")} className="font-semibold underline underline-offset-2">Show all</button>
        </div>
      )}

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[360px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, domain or keyword…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
          </label>
          <Dropdown label="ICP Profile" value={split(filters.profile).length === 1 ? filters.profile : ""} onChange={(v) => setF("profile", v)} options={(data?.profileOptions || []).map((p) => ({ value: p.id, label: p.name }))} width={150} />
          <Dropdown label="Owner" value={split(filters.owner).length === 1 ? filters.owner : ""} onChange={(v) => setF("owner", v)} options={ownerOpts} width={130} />
          <Dropdown label="Territory" value={split(filters.territory).length === 1 ? filters.territory : ""} onChange={(v) => setF("territory", v)} options={(data?.options.territories || []).map((t) => ({ value: t.value, label: `${t.value} (${t.count})` }))} width={140} />
          <Dropdown label="Fit Score" value={fitOpts.some((o) => o.value === fitVal) ? fitVal : ""}
            onChange={(v) => { const [a, b] = v ? v.split("-") : ["", ""]; setFilters((f) => { const n = { ...f }; if (a) { n.fitMin = a; n.fitMax = b; } else { delete n.fitMin; delete n.fitMax; } return n; }); setPage(1); }}
            options={fitOpts} width={130} />
          <Dropdown label="Priority" value={split(filters.priority).length === 1 ? filters.priority : ""} onChange={(v) => setF("priority", v)} options={[{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }]} width={125} />
          <button type="button" onClick={() => setModal("filters")}
            className={cx("h-11 px-3.5 rounded-xl border text-[13.5px] font-semibold inline-flex items-center gap-1.5", panelCount ? "border-[#F3C3AE] text-[#C94C1E] bg-[#FFFAF7]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            <SlidersHorizontal size={15} />More Filters{panelCount ? ` (${panelCount})` : ""}
          </button>
          <div className="ml-auto flex items-center gap-2">
            {anyFilter && <button type="button" onClick={() => { setQ(""); setDebQ(""); setFilters({}); setPage(1); }} className="text-[13px] font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
            <div className="relative">
              <Btn onClick={() => { setColsOpen((o) => !o); setViewsOpen(false); }} icon={<Columns3 size={15} />} className="h-11">Columns<ChevronDown size={14} /></Btn>
              {colsOpen && (
                <div className="absolute right-0 mt-1.5 z-30 w-56 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-2">
                  {COLS.filter((c) => !c.always).map((c) => (
                    <label key={c.key} className="flex items-center gap-2.5 px-3.5 py-1.5 text-[13px] text-slate-700 cursor-pointer hover:bg-slate-50">
                      <Checkbox label={c.label} checked={!hidden.includes(c.key)} onChange={() => persistCols(hidden.includes(c.key) ? hidden.filter((x) => x !== c.key) : [...hidden, c.key])} />{c.label}
                    </label>
                  ))}
                  <button type="button" onClick={() => persistCols([])} className="w-full text-left px-3.5 pt-2 mt-1 border-t border-slate-100 text-[12.5px] font-semibold text-[#C94C1E]">Show all columns</button>
                </div>
              )}
            </div>
            <div className="relative">
              <Btn onClick={() => { setViewsOpen((o) => !o); setColsOpen(false); }} icon={<Bookmark size={15} />} className="h-11">Saved Views<ChevronDown size={14} /></Btn>
              {viewsOpen && (
                <div className="absolute right-0 mt-1.5 z-30 w-72 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.14)] py-2">
                  {views.length === 0 && <p className="px-3.5 py-1.5 text-[12.5px] text-slate-400">No saved views yet.</p>}
                  {views.map((v) => (
                    <div key={v.name} className="flex items-center gap-2 px-3.5 py-1.5 hover:bg-slate-50">
                      <button type="button" onClick={() => { setFilters(v.filters); setSort(v.sort); setPage(1); setViewsOpen(false); }} className="flex-1 text-left text-[13px] text-slate-700 truncate">{v.name}</button>
                      <button type="button" aria-label={`Delete ${v.name}`} onClick={() => persistViews(views.filter((x) => x.name !== v.name))} className="text-slate-400 hover:text-rose-600"><Trash2 size={14} /></button>
                    </div>
                  ))}
                  <form onSubmit={(e) => { e.preventDefault(); const n = viewName.trim(); if (!n) return; persistViews([...views.filter((x) => x.name !== n), { name: n, filters, sort }]); setViewName(""); ctx.say(true, `Saved view "${n}".`); }}
                    className="flex gap-2 px-3 pt-2 mt-1 border-t border-slate-100">
                    <input value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Name this view" className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:border-[#C94C1E]" />
                    <button type="submit" className="h-9 px-3 rounded-lg bg-[#C94C1E] text-white text-[12.5px] font-semibold">Save</button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#FFFAF7] border-b border-[#F6D3C4]">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            {head && <Btn variant="primary" onClick={() => { setTarget(selected); setModal("assign"); }} icon={<UserCog size={14} />} className="h-8 px-3 text-[12.5px]">Assign</Btn>}
            {(["high", "medium", "low"] as TalPriority[]).map((p) => <Btn key={p} onClick={() => setPrio(selected, p)} icon={<Flag size={13} />} className="h-8 px-3 text-[12.5px] capitalize">{p}</Btn>)}
            <Btn onClick={() => { setTarget(selected); setModal("move"); }} icon={<Shuffle size={14} />} className="h-8 px-3 text-[12.5px]">Move to ICP</Btn>
            <Btn onClick={() => { setTarget(selected); setModal("replace"); }} icon={<Repeat size={14} />} className="h-8 px-3 text-[12.5px]">Replace</Btn>
            <Btn onClick={() => setModal("export")} icon={<Download size={14} />} className="h-8 px-3 text-[12.5px]">Export</Btn>
            <Btn variant="danger" onClick={() => remove(selected)} icon={<UserMinus size={14} />} className="h-8 px-3 text-[12.5px]">Remove from TAL</Btn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        {data && k?.all === 0 ? (
          <EmptyState icon={<Sparkles size={26} />} title="Your Active TAL is empty"
            body="Add the accounts you want your team to work. Pick the best matches from Recommendations, search your database, or upload a sheet."
            action={<><Btn variant="primary" onClick={() => ctx.go("candidates", { status: "relevant" })}>Review Recommendations</Btn><Btn onClick={() => setModal("add")} icon={<Plus size={16} />}>Add Accounts</Btn></>} />
        ) : (
          <TableShell>
            <table className="w-full" style={{ minWidth: 260 + shown.length * 110 }}>
              <thead>
                <tr>
                  <th className={cx(thCls, "w-12")}><Checkbox label="Select all on page" checked={allOn} indeterminate={!allOn && rows.some((r) => checked.has(key(r)))}
                    onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) rows.forEach((r) => n.delete(key(r))); else rows.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                  {shown.map((c) => (
                    <th key={c.key} className={thCls}>
                      {c.sort ? <button type="button" onClick={() => setSort(sort === `-${c.sort}` ? c.sort! : `-${c.sort}`)} className="hover:text-slate-800 inline-flex items-center gap-1">
                        {c.label}{sort.replace(/^-/, "") === c.sort ? (sort.startsWith("-") ? " ↓" : " ↑") : ""}</button> : c.label}
                    </th>
                  ))}
                  <th className={cx(thCls, "w-14 text-center")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={shown.length + 2} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={shown.length + 2} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No TAL accounts match these filters.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  return (
                    <tr key={key(r)} onClick={() => ctx.openAccount(r)} className={cx("cursor-pointer transition-colors", on ? "bg-[#FFFAF7]" : "hover:bg-slate-50/70")}>
                      <td className={tdCls}><Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} /></td>
                      {shown.map((c) => <td key={c.key} className={tdCls}>{cell(c.key, r)}</td>)}
                      <td className={cx(tdCls, "text-center")} onClick={(e) => e.stopPropagation()}>
                        <KebabMenu trigger={<MoreVertical size={17} />} items={[
                          { label: "View account", icon: Eye, onClick: () => ctx.openAccount(r) },
                          { label: "Assign", icon: UserCog, hidden: !head, onClick: () => { setTarget([r]); setModal("assign"); } },
                          { label: "Move to ICP", icon: Shuffle, onClick: () => { setTarget([r]); setModal("move"); } },
                          { label: "Replace", icon: Repeat, onClick: () => { setTarget([r]); setModal("replace"); } },
                          { label: "Remove from TAL", icon: UserMinus, onClick: () => remove([r]) },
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
            summary={`Showing ${((data.page - 1) * data.per + 1).toLocaleString()}–${Math.min(data.total, data.page * data.per).toLocaleString()} of ${data.total.toLocaleString()} accounts`} />
        )}
      </section>

      {modal === "filters" && <FiltersPanel data={data} value={filters} onClose={() => setModal("")} onApply={(f) => { setFilters(Object.fromEntries(Object.entries(f).filter(([, v]) => v))); setPage(1); setModal(""); }} />}
      {modal === "assign" && <AssignModal ctx={ctx} rows={target} owners={data?.options.owners || []} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
      {modal === "export" && <ExportModal ctx={ctx} total={k?.all || 0} filtered={data?.total || 0} selected={selected} filters={{ ...filters, q: debQ, sort }} onClose={() => setModal("")} />}
      {modal === "add" && <AddAccountsModal ctx={ctx} base={data} onClose={() => setModal("")} />}
      {modal === "replace" && <ReplaceModal ctx={ctx} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
      {modal === "move" && <MoveModal ctx={ctx} profiles={data?.profileOptions || []} rows={target} onClose={() => setModal("")} onDone={() => { setModal(""); setChecked(new Map()); ctx.refresh(); }} />}
    </div>
  );
}
