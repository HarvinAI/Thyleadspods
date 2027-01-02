"use client";

import { useCreditExport } from "@/components/enterprise/data-building/export-gate";
import SelectBox from "@/components/enterprise/select-box";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDownUp, Building2, CalendarDays, ChevronDown, ChevronUp, Download, Eye, FileSpreadsheet, Info, Loader2, Mail, MailOpen, MoreVertical, Phone, Plus, Radio, Reply, Send, Star, StarOff, Target, Trash2, UserPlus, X, Lightbulb } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useCanCampaign } from "@/lib/enterprise/use-modules";
import SheetTemplateModal from "@/components/client/sheet-template-modal";
import ScoreAccountsModal from "@/components/enterprise/sdr/accounts/score-accounts-modal";
import { DeleteAccountsModal } from "@/components/enterprise/sdr/accounts/delete-modal";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { TableLoading } from "@/components/enterprise/table-loading";
import {
  CampaignModal, Field, GhostBtn, KebabMenu, LabeledSelect, LinkedInGlyph, LocationCell, Modal, Pager, PrimaryBtn, ProjectSelect, SplitButton,
  fmtAgo, inputCls, useToast, type CampaignTarget, type Option,
} from "@/components/enterprise/sdr/accounts/ui";

type Stage = "Not Started" | "In Sequence" | "In Campaign" | "Engaged" | "Meeting Booked";
type Kind = "email" | "opened" | "linkedin" | "reply" | "meeting" | "call" | "campaign" | "";

type Row = {
  projectId: string; clientName: string; domain: string; name: string; industry: string; location: string; country: string;
  employees: string; revenue: string; tech: string[]; fit: number | null; stage: Stage;
  activity: { kind: Kind; text: string; at: string | null }; leads: number; priority: boolean; verified: boolean;
};

type Resp = {
  live: boolean;
  head?: boolean;
  projects: Array<{ id: string; clientName: string }>;
  stats: { total: number; netNew: number; engaged: number; engagedPct: number; engagedDelta: number; priority: number; quarter: string };
  options: { tech: Option[]; industry: Option[]; size: Option[]; stage: Option[] };
  filteredTotal: number; page: number; pages: number; per: number;
  items: Row[];
  campaigns: CampaignTarget[];
};

type Card = "" | "netnew" | "engaged" | "priority";

const STAGE_STYLE: Record<Stage, string> = {
  "Not Started": "bg-slate-100 text-slate-600 border-slate-200",
  "In Sequence": "bg-blue-50 text-blue-600 border-blue-100",
  "In Campaign": "bg-violet-50 text-violet-600 border-violet-100",
  Engaged: "bg-emerald-50 text-emerald-700 border-emerald-100",
  "Meeting Booked": "bg-rose-50 text-rose-600 border-rose-100",
};

const ACTIVITY: Record<Exclude<Kind, "">, { icon: React.ComponentType<{ size?: number; className?: string }>; cls: string }> = {
  email: { icon: Mail, cls: "text-blue-600" },
  opened: { icon: MailOpen, cls: "text-blue-600" },
  linkedin: { icon: LinkedInGlyph as unknown as React.ComponentType<{ size?: number; className?: string }>, cls: "" },
  reply: { icon: Reply, cls: "text-emerald-600" },
  meeting: { icon: CalendarDays, cls: "text-violet-600" },
  call: { icon: Phone, cls: "text-blue-600" },
  campaign: { icon: Send, cls: "text-[#8B2E3A]" },
};

function fitCls(n: number): string {
  if (n >= 85) return "bg-emerald-50 text-emerald-700";
  if (n >= 70) return "bg-amber-50 text-amber-700";
  if (n >= 50) return "bg-orange-50 text-orange-600";
  return "bg-rose-50 text-rose-600";
}

