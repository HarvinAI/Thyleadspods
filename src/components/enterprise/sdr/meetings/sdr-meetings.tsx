"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarCheck, CalendarClock, CalendarDays, Check, CheckCircle2, ClipboardCopy, Clock, ExternalLink, Filter, Link2, Pencil, Plus,
  RotateCcw, XCircle, Ban, UserX, Building2, Users, Mail, Phone, Megaphone, Send, FileText, Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { Avatar, Delta, DemoNote, Pagination, SearchBox, TONE, cx, type Tone } from "@/components/enterprise/head/kit";
import { CloseButton, Dropdown, Kebab, Modal, Toast, useToast, type MenuItem } from "@/components/enterprise/sdr/meetings/ui";
import ScheduleDrawer, { type DrawerMode } from "@/components/enterprise/sdr/meetings/schedule-drawer";
import {
  DAY, bucketOf, demoMeetings, fmtDate, fmtLong, fmtTime, isFuture, sortMeetings, statusOf, toMeeting,
  type Ae, type ApiMeeting, type Bucket, type Meeting, type StatusLabel,
} from "@/components/enterprise/sdr/meetings/meeting-utils";

const PAGE = 8;
type TabKey = "all" | "upcoming" | "completed" | "cancelled";
type Filters = { industry: string; ae: string; source: string; status: string; range: string };
const NO_FILTERS: Filters = { industry: "", ae: "", source: "", status: "", range: "" };
const RANGES = ["Today", "Next 7 days", "This week", "This month", "Last month", "Last 30 days"];
const STATUS_LABELS: StatusLabel[] = ["Upcoming", "Confirmed", "Rescheduled", "Completed", "Awaiting outcome", "Cancelled", "No-show"];

const PILL: Record<StatusLabel, Tone> = {
  Upcoming: "blue", Confirmed: "green", Rescheduled: "amber", Completed: "green", Cancelled: "red", "No-show": "red", "Awaiting outcome": "slate",
};

function inRange(ms: number, label: string, now: number): boolean {
  if (!label) return true;
  if (!ms) return false;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const s = start.getTime();
  if (label === "Today") return ms >= s && ms < s + DAY;
  if (label === "Next 7 days") return ms >= now && ms <= now + 7 * DAY;
  if (label === "This week") {
    const ws = s - ((start.getDay() + 6) % 7) * DAY;
    return ms >= ws && ms < ws + 7 * DAY;
  }
  const d = new Date(ms);
  if (label === "This month") return d.getMonth() === start.getMonth() && d.getFullYear() === start.getFullYear();
  if (label === "Last month") {
    const lm = new Date(start.getFullYear(), start.getMonth() - 1, 1);
    return d.getMonth() === lm.getMonth() && d.getFullYear() === lm.getFullYear();
  }
  if (label === "Last 30 days") return ms >= now - 30 * DAY && ms <= now;
  return true;
}

function monthIndex(ms: number): number {
  const d = new Date(ms);
  return d.getFullYear() * 12 + d.getMonth();
}

