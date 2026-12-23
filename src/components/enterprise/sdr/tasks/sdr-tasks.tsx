"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, CalendarDays, Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Clock3,
  Copy, MoreHorizontal, Pencil, Plus, Trash2, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, SearchBox, SelectPill, Tabs, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import FloatingMenu from "@/components/floating-menu";
import TaskDrawer, { draftFrom, payloadFrom, type TaskDraft } from "./task-drawer";
import {
  AE_TYPE_ORDER, PRIORITY_META, PriorityPill, STATUS_META, STATUS_ORDER, TYPE_META, TYPE_ORDER, TypeChip, TypeIcon, dueLabel,
  type Task, type TaskPriority, type TaskStatus, type TaskType,
} from "./task-meta";

type Stats = {
  total: number; overdue: number; dueToday: number; upcoming: number; completedWeek: number; completedLastWeek: number;
  weekDelta: number; completed: number; completionPct: number; byPriority: Record<string, number>; byType: Record<string, number>;
};
type Resp = { tasks: Task[]; total: number; pages: number; stats: Stats; tabs: { mine: number; account: number; campaign: number }; me?: { email: string; name: string } };

const SORTS = ["Due date (earliest)", "Due date (latest)"];
const PRIORITIES = ["All priorities", "High", "Medium", "Low"];
const TYPES = ["All types", ...TYPE_ORDER.map((t) => TYPE_META[t].label)];
const AE_TYPES = ["All types", ...AE_TYPE_ORDER.map((t) => TYPE_META[t].label)];
const AE_QUICK: Array<{ type: TaskType; label: string }> = [
  { type: "email", label: "Email task" },
  { type: "call", label: "Call task" },
  { type: "preparation", label: "Meeting prep" },
  { type: "crm_update", label: "CRM update" },
  { type: "follow_up", label: "Follow-up" },
  { type: "research", label: "Research" },
];
const STAGES = ["All stages", "In Campaign", "Verified", "Net New", "DNC"];
const QUICK: Array<{ type: TaskType; label: string }> = [
  { type: "email", label: "Email task" },
  { type: "call", label: "Call task" },
  { type: "linkedin", label: "LinkedIn task" },
  { type: "meeting", label: "Meeting prep" },
  { type: "research", label: "Research" },
];
const DUE_FILTERS: Record<string, string> = { overdue: "Overdue", today: "Due today", upcoming: "Upcoming", done_week: "Completed this week" };