function Ring({ pct }: { pct: number }) {
  const r = 26, c = 2 * Math.PI * r;
  const len = Math.max(0, Math.min(100, pct)) / 100 * c;
  return (
    <span className="relative inline-grid place-items-center w-[68px] h-[68px] shrink-0">
      <svg width="68" height="68" className="-rotate-90">
        <circle cx="34" cy="34" r={r} fill="none" stroke="#EEF2F7" strokeWidth="6" />
        <circle cx="34" cy="34" r={r} fill="none" stroke="#22C55E" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${len} ${c - len}`} />
      </svg>
      <span className="absolute text-[14px] font-bold text-slate-800">{pct}%</span>
    </span>
  );
}

function StatShell({ active, onClick, children, className, title }: { active: boolean; onClick: () => void; children: ReactNode; className?: string; title: string }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-pressed={active}
      className={cx("@container text-left bg-white rounded-2xl border px-4 py-4 min-w-0 transition-all shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200/80 hover:border-slate-300 hover:shadow-sm", className)}>
      {children}
    </button>
  );
}

function SortHead({ label, k, sort, onSort, sub }: { label: string; k: string; sort: string; onSort: (s: string) => void; sub?: ReactNode }) {
  const on = sort.replace(/^-/, "") === k;
  const desc = sort.startsWith("-");
  return (
    <button type="button" onClick={() => onSort(on ? (desc ? k : `-${k}`) : (k === "fit" || k === "size" ? `-${k}` : k))}
      className={cx("inline-flex flex-col items-start text-left", on ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
      <span className="inline-flex items-center gap-1">
        {label}
        {on ? (desc ? <ChevronDown size={13} /> : <ChevronUp size={13} />) : <ArrowDownUp size={12} className="text-slate-400" />}
      </span>
      {sub}
    </button>
  );
}

const EMPTY: Resp = {
  live: true, projects: [],
  stats: { total: 0, netNew: 0, engaged: 0, engagedPct: 0, engagedDelta: 0, priority: 0, quarter: "" },
  options: { tech: [], industry: [], size: [], stage: [] },
  filteredTotal: 0, page: 1, pages: 1, per: 10, items: [], campaigns: [],
};

export default function SdrAccounts() {
  const { user } = useAuth();
  const canCampaign = useCanCampaign();
  const router = useRouter();
  const params = useSearchParams();
  const actor = user?.email || "";
  const [toastNode, say] = useToast();
  const creditExport = useCreditExport(actor, say);

  const [q, setQ] = useState(params.get("q") || "");
  const [debQ, setDebQ] = useState(params.get("q") || "");
  const [card, setCard] = useState<Card>(params.get("priority") === "1" ? "priority" : "");
  const [tech, setTech] = useState("");
  const [industry, setIndustry] = useState("");
  const [size, setSize] = useState("");
  const [stage, setStage] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [sort, setSort] = useState("-fit");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [data, setData] = useState<Resp>(EMPTY);
  const [doneKey, setDoneKey] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [checked, setChecked] = useState<Map<string, Row>>(new Map());
  const [modal, setModal] = useState<"" | "import" | "single" | "campaign" | "assign" | "score">("");
  const [assignRows, setAssignRows] = useState<Row[]>([]);
  const [deleteRows, setDeleteRows] = useState<Row[]>([]);
  const [campaignRows, setCampaignRows] = useState<Row[]>([]);
  const [tick, setTick] = useState(0);
  const fresh = useRef(false);

  const paramKey = params.toString();
  const [seenParams, setSeenParams] = useState(paramKey);
  if (seenParams !== paramKey) {
    setSeenParams(paramKey);
    const next = params.get("q") || "";
    setQ(next); setDebQ(next); setPage(1);
    if (params.get("priority") === "1") setCard("priority");
  }

  useEffect(() => {
    const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const query = useMemo(() => {
    const sp = new URLSearchParams({ actor, sort, page: String(page), per: String(per) });
    if (debQ.trim()) sp.set("q", debQ.trim());
    if (card) sp.set("card", card);
    if (tech) sp.set("tech", tech);
    if (industry) sp.set("industry", industry);
    if (size) sp.set("size", size);
    if (stage) sp.set("stage", stage);
    if (workspace) sp.set("workspace", workspace);
    return sp;
  }, [actor, sort, page, per, debQ, card, tech, industry, size, stage, workspace]);

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    const key = `${query.toString()}#${tick}`;
    const sp = new URLSearchParams(query);
    if (fresh.current) { sp.set("fresh", "1"); fresh.current = false; }
    fetch(`/api/sdr/accounts?${sp.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (cancelled) return;
        if (!r.ok || !j) { say(false, j?.error || "Couldn't load your accounts. Try again."); return; }
        setData(j as Resp);
        if ((j as Resp).page !== page) setPage((j as Resp).page);
      })
      .catch(() => { if (!cancelled) say(false, "Couldn't load your accounts. Try again."); })
      .finally(() => { if (!cancelled) { setDoneKey(key); setLoaded(true); } });
    return () => { cancelled = true; };
  }, [actor, query, tick, say, page]);

  const loading = doneKey !== `${query.toString()}#${tick}`;
  const reload = useCallback(() => { fresh.current = true; setTick((t) => t + 1); }, []);

  const s = data.stats;
  const rows = data.items;
  const live = data.live;
  const head = !!data.head;
  const wsLabel = head ? "SDR workspace" : "Client";
  const keyOf = (r: Row) => `${r.projectId}|${r.domain}`;
  const firstOf = async () => {
    const sp = new URLSearchParams(query);
    sp.set("all", "1"); sp.delete("page");
    const j = await fetch(`/api/sdr/accounts?${sp.toString()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Resp | null;
    return j?.items || null;
  };
  const anyFilter = !!(debQ.trim() || card || tech || industry || size || stage || workspace);

  function toggleCard(c: Card) { setCard((cur) => (cur === c ? "" : c)); setPage(1); }
  function clearAll() { setQ(""); setDebQ(""); setCard(""); setTech(""); setIndustry(""); setSize(""); setStage(""); setWorkspace(""); setPage(1); if (params.get("q") || params.get("priority")) router.replace("/accounts"); }

  const detailHref = (r: Row, contacts?: boolean) => {
    const sp = new URLSearchParams();
    if (r.projectId) sp.set("p", r.projectId);
    if (contacts) sp.set("view", "contacts");
    const qs = sp.toString();
    return `/accounts/${encodeURIComponent(r.domain)}${qs ? `?${qs}` : ""}`;
  };

  function demoGuard(): boolean {
    if (live) return false;
    say(false, "These are sample accounts. Import your own accounts to work with them.");
    return true;
  }

  async function setPriority(list: Row[], on: boolean) {
    if (demoGuard() || list.length === 0) return;
    const byProject = new Map<string, string[]>();
    for (const r of list) byProject.set(r.projectId, [...(byProject.get(r.projectId) || []), r.domain]);
    setData((d) => ({ ...d, items: d.items.map((it) => (list.some((x) => keyOf(x) === keyOf(it)) ? { ...it, priority: on } : it)) }));
    let failed = 0;
    for (const [projectId, domains] of byProject) {
      const r = await fetch("/api/accounts/tags", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, domains, ...(on ? { add: ["Priority"] } : { remove: ["Priority"] }) }),
      }).catch(() => null);
      if (!r?.ok) failed += domains.length;
    }
    if (failed) say(false, `Could not update priority for ${failed} account${failed === 1 ? "" : "s"}.`);
    else say(true, on ? `Marked ${list.length} account${list.length === 1 ? "" : "s"} as priority.` : `Removed ${list.length} account${list.length === 1 ? "" : "s"} from priority.`);
    window.setTimeout(reload, 900);
  }

  async function exportRows(list?: Row[]) {
    const sp = new URLSearchParams(query);
    sp.set("format", "csv");
    sp.delete("page"); sp.delete("per");
    if (list && list.length) sp.set("domains", list.map((r) => r.domain).join(","));
    await creditExport.run((partial, confirmed) => fetch(`/api/sdr/accounts?${sp.toString()}${partial ? "&partial=1" : ""}${confirmed ? "&confirmed=1" : ""}`, { cache: "no-store" }), list && list.length === 1 ? `${list[0].domain}.csv` : "my-accounts.csv");
  }

  function openAssign(list: Row[]) {
    if (demoGuard() || list.length === 0) return;
    setAssignRows(list);
    setModal("assign");
  }

  function openCampaign(list: Row[]) {
    if (demoGuard() || list.length === 0) return;
    setCampaignRows(list);
    setModal("campaign");
  }

  async function pushToCampaign(t: CampaignTarget) {
    const mine = campaignRows.filter((r) => r.projectId === t.projectId);
    const skipped = campaignRows.length - mine.length;
    if (mine.length === 0) { say(false, "None of the selected accounts belong to that campaign's client."); return; }
    const r = await fetch("/api/accounts/add-to-campaign", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, projectId: t.projectId, domains: mine.map((m) => m.domain), smartleadCampaignId: t.id, campaignName: t.name }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { say(false, j.error || "Couldn't add these accounts to the campaign."); return; }
    setModal("");
    setChecked(new Map());
    say(true, `Added ${j.pushed ?? 0} contact${j.pushed === 1 ? "" : "s"} to ${t.name}${skipped ? ` (${skipped} account${skipped === 1 ? "" : "s"} from another client skipped)` : ""}.`);
    reload();
  }

  const campaignTargets = useMemo(() => {
    const pids = new Set(campaignRows.map((r) => r.projectId));
    return data.campaigns.filter((c) => pids.has(c.projectId));
  }, [campaignRows, data.campaigns]);

  const selected = Array.from(checked.values());
  const from = data.filteredTotal ? (data.page - 1) * data.per + 1 : 0;
  const to = Math.min(data.filteredTotal, data.page * data.per);

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{head ? "Accounts" : "My Accounts"}</h1>
          <p className="text-[15px] text-slate-500 mt-1">{head ? "Every target account across your team. Filter by rep, import accounts or reassign owners." : "Research, prioritize and run outreach on every account you own."}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => { if (demoGuard()) return; setModal("score"); }}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50 hover:border-slate-300 transition-colors"
            title="Score your accounts against your Target Profile"
          >
            <Lightbulb size={16} className="text-[#8B2E3A]" />
            Score your accounts
          </button>
          <SplitButton label="Add accounts" icon={<Plus size={17} />} onMain={() => setModal("import")}
            items={[
              { label: "Import CSV / Excel", icon: FileSpreadsheet, onClick: () => setModal("import") },
              { label: "Add one account", icon: Plus, onClick: () => setModal("single") },
              { label: "From live signals", icon: Radio, onClick: () => router.push("/signals") },
            ]} />
        </div>
      </div>

      {!live && loaded && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">
          <Info size={15} className="shrink-0" />
          <span className="flex-1 min-w-[200px]">No accounts are assigned to you yet, so you&apos;re viewing sample data. Import a list to start working real accounts.</span>
          <button type="button" onClick={() => setModal("import")} className="font-semibold underline underline-offset-2">Import accounts</button>
        </div>
      )}

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1060px]:grid-cols-[1.2fr_1fr_1fr] gap-4 mb-5">
        <div className="@container grid grid-cols-2 bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] @min-[820px]:col-span-2 @min-[1060px]:col-span-1 overflow-hidden">
          <button type="button" onClick={() => { setCard(""); setPage(1); }} title="Show all accounts"
            className="flex items-center gap-3.5 px-4 py-4 text-left min-w-0 transition-colors hover:bg-slate-50/70">
            <span className="hidden @min-[340px]:grid w-14 h-14 rounded-2xl place-items-center bg-blue-50 text-blue-600 shrink-0"><Building2 size={26} strokeWidth={1.7} /></span>
            <span className="min-w-0">
              <span className="block text-[26px] font-bold text-slate-900 leading-none tabular-nums">{s.total.toLocaleString()}</span>
              <span className="block text-[14px] text-slate-600 mt-1.5 truncate">Total accounts</span>
              <span className="block text-[12.5px] text-slate-500 mt-0.5 truncate">Assigned for {s.quarter || "this quarter"}</span>
            </span>
          </button>
          <button type="button" onClick={() => toggleCard("netnew")} aria-pressed={card === "netnew"} title="Accounts imported but not yet verified"
            className={cx("flex flex-col justify-center px-4 py-4 text-left min-w-0 border-l transition-colors",
              card === "netnew" ? "bg-[var(--select-soft)] border-l-[#E9C3C8] shadow-[inset_0_0_0_2px_rgba(139, 46, 58,0.35)]" : "border-l-slate-200 hover:bg-slate-50/70")}>
            <span className="block text-[26px] font-bold text-slate-900 leading-none tabular-nums">{s.netNew.toLocaleString()}</span>
            <span className="block text-[14px] text-slate-600 mt-1.5 truncate">Net new accounts</span>
            <span className="block text-[12.5px] text-slate-500 mt-0.5 truncate">{card === "netnew" ? "Filtering the table · click to clear" : "Not yet verified"}</span>
          </button>
        </div>

        <StatShell active={card === "engaged"} onClick={() => toggleCard("engaged")} title="Accounts that replied or booked a meeting">
          <div className="flex items-center gap-3.5">
            <span className="hidden @min-[300px]:grid w-14 h-14 rounded-2xl place-items-center bg-rose-50 text-rose-500 shrink-0"><Target size={26} strokeWidth={1.8} /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[26px] font-bold text-slate-900 leading-none tabular-nums">{s.engaged.toLocaleString()}</p>
              <p className="text-[14px] text-slate-600 mt-1.5 truncate">Engaged accounts</p>
              <span className={cx("inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md text-[12px] font-semibold",
                s.engagedDelta >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600")}>
                {s.engagedDelta >= 0 ? "↑" : "↓"} {Math.abs(s.engagedDelta)}% from last month
              </span>
            </div>
            <span className="hidden @min-[360px]:inline-grid"><Ring pct={s.engagedPct} /></span>
          </div>
        </StatShell>

        <StatShell active={card === "priority"} onClick={() => toggleCard("priority")} title="Accounts marked as priority by you or your SDR head">
          <div className="flex items-center gap-3.5">
            <span className="hidden @min-[300px]:grid w-14 h-14 rounded-2xl place-items-center bg-orange-50 text-orange-500 shrink-0"><Star size={26} strokeWidth={1.8} /></span>
            <div className="min-w-0">
              <p className="text-[26px] font-bold text-slate-900 leading-none tabular-nums">{s.priority.toLocaleString()}</p>
              <p className="text-[14px] text-slate-600 mt-1.5 truncate">Priority accounts</p>
              <p className="text-[12.5px] text-slate-500 mt-0.5 truncate">{card === "priority" ? "Filtering the table · click to clear" : "Marked by you or your SDR head"}</p>
            </div>
          </div>
        </StatShell>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div className="flex items-end justify-between gap-4 px-4 border-b border-slate-200">
          <div className="relative pt-4 pb-3 text-[15px] font-semibold text-[#8B2E3A]">
            {card === "netnew" ? "Net New Accounts" : card === "engaged" ? "Engaged Accounts" : card === "priority" ? "Priority Accounts" : "All Accounts"} ({data.filteredTotal.toLocaleString()})
            <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />
          </div>
          {anyFilter && (
            <button type="button" onClick={clearAll} className="mb-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">
              <X size={13} /> Clear filters
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5">
          <label className="flex items-center gap-2 h-[52px] px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[200px] max-w-[300px] focus-within:border-[#8B2E3A]">
            <SearchIcon />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts..."
              className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
            {q && <button type="button" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={14} /></button>}
          </label>
          <LabeledSelect label="Tech stack" value={tech} options={data.options.tech} onChange={(v) => { setTech(v); setPage(1); }} width={150} />
          <LabeledSelect label="Industry" value={industry} options={data.options.industry} onChange={(v) => { setIndustry(v); setPage(1); }} width={150} />
          <LabeledSelect label="Company size" value={size} options={data.options.size} onChange={(v) => { setSize(v); setPage(1); }} width={150} />
          <LabeledSelect label="Account stage" value={stage} options={data.options.stage} onChange={(v) => { setStage(v); setPage(1); }} width={160} />
          {head && data.projects.length > 1 && (
            <LabeledSelect label="SDR" value={workspace} allLabel="All SDRs" options={data.projects.map((p) => ({ value: p.id, label: p.clientName }))}
              onChange={(v) => { setWorkspace(v); setPage(1); setChecked(new Map()); }} width={170} />
          )}
          <div className="flex-1" />
          <button type="button" onClick={() => exportRows()} title="Download the filtered accounts as CSV"
            className="w-11 h-11 rounded-xl border border-slate-200 grid place-items-center text-slate-600 hover:bg-slate-50 shrink-0" aria-label="Export accounts">
            <Download size={18} />
          </button>
        </div>

        {selected.length > 0 && (
          <div className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#E9C3C8] bg-[#FDF8F9] px-3.5 py-2">
            <span className="text-[13px] font-semibold text-slate-800 mr-2">{selected.length} selected</span>
            {canCampaign && <BulkBtn icon={Send} onClick={() => openCampaign(selected)}>Add to campaign</BulkBtn>}
            {head && <BulkBtn icon={UserPlus} onClick={() => openAssign(selected)}>Assign to SDR</BulkBtn>}
            <BulkBtn icon={Star} onClick={() => setPriority(selected, true)}>Mark priority</BulkBtn>
            <BulkBtn icon={StarOff} onClick={() => setPriority(selected, false)}>Remove priority</BulkBtn>
            <BulkBtn icon={Download} onClick={() => exportRows(selected)}>Export</BulkBtn>
            <BulkBtn icon={Trash2} danger onClick={() => { if (demoGuard()) return; setDeleteRows(selected); }}>Delete</BulkBtn>
            <button type="button" onClick={() => setChecked(new Map())} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
          </div>
        )}

        <div className={cx("overflow-x-auto transition-opacity", loading && loaded && "opacity-60")}>
          <table className="w-full min-w-[1080px] text-[13px]">
            <thead>
              <tr className="text-left text-[12.5px] font-semibold text-slate-500 border-y border-slate-200 bg-slate-50/70">
                <th className="pl-4 pr-2 py-3 w-10"><SelectBox noun="accounts" rows={rows} total={data.filteredTotal} max={10000} load={firstOf} isPicked={(r) => checked.has(keyOf(r))} count={checked.size}
                    onPick={(list, replace) => setChecked((m) => { const n = new Map(replace ? [] : m); for (const r of list) n.set(keyOf(r), r); return n; })} onClear={() => setChecked(new Map())} /></th>
                <th className="px-3 py-3 font-semibold"><SortHead label="Account" k="name" sort={sort} onSort={(v) => { setSort(v); setPage(1); }} /></th>
                <th className="px-3 py-3 font-semibold"><SortHead label="Domain" k="domain" sort={sort} onSort={(v) => { setSort(v); setPage(1); }} /></th>
                <th className="px-3 py-3 font-semibold">Industry</th>
                <th className="px-3 py-3 font-semibold">Location</th>
                <th className="px-3 py-3 font-semibold"><SortHead label="Size" k="size" sort={sort} onSort={(v) => { setSort(v); setPage(1); }} sub={<span className="text-[11px] font-normal text-slate-400">Employees | Revenue</span>} /></th>
                <th className="px-3 py-3 font-semibold"><SortHead label="Fit score" k="fit" sort={sort} onSort={(v) => { setSort(v); setPage(1); }} /></th>
                <th className="px-3 py-3 font-semibold"><span className="inline-flex items-center gap-1" title="Not started, In campaign, In sequence, Engaged, Meeting booked. Updated from campaigns, replies and meetings.">Stage <Info size={13} className="text-slate-400" /></span></th>
                <th className="px-3 py-3 font-semibold">Recent activity</th>
                <th className="px-3 py-3 font-semibold"><span className="inline-flex items-center gap-1" title="Contacts mapped to this account">Leads <Info size={13} className="text-slate-400" /></span></th>
                <th className="px-3 py-3 font-semibold text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!loaded && <tr><td colSpan={11} className="p-0"><TableLoading rows={7} label="Loading accounts" /></td></tr>}
              {loaded && rows.length === 0 && live && data.stats.total === 0 && (
                <tr><td colSpan={11} className="px-4 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No accounts yet</p>
                  <p className="text-[13px] text-slate-500 mt-1">Import a list of target accounts to get started.</p>
                  <button type="button" onClick={() => setModal("import")} className="mt-3 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Import accounts</button>
                </td></tr>
              )}
              {loaded && rows.length === 0 && !(live && data.stats.total === 0) && (
                <tr><td colSpan={11} className="px-4 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No accounts match these filters</p>
                  <p className="text-[13px] text-slate-500 mt-1">Try another search or <button type="button" onClick={clearAll} className="text-[#8B2E3A] font-semibold">clear all filters</button>.</p>
                </td></tr>
              )}
              {rows.map((r) => {
                const k = keyOf(r);
                const act = r.activity.kind ? ACTIVITY[r.activity.kind] : null;
                const ActIcon = act?.icon;
                return (
                  <tr key={k} className={cx("hover:bg-slate-50/70", checked.has(k) && "bg-[#FDF8F9]")}>
                    <td className="pl-4 pr-2 py-3">
                      <input type="checkbox" className="w-4 h-4 accent-[var(--select)] align-middle" checked={checked.has(k)} aria-label={`Select ${r.name}`}
                        onChange={(e) => setChecked((p) => { const n = new Map(p); if (e.target.checked) n.set(k, r); else n.delete(k); return n; })} />
                    </td>
                    <td className="px-3 py-3">
                      <Link href={detailHref(r)} className="flex items-center gap-3 min-w-0 group">
                        <Logo domain={r.domain} name={r.name} size={36} rounded="rounded-lg" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 font-semibold text-slate-800 group-hover:text-[#8B2E3A] max-w-[190px]">
                            <span className="truncate">{r.name}</span>
                            {r.priority && <Star size={13} className="fill-amber-400 text-amber-500 shrink-0" />}
                          </span>
                          {(head || data.projects.length > 1) && <span className="block text-[11.5px] text-slate-400 truncate max-w-[190px]">{r.clientName}</span>}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                      <a href={`https://${r.domain}`} target="_blank" rel="noreferrer" className="hover:text-slate-800 hover:underline">{r.domain}</a>
                    </td>
                    <td className="px-3 py-3 text-slate-700"><span className="block max-w-[150px] truncate" title={r.industry}>{r.industry || <span className="text-slate-400">—</span>}</span></td>
                    <td className="px-3 py-3 text-slate-700 whitespace-nowrap"><LocationCell country={r.country} location={r.location} /></td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="block text-slate-800">{r.employees || "—"}</span>
                      <span className="block text-[12px] text-slate-500 max-w-[150px] truncate">{r.revenue || "—"}</span>
                    </td>
                    <td className="px-3 py-3">
                      {r.fit == null ? <span className="text-slate-400">—</span>
                        : <span className={cx("inline-grid place-items-center min-w-[44px] h-8 px-2 rounded-lg text-[13.5px] font-bold tabular-nums", fitCls(r.fit))}>{r.fit}</span>}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <button type="button" onClick={() => { setStage(stage === r.stage ? "" : r.stage); setPage(1); }} title="Filter by this stage"
                        className={cx("inline-flex items-center px-2.5 py-1 rounded-lg border text-[12px] font-semibold", STAGE_STYLE[r.stage])}>{r.stage}</button>
                    </td>
                    <td className="px-3 py-3">
                      {act && ActIcon ? (
                        <span className="flex items-start gap-2.5 min-w-[170px]">
                          <ActIcon size={18} className={cx("mt-0.5 shrink-0", act.cls)} />
                          <span className="min-w-0">
                            <span className={cx("block text-[13px] truncate max-w-[180px]", r.activity.kind === "reply" ? "text-emerald-700" : "text-slate-800")}>{r.activity.text}</span>
                            <span className="block text-[12px] text-slate-500">{fmtAgo(r.activity.at)}</span>
                          </span>
                        </span>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-3">
                      <Link href={detailHref(r, true)} title={`${r.leads} contact${r.leads === 1 ? "" : "s"} · open the account`}
                        className={cx("inline-grid place-items-center min-w-[30px] h-7 px-1.5 rounded-md text-[12.5px] font-bold tabular-nums",
                          r.leads > 0 ? "bg-[#F08A6A] text-white hover:bg-[#E5734F]" : "bg-slate-100 text-slate-500 hover:bg-slate-200")}>{r.leads}</Link>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <KebabMenu trigger={<MoreVertical size={17} />} items={[
                        { label: "View account", icon: Eye, onClick: () => router.push(detailHref(r)) },
                        ...(canCampaign ? [{ label: "Add to campaign", icon: Send, onClick: () => openCampaign([r]) }] : []),
                        ...(head ? [{ label: "Assign to SDR", icon: UserPlus, onClick: () => openAssign([r]) }] : []),
                        { label: r.priority ? "Remove priority" : "Mark priority", icon: r.priority ? StarOff : Star, onClick: () => setPriority([r], !r.priority) },
                        { label: "Export", icon: Download, onClick: () => exportRows([r]) },
                        { label: "Delete account", icon: Trash2, danger: true, onClick: () => { if (demoGuard()) return; setDeleteRows([r]); } },
                      ]} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Pager page={data.page} pages={data.pages} onPage={(p) => setPage(p)} per={per} onPer={(n) => { setPer(n); setPage(1); }}
          summary={`Showing ${from.toLocaleString()}–${to.toLocaleString()} of ${data.filteredTotal.toLocaleString()} accounts`} />
      </section>

      {modal === "score" && (
        <ScoreAccountsModal
          actor={actor}
          companies={
            selected.length > 0
              ? selected.map((r) => ({ company_name: r.name, domain: r.domain, projectId: r.projectId }))
              : data.items.map((r) => ({ company_name: r.name, domain: r.domain, projectId: r.projectId }))
          }
          defaultCompanyName={data.projects?.[0]?.clientName || "Harvin"}
          onClose={() => setModal("")}
          onComplete={(count) => {
            setModal("");
            say(true, `Successfully updated scores for ${count} account${count === 1 ? "" : "s"}.`);
            setChecked(new Map());
            reload();
          }}
          onError={(m) => say(false, m)}
        />
      )}
      {modal === "assign" && <AssignModal actor={actor} rows={assignRows} projects={data.projects} onClose={() => setModal("")}
        onDone={(msg) => { setModal(""); setChecked(new Map()); say(true, msg); reload(); }} />}
      {deleteRows.length > 0 && (
        <DeleteAccountsModal actor={actor} rows={deleteRows} onClose={() => setDeleteRows([])}
          onDone={(msg) => { setDeleteRows([]); setChecked(new Map()); say(true, msg); reload(); }} />
      )}
      {modal === "import" && <ImportModal actor={actor} projects={data.projects} live={live} label={wsLabel} onClose={() => setModal("")} onDone={(msg) => { setModal(""); say(true, msg); reload(); }} onError={(m) => say(false, m)} />}
      {modal === "single" && <SingleModal actor={actor} projects={data.projects} label={wsLabel} onClose={() => setModal("")} onDone={(msg) => { setModal(""); say(true, msg); reload(); }} />}
      {modal === "campaign" && <CampaignModal targets={campaignTargets} count={campaignRows.length} noun="account" onClose={() => setModal("")} onPick={pushToCampaign} />}
      {toastNode}
      {creditExport.modal}
    </div>
  );
}

function SearchIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-400 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
}

function BulkBtn({ icon: Icon, onClick, children, danger }: { icon: React.ComponentType<{ size?: number }>; onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border bg-white text-[12.5px] font-semibold", danger ? "border-rose-200 text-rose-600 hover:bg-rose-50" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
      <Icon size={14} />{children}
    </button>
  );
}

export function ImportModal({ actor, projects, live, onClose, onDone, onError, label = "Client" }: {
  actor: string; projects: Array<{ id: string; clientName: string }>; live: boolean; onClose: () => void; onDone: (msg: string) => void; onError: (m: string) => void; label?: string;
}) {
  const noun = label === "Client" ? "client" : "SDR workspace";
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0].id : "");
  const [opened, setOpened] = useState(projects.length === 1);
  const [uploading, setUploading] = useState(false);
  const [flash, setFlash] = useState("");
  const [err, setErr] = useState("");

  async function upload(file: File, columnsJson?: string, mappingJson?: string) {
    setErr(""); setFlash(""); setUploading(true);
    const fd = new FormData();
    fd.set("actor", actor); fd.set("projectId", projectId); fd.set("file", file);
    if (columnsJson) fd.set("columnsJson", columnsJson);
    if (mappingJson) fd.set("mappingJson", mappingJson);
    const r = await fetch("/api/sdr/accounts/upload", { method: "POST", body: fd }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setUploading(false);
    if (!r?.ok) { const m = j.error || "Upload failed. Try again."; setErr(j.hint ? `${m} ${j.hint}` : m); onError(m); return; }
    const parts = [`${j.rowsInFile ?? j.uploaded ?? 0} rows read`, `${j.added ?? 0} new`, `${j.alreadyExisted ?? 0} updated`];
    if (j.duplicateInFile) parts.push(`${j.duplicateInFile} duplicate rows merged`);
    if (j.skippedNoDomain) parts.push(`${j.skippedNoDomain} without a domain`);
    if (j.rejectedMandatory) parts.push(`${j.rejectedMandatory} missing required fields`);
    setFlash(parts.join(" · "));
    onDone(`Imported accounts: ${parts.join(", ")}.`);
  }

  if (opened && projectId) {
    const name = projects.find((p) => p.id === projectId)?.clientName || "";
    return (
      <SheetTemplateModal kind="accounts" projectId={projectId} actorEmail={actor} clientName={name}
        onClose={onClose} onUpload={upload} uploading={uploading} uploadFlash={flash} uploadError={err} />
    );
  }

  return (
    <Modal title="Import accounts" subtitle={`Choose which ${noun} these accounts are for. You'll match your file's columns next.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => { if (!projectId) { setErr(`Choose which ${noun} these accounts are for.`); return; } setOpened(true); }} busy={false}>Continue</PrimaryBtn></>}>
      <div className="space-y-4">
        {projects.length === 0 && <p className="text-[13px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">{label === "Client" ? "No client is assigned to you yet, so there's nowhere to import to." : "No SDR workspaces yet. Add SDRs in Team settings first."}</p>}
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={label} />
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}

export function SingleModal({ actor, projects, onClose, onDone, label = "Client" }: {
  actor: string; projects: Array<{ id: string; clientName: string }>; onClose: () => void; onDone: (msg: string, added?: { projectId: string; domain: string }) => void; label?: string;
}) {
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0].id : "");
  const [f, setF] = useState({ company: "", domain: "", industry: "", employees: "", location: "", revenue: "", tech: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    if (projects.length === 0) { setErr(label === "Client" ? "No client is assigned to you yet. Ask your SDR head to assign one." : "No SDR workspaces yet. Add SDRs in Team settings first."); return; }
    if (!projectId) { setErr(`Choose which ${label === "Client" ? "client" : "SDR workspace"} this account is for.`); return; }
    if (!f.domain.trim()) { setErr("Website domain is required."); return; }
    setBusy(true);
    const r = await fetch("/api/sdr/accounts/create", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, projectId, ...f }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error || "Couldn't add the account. Try again."); return; }
    onDone(j.existed ? `${f.company || j.domain} already existed, details updated.` : `${f.company || j.domain} added to your accounts.`, { projectId, domain: String(j.domain || f.domain) });
  }

  return (
    <Modal title="Add an account" onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={() => submit()} busy={busy}>Add account</PrimaryBtn></>}>
      <form onSubmit={submit} className="grid grid-cols-1 @min-[400px]:grid-cols-2 gap-3.5">
        <div className="@min-[400px]:col-span-2"><ProjectSelect projects={projects} value={projectId} onChange={setProjectId} label={label} /></div>
        <Field label="Company name"><input className={inputCls} value={f.company} onChange={set("company")} placeholder="Acme Corp" /></Field>
        <Field label="Website domain *"><input className={inputCls} value={f.domain} onChange={set("domain")} placeholder="acme.com" /></Field>
        <Field label="Industry"><input className={inputCls} value={f.industry} onChange={set("industry")} placeholder="SaaS" /></Field>
        <Field label="Employees"><input className={inputCls} value={f.employees} onChange={set("employees")} placeholder="500–1,000" /></Field>
        <Field label="Location"><input className={inputCls} value={f.location} onChange={set("location")} placeholder="Bengaluru, India" /></Field>
        <Field label="Annual revenue"><input className={inputCls} value={f.revenue} onChange={set("revenue")} placeholder="$50M – $100M" /></Field>
        <div className="@min-[400px]:col-span-2"><Field label="Tech stack" hint="Comma separated"><input className={inputCls} value={f.tech} onChange={set("tech")} placeholder="HubSpot, AWS" /></Field></div>
        {err && <p className="@min-[400px]:col-span-2 text-[12.5px] text-rose-600">{err}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

function AssignModal({ actor, rows, projects, onClose, onDone }: {
  actor: string; rows: Row[]; projects: Array<{ id: string; clientName: string }>; onClose: () => void; onDone: (msg: string) => void;
}) {
  const from = new Set(rows.map((r) => r.projectId));
  const choices = projects.filter((p) => !(from.size === 1 && from.has(p.id)));
  const [projectId, setProjectId] = useState(choices.length === 1 ? choices[0].id : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const target = projects.find((p) => p.id === projectId);

  async function assign() {
    setErr("");
    if (!projectId) { setErr("Choose the SDR to assign these accounts to."); return; }
    setBusy(true);
    let added = 0, existed = 0, failed = 0;
    for (const r of rows) {
      if (r.projectId === projectId) { existed += 1; continue; }
      const res = await fetch("/api/sdr/accounts/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor, projectId, domain: r.domain, company: r.name, industry: r.industry, employees: r.employees,
          revenue: r.revenue, location: r.location, tech: r.tech.join(", "),
        }),
      }).catch(() => null);
      const j = res ? await res.json().catch(() => ({})) : {};
      if (!res?.ok) failed += 1;
      else if (j.existed) existed += 1;
      else added += 1;
    }
    setBusy(false);
    if (failed && !added && !existed) { setErr("Couldn't assign these accounts. Check that the SDR's import format accepts them."); return; }
    const parts = [`${added} assigned`];
    if (existed) parts.push(`${existed} already with ${target?.clientName || "that SDR"}`);
    if (failed) parts.push(`${failed} failed`);
    onDone(`${target?.clientName || "SDR"}: ${parts.join(", ")}.`);
  }

  return (
    <Modal title="Assign to SDR" subtitle={`Add ${rows.length === 1 ? rows[0].name : `${rows.length} accounts`} to an SDR's workspace so they can work ${rows.length === 1 ? "it" : "them"}.`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn onClick={assign} busy={busy}>Assign</PrimaryBtn></>}>
      <div className="space-y-4">
        {choices.length === 0
          ? <p className="text-[13px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">There&apos;s no other SDR workspace to assign to. Add SDRs in Team settings first.</p>
          : (
            <Field label="SDR">
              <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={inputCls}>
                <option value="">Choose an SDR…</option>
                {choices.map((p) => <option key={p.id} value={p.id}>{p.clientName}</option>)}
              </select>
            </Field>
          )}
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}