function pctDelta(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

function StatCard({ icon: Icon, tone, value, label, children }: { icon: LucideIcon; tone: Tone; value: number; label: string; children: React.ReactNode }) {
  return (
    <div className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 py-5 min-w-0">
      <div className="flex items-start gap-4">
        <span className={cx("hidden @min-[200px]:grid w-14 h-14 rounded-2xl place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}>
          <Icon size={27} strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[28px] leading-none font-bold text-slate-900 tracking-tight">{value}</p>
          <p className="text-[14.5px] text-slate-600 mt-2 leading-tight truncate">{label}</p>
          <div className="mt-1.5 text-[13px] text-slate-500 leading-snug">{children}</div>
        </div>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: StatusLabel }) {
  const t = TONE[PILL[status]];
  return <span className={cx("inline-flex items-center px-2.5 py-1 rounded-md text-[12px] font-semibold border whitespace-nowrap", t.bg, t.fg, t.ring)}>{status}</span>;
}

function DetailRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <Icon size={16} className="text-slate-400 shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="text-[11.5px] uppercase tracking-wide text-slate-400 font-semibold">{label}</p>
        <div className="text-[14px] text-slate-800 break-words">{children}</div>
      </div>
    </div>
  );
}

export default function SdrMeetings() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const demoCompany = isDemoCompanyUser(user);
  const [now, setNow] = useState(() => Date.now());
  const [rows, setRows] = useState<Meeting[] | null>(null);
  const [demoRows, setDemoRows] = useState<Meeting[]>([]);
  const [aes, setAes] = useState<Ae[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; clientName: string }>>([]);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<TabKey>("all");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [drawer, setDrawer] = useState<{ mode: DrawerMode; meeting: Meeting | null; nonce: number } | null>(null);
  const [viewing, setViewing] = useState<Meeting | null>(null);
  const [cancelling, setCancelling] = useState<Meeting | null>(null);
  const [busyKey, setBusyKey] = useState("");
  const [highlight, setHighlight] = useState("");
  const [msg, toast] = useToast();
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/meetings?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setLoadError(j.error || "Couldn't load your meetings. Try again."); setRows([]); return; }
      setRows((Array.isArray(j.meetings) ? j.meetings : []).map((m: ApiMeeting) => toMeeting(m)));
      setAes(Array.isArray(j.aes) ? j.aes : []);
      setProjects(Array.isArray(j.projects) ? j.projects : []);
      setLoadError("");
    } catch {
      setLoadError("Network error. Couldn't load your meetings.");
      setRows([]);
    }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (demoCompany && rows && rows.length === 0 && demoRows.length === 0) setDemoRows(demoMeetings(Date.now()));
  }, [rows, demoRows.length, demoCompany]);

  useEffect(() => {
    if (!filterOpen) return;
    const onDoc = (e: MouseEvent) => { if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [filterOpen]);

  const isDemo = demoCompany && !!rows && rows.length === 0 && !loadError;
  const all = useMemo(() => sortMeetings(isDemo ? demoRows : rows || [], now), [isDemo, demoRows, rows, now]);

  const enriched = useMemo(() => all.map((m) => {
    const status = statusOf(m, now);
    return { m, status, bucket: bucketOf(status) as Bucket };
  }), [all, now]);

  const counts = useMemo(() => ({
    all: enriched.length,
    upcoming: enriched.filter((e) => e.bucket === "upcoming").length,
    completed: enriched.filter((e) => e.bucket === "completed").length,
    cancelled: enriched.filter((e) => e.bucket === "cancelled").length,
  }), [enriched]);

  const stats = useMemo(() => {
    const thisM = monthIndex(now);
    const byMonth = (pred: (e: (typeof enriched)[number]) => boolean, mi: number) =>
      enriched.filter((e) => pred(e) && e.m.at && monthIndex(e.m.at) === mi).length;
    const anyM = () => true;
    const cancelledLike = (e: (typeof enriched)[number]) => e.bucket === "cancelled" || e.status === "Rescheduled" || e.m.sdrState === "rescheduled";
    const noShow = enriched.filter((e) => e.status === "No-show").length;
    const completed = counts.completed;
    return {
      total: enriched.length,
      totalDelta: pctDelta(byMonth(anyM, thisM), byMonth(anyM, thisM - 1)),
      thisMonth: byMonth(anyM, thisM),
      completed,
      showRate: completed + noShow > 0 ? Math.round((completed / (completed + noShow)) * 100) : null,
      next7: enriched.filter((e) => e.bucket === "upcoming" && e.m.at >= now - 30 * 60_000 && e.m.at <= now + 7 * DAY).length,
      cancelled: enriched.filter(cancelledLike).length,
      cancelledDelta: pctDelta(byMonth(cancelledLike, thisM), byMonth(cancelledLike, thisM - 1)),
    };
  }, [enriched, counts.completed, now]);

  const options = useMemo(() => {
    const ind = new Set<string>(), src = new Set<string>(), ae = new Map<string, string>();
    for (const { m } of enriched) {
      if (m.industry) ind.add(m.industry);
      if (m.source) src.add(m.source);
      if (m.aeEmail || m.aeName) ae.set(m.aeEmail || m.aeName, m.aeName || m.aeEmail);
    }
    return { industries: Array.from(ind).sort(), sources: Array.from(src).sort(), aes: Array.from(ae.entries()).sort((a, b) => a[1].localeCompare(b[1])) };
  }, [enriched]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return enriched.filter((e) => {
      if (tab !== "all" && e.bucket !== tab) return false;
      if (filters.industry && e.m.industry !== filters.industry) return false;
      if (filters.source && e.m.source !== filters.source) return false;
      if (filters.ae && (e.m.aeEmail || e.m.aeName) !== filters.ae) return false;
      if (filters.status && e.status !== filters.status) return false;
      if (filters.range && !inRange(e.m.at, filters.range, now)) return false;
      if (!needle) return true;
      return [e.m.company, e.m.prospect, e.m.title, e.m.email, e.m.aeName, e.m.industry, e.m.notes, e.m.source, e.m.campaign]
        .some((v) => (v || "").toLowerCase().includes(needle));
    });
  }, [enriched, tab, filters, q, now]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const safePage = Math.min(page, pages);
  const shown = filtered.slice((safePage - 1) * PAGE, safePage * PAGE);
  const activeFilters = Object.values(filters).filter(Boolean).length;

  useEffect(() => { setPage(1); }, [tab, filters, q]);

  useEffect(() => {
    if (!highlight) return;
    const idx = filtered.findIndex((e) => e.m.key === highlight);
    if (idx < 0) return;
    const target = Math.floor(idx / PAGE) + 1;
    if (target !== safePage) { setPage(target); return; }
    const t1 = setTimeout(() => document.getElementById(`sdr-meeting-${highlight}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    const t2 = setTimeout(() => setHighlight(""), 4500);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [highlight, filtered, safePage]);

  function upsert(m: Meeting) {
    if (!m.real) {
      setDemoRows((list) => list.map((x) => (x.key === m.key ? m : x)));
      return;
    }
    setRows((list) => {
      const cur = list || [];
      return cur.some((x) => x.key === m.key) ? cur.map((x) => (x.key === m.key ? m : x)) : [m, ...cur];
    });
  }

  async function act(m: Meeting, action: "complete" | "cancel" | "confirm" | "noshow", okText: string) {
    if (!m.real) {
      const next: Meeting = action === "complete" ? { ...m, status: "done", sdrState: m.sdrState === "cancelled" ? "" : m.sdrState }
        : action === "cancel" ? { ...m, sdrState: "cancelled" }
        : action === "confirm" ? { ...m, sdrState: "confirmed" }
        : { ...m, status: "noShow" };
      upsert(next);
      toast("ok", `${okText} (sample meeting, not saved)`);
      return;
    }
    setBusyKey(m.key);
    try {
      const r = await fetch("/api/sdr/meetings", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId: m.projectId, id: m.id, action }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.meeting) { toast("err", j.error || "Couldn't update the meeting. Try again."); return; }
      upsert(toMeeting(j.meeting));
      toast("ok", okText);
    } catch {
      toast("err", "Network error. Nothing was changed.");
    } finally {
      setBusyKey("");
    }
  }

  async function copyLink(m: Meeting) {
    if (!m.link) { toast("err", "This meeting has no link yet. Edit it to add one."); return; }
    try {
      await navigator.clipboard.writeText(m.link);
      toast("ok", "Meeting link copied.");
    } catch {
      toast("err", "Couldn't copy. Your browser blocked clipboard access.");
    }
  }

  function join(m: Meeting) {
    if (!m.real) { toast("ok", "This is a sample meeting, so there's no call to join."); return; }
    if (!m.link) { toast("err", "This meeting has no link yet. Edit it to add one."); return; }
    window.open(m.link, "_blank", "noopener,noreferrer");
  }

  const openDrawer = (mode: DrawerMode, meeting: Meeting | null) => setDrawer({ mode, meeting, nonce: Date.now() });

  function menuFor(m: Meeting, status: StatusLabel): MenuItem[] {
    const b = bucketOf(status);
    return [
      { label: "View details", icon: FileText, onClick: () => setViewing(m) },
      { label: "Edit", icon: Pencil, onClick: () => openDrawer("edit", m) },
      { label: "Reschedule", icon: CalendarClock, onClick: () => openDrawer("reschedule", m) },
      { label: "Mark confirmed", icon: Check, onClick: () => act(m, "confirm", "Marked as confirmed"), hidden: b !== "upcoming" || status === "Confirmed" },
      { label: "Mark completed", icon: CheckCircle2, onClick: () => act(m, "complete", "Marked as completed"), hidden: status === "Completed" },
      { label: "Mark no-show", icon: UserX, onClick: () => act(m, "noshow", "Marked as no-show"), hidden: isFuture(m, now) || status === "No-show" || status === "Completed" || status === "Cancelled" },
      { label: "Copy link", icon: ClipboardCopy, onClick: () => copyLink(m), hidden: !m.link || !m.real },
      { label: "Cancel meeting", icon: Ban, onClick: () => setCancelling(m), danger: true, hidden: status === "Cancelled" || status === "Completed" },
    ];
  }

  function linkCell(m: Meeting, status: StatusLabel) {
    const b = bucketOf(status);
    if (b === "cancelled") {
      return <button type="button" onClick={() => openDrawer("reschedule", m)} className="h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:border-[#8B2E3A] hover:text-[#8B2E3A]">Reschedule</button>;
    }
    if (b === "upcoming" && m.link) {
      return (
        <button type="button" onClick={() => join(m)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-blue-200 bg-white text-[12.5px] font-semibold text-blue-600 hover:bg-blue-50">
          <Link2 size={14} />Join
        </button>
      );
    }
    return <button type="button" onClick={() => setViewing(m)} className="h-8 px-3.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-semibold text-blue-600 hover:bg-blue-50">View</button>;
  }

  const TABS: Array<{ key: TabKey; label: string; n: number }> = [
    { key: "all", label: "All meetings", n: counts.all },
    { key: "upcoming", label: "Upcoming", n: counts.upcoming },
    { key: "completed", label: "Completed", n: counts.completed },
    { key: "cancelled", label: "Cancelled", n: counts.cancelled },
  ];

  const loading = rows === null;
  const viewStatus = viewing ? statusOf(viewing, now) : null;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Meetings</h1>
          <p className="text-[15px] text-slate-500 mt-1">Schedule, track and manage meetings as they move into your pipeline.</p>
        </div>
        <button type="button" onClick={() => openDrawer("create", null)}
          className="inline-flex items-center gap-2 h-12 px-6 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm">
          <Plus size={19} strokeWidth={2.4} />Schedule a Meeting
        </button>
      </div>

      {loadError && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700 flex items-center justify-between gap-3">
        <span>{loadError}</span>
        <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button>
      </div>}

      <div className="grid grid-cols-2 @min-[1060px]:grid-cols-4 gap-4 mb-5">
        <StatCard icon={CalendarDays} tone="orange" value={stats.total} label="Meetings scheduled">
          {stats.totalDelta !== null ? <Delta value={stats.totalDelta} suffix="%" plain="vs last month" /> : <span>{stats.thisMonth} this month</span>}
        </StatCard>
        <StatCard icon={Check} tone="green" value={stats.completed} label="Completed">
          {stats.showRate !== null ? `${stats.showRate}% show rate` : "No meetings held yet"}
        </StatCard>
        <StatCard icon={Clock} tone="amber" value={stats.next7} label="Upcoming">Next 7 days</StatCard>
        <StatCard icon={XCircle} tone="red" value={stats.cancelled} label="Cancelled or rescheduled">
          {stats.cancelledDelta !== null ? <Delta value={stats.cancelledDelta} suffix="%" plain="vs last month" invert /> : <span>Cancelled, no-shows and moved</span>}
        </StatCard>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-end justify-between gap-x-4 gap-y-3 flex-wrap px-5 pt-3 border-b border-slate-200">
          <div className="flex items-center gap-7 overflow-x-auto">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)}
                className={cx("relative py-3.5 text-[14px] font-semibold whitespace-nowrap transition-colors", tab === t.key ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
                {t.label} ({t.n})
                {tab === t.key && <span className="absolute left-0 right-0 -bottom-px h-[2.5px] bg-[#8B2E3A] rounded" />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2.5 pb-2.5 w-full @min-[1060px]:w-auto">
            <SearchBox placeholder="Search meetings, accounts or prospects" value={q} onChange={setQ} className="flex-1 @min-[1060px]:w-[320px]" />
            <div ref={filterRef} className="relative">
              <button type="button" onClick={() => { setDraft(filters); setFilterOpen((o) => !o); }}
                className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-[13.5px] font-semibold",
                  activeFilters ? "border-[#8B2E3A] text-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-200 text-slate-700 bg-white hover:bg-slate-50")}>
                <Filter size={15} />Filters{activeFilters > 0 && <span className="ml-0.5 min-w-5 h-5 px-1 rounded-full bg-[#8B2E3A] text-white text-[11px] grid place-items-center">{activeFilters}</span>}
              </button>
              {filterOpen && (
                <div className="absolute right-0 top-full mt-2 z-40 w-[320px] bg-white border border-slate-200 rounded-2xl shadow-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[14px] font-bold text-slate-900">Filter meetings</p>
                    <button type="button" onClick={() => setDraft(NO_FILTERS)} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>
                  </div>
                  {([
                    ["industry", "Industry", options.industries.map((v) => ({ value: v, label: v }))],
                    ["ae", "AE", options.aes.map(([value, label]) => ({ value, label }))],
                    ["source", "Source", options.sources.map((v) => ({ value: v, label: v }))],
                    ["status", "Status", STATUS_LABELS.map((v) => ({ value: v, label: v }))],
                    ["range", "Date", RANGES.map((v) => ({ value: v, label: v }))],
                  ] as Array<[keyof Filters, string, Array<{ value: string; label: string }>]>).map(([key, label, opts]) => (
                    <div key={key} className="mb-3">
                      <p className="text-[12px] font-semibold text-slate-500 mb-1">{label}</p>
                      <Dropdown value={draft[key]} onChange={(v) => setDraft((d) => ({ ...d, [key]: v === "__any" ? "" : v }))}
                        options={[{ value: "__any", label: key === "range" ? "Any date" : `All ${label === "AE" ? "AEs" : label.toLowerCase() === "status" ? "statuses" : label.toLowerCase() === "industry" ? "industries" : "sources"}` }, ...opts]}
                        placeholder={key === "range" ? "Any date" : "All"} />
                    </div>
                  ))}
                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setFilterOpen(false)} className="h-9 px-4 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                    <button type="button" onClick={() => { setFilters(draft); setFilterOpen(false); }} className="h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E]">Apply</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {activeFilters > 0 && (
          <div className="px-5 pt-3 flex items-center gap-2 flex-wrap">
            {(Object.keys(filters) as Array<keyof Filters>).filter((k) => filters[k]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-lg bg-slate-100 text-[12px] text-slate-700">
                {k === "ae" ? options.aes.find(([v]) => v === filters.ae)?.[1] || filters.ae : filters[k]}
                <button type="button" aria-label="Remove filter" onClick={() => setFilters((f) => ({ ...f, [k]: "" }))} className="text-slate-400 hover:text-slate-700"><XCircle size={14} /></button>
              </span>
            ))}
            <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-[12px] font-semibold text-[#8B2E3A] hover:underline">Clear filters</button>
          </div>
        )}

        <div className="overflow-x-auto px-2 pt-2">
          <table className="w-full text-[13.5px] min-w-[1080px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50/70">
                <th className="px-3 py-3 font-semibold rounded-l-lg">Date and time</th>
                <th className="px-3 py-3 font-semibold">Account and prospect</th>
                <th className="px-3 py-3 font-semibold">Industry</th>
                <th className="px-3 py-3 font-semibold">AE</th>
                <th className="px-3 py-3 font-semibold">Source</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-3 py-3 font-semibold">Meeting link</th>
                <th className="px-3 py-3 font-semibold">Notes</th>
                <th className="px-3 py-3 rounded-r-lg w-12"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && Array.from({ length: 5 }).map((_, i) => (
                <tr key={`sk${i}`}><td colSpan={9} className="px-3 py-4"><div className="h-9 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
              ))}
              {!loading && shown.length === 0 && all.length === 0 && (
                <tr><td colSpan={9} className="px-3 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No meetings yet</p>
                  <p className="text-[13px] text-slate-500 mt-1">Meetings you book with prospects will appear here.</p>
                  <button type="button" onClick={() => openDrawer("create", null)} className="mt-3 text-[13px] font-semibold text-[#8B2E3A] hover:text-[#70232E]">Schedule a meeting</button>
                </td></tr>
              )}
              {!loading && shown.length === 0 && all.length > 0 && (
                <tr><td colSpan={9} className="px-3 py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-700">No meetings match your filters</p>
                  <p className="text-[13px] text-slate-500 mt-1">Try another tab, clear the search or filters, or schedule a new meeting.</p>
                </td></tr>
              )}
              {!loading && shown.map(({ m, status }) => (
                <tr key={m.key} id={`sdr-meeting-${m.key}`}
                  className={cx("align-middle transition-colors", highlight === m.key ? "bg-orange-50 ring-2 ring-inset ring-[#8B2E3A]/40" : "hover:bg-slate-50/60", busyKey === m.key && "opacity-60")}>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <p className="text-slate-800">{fmtDate(m.at)}</p>
                    <p className="text-slate-500">{fmtTime(m.at)}</p>
                  </td>
                  <td className="px-3 py-3 max-w-[230px]">
                    <p className="font-bold text-slate-900 truncate">{m.company || "—"}</p>
                    <p className="text-slate-600 truncate">{m.prospect}</p>
                    {m.title && <p className="text-slate-500 truncate">{m.title}</p>}
                  </td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{m.industry || <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {m.aeName ? <span className="inline-flex items-center gap-2.5"><Avatar name={m.aeName} size={34} /><span className="text-slate-700">{m.aeName}</span></span>
                      : <span className="text-slate-400">Unassigned</span>}
                  </td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{m.source}</td>
                  <td className="px-3 py-3"><StatusPill status={status} /></td>
                  <td className="px-3 py-3 whitespace-nowrap">{linkCell(m, status)}</td>
                  <td className="px-3 py-3 max-w-[220px]"><p className="text-slate-600 truncate" title={m.notes}>{m.notes || <span className="text-slate-400">—</span>}</p></td>
                  <td className="px-2 py-3 text-right"><Kebab items={menuFor(m, status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 pb-4">
          <Pagination page={safePage} pages={pages} onChange={setPage}
            summary={filtered.length ? `Showing ${(safePage - 1) * PAGE + 1}–${Math.min(filtered.length, safePage * PAGE)} of ${filtered.length} meetings` : "No meetings"} />
          {isDemo && <DemoNote>These are sample meetings. They&apos;ll be replaced once you schedule your first real meeting.</DemoNote>}
        </div>
      </section>

      {drawer && (
        <ScheduleDrawer key={drawer.nonce} mode={drawer.mode} meeting={drawer.meeting} aes={aes} projects={projects} meetings={all} actor={actor} now={now}
          onClose={() => setDrawer(null)}
          onSaved={(m) => { upsert(m); if (m.real && isDemo) setTab("all"); }}
          onView={(key) => { setTab("all"); setFilters(NO_FILTERS); setQ(""); setHighlight(key); }}
          toast={toast} />
      )}

      {viewing && viewStatus && (
        <Modal onClose={() => setViewing(null)} width={560} label="Meeting details">
          <div className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-[19px] font-bold text-slate-900">{viewing.company || viewing.prospect}</h3>
                  <StatusPill status={viewStatus} />
                </div>
                <p className="text-[13.5px] text-slate-500 mt-0.5">{fmtLong(viewing.at, viewing.durationMin)}</p>
              </div>
              <CloseButton onClick={() => setViewing(null)} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-x-6">
              <DetailRow icon={Users} label="Prospect">{viewing.prospect}{viewing.title ? <span className="block text-[12.5px] text-slate-500">{viewing.title}</span> : null}</DetailRow>
              <DetailRow icon={Building2} label="Industry">{viewing.industry || "—"}</DetailRow>
              <DetailRow icon={Mail} label="Email"><span className="break-all">{viewing.email || "—"}</span></DetailRow>
              <DetailRow icon={Phone} label="Phone">{viewing.phone || "—"}</DetailRow>
              <DetailRow icon={Users} label="AE">{viewing.aeName || "Unassigned"}</DetailRow>
              <DetailRow icon={Send} label="Source">{viewing.source}</DetailRow>
              <DetailRow icon={Megaphone} label="Campaign">{viewing.campaign || "—"}</DetailRow>
              <DetailRow icon={Video} label="Platform">{viewing.platform || "—"}</DetailRow>
            </div>
            <DetailRow icon={Link2} label="Meeting link">
              {viewing.link && viewing.real ? <a href={viewing.link} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline break-all inline-flex items-center gap-1">{viewing.link}<ExternalLink size={13} /></a> : "—"}
            </DetailRow>
            {viewing.rescheduledFrom && <DetailRow icon={RotateCcw} label="Moved from">{viewing.rescheduledFrom}</DetailRow>}
            <DetailRow icon={FileText} label="Notes"><span className="whitespace-pre-wrap">{viewing.notes || "—"}</span></DetailRow>
            <div className="mt-5 flex justify-end gap-2.5 flex-wrap">
              {viewing.link && bucketOf(viewStatus) === "upcoming" && (
                <button type="button" onClick={() => join(viewing)} className="h-10 px-4 rounded-xl border border-blue-200 text-[13.5px] font-semibold text-blue-600 hover:bg-blue-50 inline-flex items-center gap-1.5"><Link2 size={15} />Join</button>
              )}
              <button type="button" onClick={() => { const m = viewing; setViewing(null); openDrawer("reschedule", m); }} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"><CalendarCheck size={15} />Reschedule</button>
              <button type="button" onClick={() => { const m = viewing; setViewing(null); openDrawer("edit", m); }} className="h-10 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E] inline-flex items-center gap-1.5"><Pencil size={15} />Edit</button>
            </div>
          </div>
        </Modal>
      )}

      {cancelling && (
        <Modal onClose={() => setCancelling(null)} width={440} label="Cancel meeting">
          <div className="p-6">
            <h3 className="text-[17px] font-bold text-slate-900">Cancel this meeting?</h3>
            <p className="text-[13.5px] text-slate-600 mt-2 leading-relaxed">
              {cancelling.prospect}{cancelling.company ? ` (${cancelling.company})` : ""} on {fmtLong(cancelling.at, cancelling.durationMin)} will move to Cancelled. You can reschedule it later.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button type="button" onClick={() => setCancelling(null)} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Keep meeting</button>
              <button type="button" onClick={() => { const m = cancelling; setCancelling(null); void act(m, "cancel", "Meeting cancelled"); }}
                className="h-10 px-4 rounded-xl bg-rose-600 text-white text-[13.5px] font-semibold hover:bg-rose-700">Cancel meeting</button>
            </div>
          </div>
        </Modal>
      )}

      <Toast msg={msg} />
    </div>
  );
}