function StatCard({ icon: Icon, iconCls, value, label, labelCls, extra, active, onClick }: {
  icon: LucideIcon; iconCls: string; value: number; label: string; labelCls?: string; extra?: React.ReactNode; active?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className={cx("@container w-full min-w-0 text-left bg-white rounded-2xl border px-4 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors",
        active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200/80 hover:border-slate-300")}>
      <div className="flex items-center gap-4">
        <span className={cx("hidden @min-[170px]:grid w-12 h-12 rounded-xl place-items-center shrink-0", iconCls)}><Icon size={23} strokeWidth={1.8} /></span>
        <div className="min-w-0">
          <p className="text-[24px] leading-none font-bold text-slate-900 tabular-nums">{value}</p>
          <p className={cx("text-[13.5px] mt-1.5 truncate", labelCls || "text-slate-600")}>{label}</p>
          {extra}
        </div>
      </div>
    </button>
  );
}

function DeltaLine({ value }: { value: number }) {
  const up = value >= 0;
  return (
    <span className={cx("inline-flex items-center gap-1 mt-1.5 px-1.5 py-0.5 rounded-md text-[11.5px] font-semibold", up ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600")}>
      {up ? <ArrowUp size={11} strokeWidth={2.6} /> : <ArrowDown size={11} strokeWidth={2.6} />}{Math.abs(value)}% from last week
    </span>
  );
}

function Ring({ pct }: { pct: number }) {
  const size = 104, th = 10, r = (size - th) / 2, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E2E8F0" strokeWidth={th} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#22C55E" strokeWidth={th} strokeLinecap="round"
          strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[22px] font-bold text-slate-900">{pct}%</span>
    </div>
  );
}

export default function SdrTasks({ variant = "sdr", asideExtra }: { variant?: "sdr" | "ae"; asideExtra?: (reload: () => void) => ReactNode } = {}) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const ae = variant === "ae";
  const typeOrder = ae ? AE_TYPE_ORDER : TYPE_ORDER;
  const typeOptions = ae ? AE_TYPES : TYPES;
  const quick = ae ? AE_QUICK : QUICK;
  const [tab, setTab] = useState("mine");
  const [sort, setSort] = useState(SORTS[0]);
  const [priority, setPriority] = useState(PRIORITIES[0]);
  const [type, setType] = useState(TYPES[0]);
  const [stage, setStage] = useState(STAGES[0]);
  const [due, setDue] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<TaskDraft | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [menu, setMenu] = useState("");
  const [statusMenu, setStatusMenu] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((text: string, bad?: boolean) => {
    setToast({ text, bad });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = useCallback(() => {
    const typeKey = typeOrder.find((t) => TYPE_META[t].label === type) || "";
    const qs = new URLSearchParams({
      actor, tab, sort: sort === SORTS[1] ? "latest" : "earliest", page: String(page), limit: String(limit),
      tz: String(new Date().getTimezoneOffset()),
    });
    if (priority !== PRIORITIES[0]) qs.set("priority", priority.toLowerCase());
    if (typeKey) qs.set("type", typeKey);
    if (stage !== STAGES[0]) qs.set("stage", stage);
    if (due) qs.set("due", due);
    if (q) qs.set("q", q);
    return qs;
  }, [actor, tab, sort, priority, type, stage, due, q, page, limit, typeOrder]);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/tasks?${params()}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't load your tasks. Try again."); setLoading(false); return; }
      setData(j as Resp);
      setError("");
      if (page > (j.pages || 1)) setPage(j.pages || 1);
    } catch { setError("Couldn't load your tasks. Try again."); }
    setLoading(false);
  }, [actor, params, page]);

  const firstOf = async () => {
    const qs = params();
    qs.set("all", "1"); qs.delete("page");
    const j = await fetch(`/api/sdr/tasks?${qs}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Resp | null;
    return j?.tasks || null;
  };

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setSelected(new Set()); }, [tab, sort, priority, type, stage, due, q, page, limit]);

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>): Promise<boolean> {
    try {
      const r = await fetch("/api/sdr/tasks", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || "Something went wrong. Try again.", true); return false; }
      return true;
    } catch { say("Network error. Nothing was saved.", true); return false; }
  }

  async function save(d: TaskDraft): Promise<boolean> {
    const body = payloadFrom(d);
    const ok = d.id ? await send("PATCH", { id: d.id, ...body }) : await send("POST", body);
    if (ok) { setDrawer(null); say(d.id ? "Task updated." : "Task created."); void load(); }
    return ok;
  }

  async function setStatus(t: Task, status: TaskStatus) {
    setStatusMenu(""); setMenu("");
    if (t.status === status) return;
    setData((prev) => prev && { ...prev, tasks: prev.tasks.map((x) => (x.id === t.id ? { ...x, status } : x)) });
    const ok = await send("PATCH", { id: t.id, status });
    if (ok && status === "done") say("Task marked as done.");
    void load();
  }

  async function duplicate(t: Task) {
    setMenu("");
    const ok = await send("POST", {
      title: `${t.title} (copy)`, description: t.description, type: t.type, priority: t.priority, status: "not_started", dueAt: t.dueAt,
      relatedDomain: t.relatedDomain, relatedCompany: t.relatedCompany, relatedContact: t.relatedContact, projectId: t.projectId,
      scope: t.scope, campaignName: t.campaignName,
    });
    if (ok) { say("Task duplicated."); void load(); }
  }

  async function remove(t: Task) {
    setMenu(""); setConfirmDelete("");
    try {
      const r = await fetch(`/api/sdr/tasks?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || "Couldn't delete the task. Try again.", true); return; }
      say("Task deleted.");
      void load();
    } catch { say("Network error. The task wasn't deleted.", true); }
  }

  async function bulk(op: "done" | "delete") {
    const ids = Array.from(selected);
    setBulkConfirm(false);
    const ok = await send("POST", { action: "bulk", op, ids });
    if (ok) { say(op === "done" ? `${ids.length} task${ids.length === 1 ? "" : "s"} marked done` : `${ids.length} task${ids.length === 1 ? "" : "s"} deleted`); setSelected(new Set()); void load(); }
  }

  function openNew(t?: TaskType) {
    setSplitOpen(false);
    const d = draftFrom({ type: t || "email" });
    if (t === "meeting" || t === "preparation") d.title = "Prepare for meeting";
    if (t === "research") d.title = "Research account";
    if (t === "crm_update") d.title = "Update CRM after meeting";
    if (t === "follow_up") d.title = "Follow up";
    setDrawer(d);
  }

  const stats = data?.stats;
  const tasks = data?.tasks || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const filtersOn = priority !== PRIORITIES[0] || type !== TYPES[0] || stage !== STAGES[0] || !!due || !!q;
  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickDue = (k: string) => { setDue((cur) => (cur === k ? "" : k)); setPage(1); };
  const resetFilters = () => { setPriority(PRIORITIES[0]); setType(TYPES[0]); setStage(STAGES[0]); setDue(""); setSearch(""); setQ(""); setPage(1); };
  const nums = (() => {
    const span = Math.min(5, pages);
    const start = Math.max(1, Math.min(page - 2, pages - span + 1));
    return Array.from({ length: span }, (_, i) => start + i);
  })();

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Tasks</h1>
          <p className="text-[15px] text-slate-500 mt-1">{ae ? "Plan follow-ups and action items that turn conversations into closed deals." : "Plan follow-ups and action items that turn target accounts into conversations."}</p>
        </div>
        <div className="relative shrink-0">
          <div className="inline-flex rounded-xl bg-[#8B2E3A] text-white shadow-sm overflow-hidden">
            <button type="button" onClick={() => openNew()} className="inline-flex items-center gap-2 h-11 pl-4 pr-4 text-[14.5px] font-semibold hover:bg-[#70232E]">
              <Plus size={18} />Add task
            </button>
            <button type="button" aria-label="More task types" onClick={() => setSplitOpen((o) => !o)} className="h-11 px-3 border-l border-white/25 hover:bg-[#70232E]">
              <ChevronDown size={17} />
            </button>
          </div>
          {splitOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setSplitOpen(false)} />
              <div className="absolute right-0 z-40 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
                {quick.map((it) => (
                  <button key={it.type} type="button" onClick={() => openNew(it.type)}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50 text-left">
                    <TypeIcon type={it.type} size={15} />{it.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 @min-[820px]:grid-cols-3 @min-[1100px]:grid-cols-5 gap-4 mb-5">
        <StatCard icon={CheckSquare} iconCls="bg-blue-50 text-blue-600" value={stats?.total ?? 0} label="Total tasks" active={!due && !filtersOn && tab === "mine"}
          onClick={() => { resetFilters(); setTab("mine"); }} />
        <StatCard icon={Clock3} iconCls="bg-rose-50 text-rose-500" value={stats?.overdue ?? 0} label="Overdue" labelCls="text-rose-600 font-medium"
          active={due === "overdue"} onClick={() => pickDue("overdue")} />
        <StatCard icon={CalendarDays} iconCls="bg-amber-50 text-amber-500" value={stats?.dueToday ?? 0} label="Due today" active={due === "today"} onClick={() => pickDue("today")} />
        <StatCard icon={CalendarDays} iconCls="bg-indigo-50 text-indigo-500" value={stats?.upcoming ?? 0} label="Upcoming" active={due === "upcoming"} onClick={() => pickDue("upcoming")} />
        <StatCard icon={Check} iconCls="bg-emerald-50 text-emerald-500" value={stats?.completedWeek ?? 0} label="Completed this week"
          extra={stats && (stats.completedWeek > 0 || stats.completedLastWeek > 0) ? <DeltaLine value={stats.weekDelta} /> : null}
          active={due === "done_week"} onClick={() => pickDue("done_week")} />
      </div>

      <div className="grid grid-cols-1 @min-[1250px]:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        <section className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <div className="px-5 pt-3">
            <Tabs value={tab} onChange={(k) => { setTab(k); setPage(1); }} tabs={ae ? [
              { key: "mine", label: <span>My tasks</span> },
            ] : [
              { key: "mine", label: <span>My Tasks{data ? <span className="ml-1.5 text-[12px] font-medium text-slate-400">{data.tabs.mine}</span> : null}</span> },
              { key: "account", label: <span>Account Tasks{data ? <span className="ml-1.5 text-[12px] font-medium text-slate-400">{data.tabs.account}</span> : null}</span> },
              { key: "campaign", label: <span>Campaign Tasks{data ? <span className="ml-1.5 text-[12px] font-medium text-slate-400">{data.tabs.campaign}</span> : null}</span> },
            ]} />
          </div>

          <div className="px-5 pt-4 pb-3 flex items-center gap-2.5 flex-wrap @min-[1060px]:justify-end">
            {due && (
              <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl bg-[#FAEFF1] border border-[#F2D6DA] text-[13px] font-medium text-[#8B2E3A] mr-auto">
                {DUE_FILTERS[due]}
                <button type="button" onClick={() => setDue("")} aria-label="Clear"><X size={14} /></button>
              </span>
            )}
            <SelectPill value={sort} options={SORTS} onChange={(v) => { setSort(v); setPage(1); }} width={180} />
            <SelectPill value={priority === PRIORITIES[0] ? "Priority" : priority} options={PRIORITIES} onChange={(v) => { setPriority(v); setPage(1); }} width={124} />
            <SelectPill value={type === TYPES[0] ? "Task type" : type} options={typeOptions} onChange={(v) => { setType(v); setPage(1); }} width={132} />
            {!ae && <SelectPill value={stage === STAGES[0] ? "Account stage" : stage} options={STAGES} onChange={(v) => { setStage(v); setPage(1); }} width={150} />}
            <SearchBox placeholder="Search tasks" value={search} onChange={setSearch} className="w-full @min-[620px]:w-[200px]" />
          </div>

          {selected.size > 0 && (
            <div className="mx-5 mb-3 flex items-center gap-3 flex-wrap rounded-xl bg-slate-900 text-white px-4 py-2.5">
              <span className="text-[13px] font-semibold">{selected.size} selected</span>
              <button type="button" onClick={() => void bulk("done")} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[12.5px] font-semibold"><Check size={14} />Mark done</button>
              {bulkConfirm ? (
                <span className="inline-flex items-center gap-2 text-[12.5px]">
                  Delete {selected.size} task{selected.size === 1 ? "" : "s"}?
                  <button type="button" onClick={() => void bulk("delete")} className="h-8 px-3 rounded-lg bg-rose-500 hover:bg-rose-600 font-semibold">Delete</button>
                  <button type="button" onClick={() => setBulkConfirm(false)} className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 font-semibold">Cancel</button>
                </span>
              ) : (
                <button type="button" onClick={() => setBulkConfirm(true)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-rose-500 text-[12.5px] font-semibold"><Trash2 size={14} />Delete</button>
              )}
              <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-[12.5px] text-white/70 hover:text-white">Clear selection</button>
            </div>
          )}

          <div className="px-5">
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-[13px] min-w-[880px]">
                <thead>
                  <tr className="text-left text-[13px] font-semibold text-slate-600 bg-slate-50/70 border-b border-slate-200">
                    <th className="pl-4 pr-2 py-3 w-10"><SelectBox noun="tasks" rows={tasks} total={total} max={500} load={firstOf} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                    <th className="px-3 py-3">Task</th>
                    <th className="px-3 py-3">Related to</th>
                    <th className="px-3 py-3">Type</th>
                    <th className="px-3 py-3">Priority</th>
                    <th className="px-3 py-3">Due date</th>
                    <th className="px-3 py-3">Status</th>
                    {ae && <th className="px-3 py-3">Assignee</th>}
                    <th className="px-3 py-3 text-right pr-5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && !data && Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}><td colSpan={ae ? 9 : 8} className="px-4 py-4"><div className="h-6 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
                  ))}
                  {error && <tr><td colSpan={ae ? 9 : 8} className="px-4 py-10 text-center text-rose-600 text-[13px]">{error}</td></tr>}
                  {data && !error && tasks.length === 0 && (
                    <tr>
                      <td colSpan={ae ? 9 : 8} className="px-4 py-14">
                        {stats?.total === 0 ? (
                          <div className="flex flex-col items-center text-center">
                            <span className="w-16 h-16 rounded-2xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center mb-4"><ClipboardList size={30} strokeWidth={1.7} /></span>
                            <p className="text-[16px] font-bold text-slate-900">No tasks yet</p>
                            <p className="text-[13.5px] text-slate-500 mt-1 max-w-sm">Plan your follow-ups, calls and research here. Tasks with a due date appear as reminders on your day.</p>
                            <button type="button" onClick={() => openNew()} className="mt-5 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E]"><Plus size={16} />Add task</button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center text-center">
                            <p className="text-[14px] font-semibold text-slate-800">No tasks match these filters</p>
                            <button type="button" onClick={resetFilters} className="mt-3 text-[13px] font-semibold text-[#8B2E3A] hover:underline">Clear filters</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                  {tasks.map((t) => {
                    const done = t.status === "done";
                    const dl = dueLabel(t.dueAt, done);
                    return (
                      <tr key={t.id} className={cx("hover:bg-slate-50/60", selected.has(t.id) && "bg-orange-50/40")}>
                        <td className="pl-4 pr-2 py-3"><input type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={selected.has(t.id)} onChange={() => toggle(t.id)} /></td>
                        <td className="px-3 py-3 max-w-[320px]">
                          <button type="button" onClick={() => setDrawer(draftFrom(t))} className="block text-left max-w-full">
                            <span className={cx("block text-[13.5px] font-semibold truncate", done ? "text-slate-400 line-through" : "text-slate-900 hover:text-[#8B2E3A]")}>{t.title}</span>
                            {t.description && <span className="block text-[12.5px] text-slate-500 truncate">{t.description}</span>}
                          </button>
                        </td>
                        <td className="px-3 py-3 max-w-[220px]">
                          {t.relatedDomain || t.relatedCompany ? (
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Logo domain={t.relatedDomain} name={t.relatedCompany || t.relatedDomain} size={32} rounded="rounded-lg" />
                              <span className="min-w-0">
                                <span className="block text-[13.5px] font-medium text-slate-800 truncate">{t.relatedCompany || t.relatedDomain}</span>
                                {(t.relatedContact || ae) && <span className="block text-[12.5px] text-slate-500 truncate">{t.relatedContact || "Account"}</span>}
                              </span>
                            </span>
                          ) : t.campaignName ? (
                            <span className="block min-w-0">
                              <span className="block text-[13px] font-medium text-slate-700 truncate">{t.campaignName}</span>
                              <span className="block text-[12px] text-slate-500">Campaign</span>
                            </span>
                          ) : <span className="text-slate-400 pl-3">—</span>}
                        </td>
                        <td className="px-3 py-3"><TypeChip type={t.type} /></td>
                        <td className="px-3 py-3"><PriorityPill priority={t.priority} /></td>
                        <td className={cx("px-3 py-3 whitespace-nowrap text-[13.5px]", dl.urgent ? "text-rose-600 font-medium" : "text-slate-700")}>{dl.text}</td>
                        <td className="px-3 py-3 relative">
                          <button type="button" onClick={() => setStatusMenu(statusMenu === t.id ? "" : t.id)}
                            className={cx("inline-flex items-center justify-center gap-1 min-w-[96px] h-7 px-2.5 rounded-lg border text-[12.5px] font-semibold hover:brightness-95", STATUS_META[t.status].cls)}>
                            {STATUS_META[t.status].label}
                          </button>
                          {statusMenu === t.id && (
                            <>
                              <div className="fixed inset-0 z-30" onClick={() => setStatusMenu("")} />
                              <div className="absolute z-40 left-3 mt-1 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                                {STATUS_ORDER.map((s) => (
                                  <button key={s} type="button" onClick={() => void setStatus(t, s)}
                                    className="w-full flex items-center justify-between px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
                                    <span className={cx("px-2 py-0.5 rounded-md border text-[12px] font-semibold", STATUS_META[s].cls)}>{STATUS_META[s].label}</span>
                                    {s === t.status && <Check size={14} className="text-[#8B2E3A]" />}
                                  </button>
                                ))}
                              </div>
                            </>
                          )}
                        </td>
                        {ae && (
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-2"><Avatar name={data?.me?.name || user?.name || ""} size={30} /><span className="text-[13px] text-slate-700">{data?.me?.name || user?.name}</span></span>
                          </td>
                        )}
                        <td className="px-3 py-3 pr-5 text-right relative">
                          <button type="button" aria-label="Task actions" onClick={() => { setMenu(menu === t.id ? "" : t.id); setConfirmDelete(""); }}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
                          {menu === t.id && (
                            <>
                              <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                              <FloatingMenu onClose={() => setMenu("")} className="z-40 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                                {confirmDelete === t.id ? (
                                  <div className="px-3.5 py-2.5">
                                    <p className="text-[12.5px] text-slate-700 mb-2">Delete this task?</p>
                                    <div className="flex gap-2">
                                      <button type="button" onClick={() => void remove(t)} className="flex-1 h-8 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold hover:bg-rose-700">Delete</button>
                                      <button type="button" onClick={() => setConfirmDelete("")} className="flex-1 h-8 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700">Cancel</button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <button type="button" onClick={() => { setMenu(""); setDrawer(draftFrom(t)); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Pencil size={14} />Edit</button>
                                    {!done && <button type="button" onClick={() => void setStatus(t, "done")} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Check size={14} />Mark done</button>}
                                    {done && <button type="button" onClick={() => void setStatus(t, "pending")} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Clock3 size={14} />Reopen</button>}
                                    <button type="button" onClick={() => void duplicate(t)} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Copy size={14} />Duplicate</button>
                                    <button type="button" onClick={() => setConfirmDelete(t.id)} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50"><Trash2 size={14} />Delete</button>
                                  </>
                                )}
                              </FloatingMenu>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
            <span className="text-[13px] text-slate-500">
              {total === 0 ? "No tasks" : `Showing ${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total} task${total === 1 ? "" : "s"}`}
            </span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={15} /></button>
              {nums.map((n) => (
                <button key={n} type="button" onClick={() => setPage(n)}
                  className={cx("w-9 h-9 rounded-lg text-[13px] font-semibold", n === page ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "border border-slate-200 text-slate-600 hover:bg-slate-50")}>{n}</button>
              ))}
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={15} /></button>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[13px] text-slate-500">Rows per page</span>
              <SelectPill value={String(limit)} options={["10", "25", "50"]} onChange={(v) => { setLimit(Number(v)); setPage(1); }} width={84} />
            </div>
          </div>
        </section>

        <aside className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <h3 className="text-[17px] font-bold text-slate-900">Task completion</h3>
          <div className="flex items-center gap-4 mt-4 pb-5 border-b border-slate-100">
            <Ring pct={stats?.completionPct ?? 0} />
            <div className="min-w-0">
              <p className="text-[14px] text-slate-700">{stats?.completed ?? 0} of {stats?.total ?? 0} tasks completed</p>
              {stats && (stats.completedWeek > 0 || stats.completedLastWeek > 0)
                ? <DeltaLine value={stats.weekDelta} />
                : <p className="text-[12.5px] text-slate-500 mt-1">{stats?.completedWeek ?? 0} completed this week</p>}
            </div>
          </div>

          <h4 className="text-[14.5px] font-bold text-slate-900 mt-5 mb-3">Tasks by priority</h4>
          <ul className="space-y-2.5">
            {(["high", "medium", "low"] as TaskPriority[]).map((p) => (
              <li key={p}>
                <button type="button" onClick={() => { setPriority(priority === PRIORITY_META[p].label ? PRIORITIES[0] : PRIORITY_META[p].label); setPage(1); }}
                  className={cx("w-full flex items-center gap-3 text-[13.5px] rounded-lg px-1 py-0.5 hover:bg-slate-50", priority === PRIORITY_META[p].label && "bg-slate-50")}>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: PRIORITY_META[p].dot }} />
                  <span className="flex-1 text-left text-slate-700">{PRIORITY_META[p].label}</span>
                  <span className="text-slate-700 tabular-nums">{stats?.byPriority[p] ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>

          <h4 className="text-[14.5px] font-bold text-slate-900 mt-6 mb-3">Tasks by type</h4>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
            {typeOrder.map((tk) => (
              <li key={tk}>
                <button type="button" onClick={() => { setType(type === TYPE_META[tk].label ? TYPES[0] : TYPE_META[tk].label); setPage(1); }}
                  className={cx("w-full flex items-center gap-2 text-[13px] rounded-lg px-1 py-1 hover:bg-slate-50", type === TYPE_META[tk].label && "bg-slate-50")}>
                  <TypeIcon type={tk} size={14} />
                  <span className="flex-1 text-left text-slate-700 truncate">{TYPE_META[tk].label}</span>
                  <span className="text-slate-700 tabular-nums">{stats?.byType[tk] ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
          {asideExtra?.(() => void load())}
        </aside>
      </div>

      {drawer && <TaskDrawer key={drawer.id || `new-${drawer.type}`} actor={actor} initial={drawer} onClose={() => setDrawer(null)} onSave={save} types={typeOrder} hideScope={ae} />}

      {toast && (
        <div className={cx("fixed z-[90] bottom-6 right-6 flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13.5px] font-medium shadow-lg",
          toast.bad ? "bg-rose-600 text-white" : "bg-slate-900 text-white")}>
          {toast.bad ? <X size={15} /> : <Check size={15} />}{toast.text}
        </div>
      )}
    </div>
  );
}
