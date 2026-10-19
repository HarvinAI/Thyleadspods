"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown, CalendarCheck, CalendarDays, Check, ChevronDown, Clock, MoreHorizontal, Pencil, UserCheck,
  UserX, Users, X, History, StickyNote, CalendarX,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import {
  Avatar, Card, Donut, ExportButton, HBars, Legend, Page, PageHeader, Pagination, SearchBox, SelectPill,
  TONE, ViewLink, cx, type Tone,
} from "@/components/enterprise/head/kit";
import { DEMO_AES, DEMO_CAMPAIGNS, REJECTION_REASONS } from "@/lib/enterprise/head-demo";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";
import { demoMeetings, fromDetail, statusOf, type HeadMeeting, type MeetingStatusLabel } from "@/lib/enterprise/head-demo-meetings";
import InteractionsDrawer from "@/components/enterprise/head/meetings/interactions-drawer";
import FloatingMenu from "@/components/floating-menu";

type KpiKey = "all" | "accepted" | "rejected" | "held" | "upcoming";
type Ae = { email: string; name: string };

const PAGE = 8;
const DAY = 86_400_000;
const RANGES = ["All dates", "Today", "This week", "This month", "Last 30 days", "Next 7 days"];
const REASON_COLORS = ["#EF4444", "#F87171", "#FCA5A5", "#FECACA", "#CBD5E1", "#E2E8F0"];

const STATUS_STYLE: Record<MeetingStatusLabel, { tone: Tone; icon: LucideIcon }> = {
  Accepted: { tone: "green", icon: Check },
  Rejected: { tone: "red", icon: X },
  Held: { tone: "blue", icon: CalendarCheck },
  Scheduled: { tone: "purple", icon: Clock },
  "No-show": { tone: "amber", icon: CalendarX },
};

function fmtWhen(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  return `${date}, ${time}`;
}

function inRange(ms: number, label: string, now: number): boolean {
  if (label === "All dates") return true;
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const s = start.getTime();
  if (label === "Today") return ms >= s && ms < s + DAY;
  if (label === "This week") {
    const dow = (start.getDay() + 6) % 7;
    const ws = s - dow * DAY;
    return ms >= ws && ms < ws + 7 * DAY;
  }
  if (label === "This month") {
    const m = new Date(now);
    return new Date(ms).getMonth() === m.getMonth() && new Date(ms).getFullYear() === m.getFullYear();
  }
  if (label === "Last 30 days") return ms >= now - 30 * DAY && ms <= now;
  if (label === "Next 7 days") return ms >= now && ms <= now + 7 * DAY;
  return true;
}

function FilterTile({ icon: Icon, tone, value, label, sub, active, onClick }: {
  icon: LucideIcon; tone: Tone; value: number; label: string; sub: React.ReactNode; active: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("@container min-w-0 text-left bg-white rounded-2xl border px-3.5 py-3.5 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        active ? "border-[#C94C1E] ring-2 ring-[#C94C1E]/15" : "border-slate-200/80 hover:border-slate-300")}>
      <div className="flex items-start gap-3">
        <span className={cx("hidden @min-[175px]:grid w-10 h-10 rounded-xl place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}><Icon size={19} strokeWidth={1.9} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[21px] leading-none font-bold text-slate-900">{value}</p>
          <p className="text-[12.5px] text-slate-600 mt-1.5 leading-tight">{label}</p>
          <p className="text-[11.5px] text-slate-500 mt-1 leading-snug">{sub}</p>
        </div>
      </div>
    </button>
  );
}

function StatusPill({ status }: { status: MeetingStatusLabel }) {
  const s = STATUS_STYLE[status];
  const Icon = s.icon;
  return (
    <span className={cx("inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-semibold border", TONE[s.tone].bg, TONE[s.tone].fg, TONE[s.tone].ring)}>
      <Icon size={11} strokeWidth={2.5} />{status}
    </span>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/30" onClick={onClose} />
      <div className="fixed z-[71] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        {children}
      </div>
    </>
  );
}

export default function MeetingsScreen() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const demoCo = isDemoCompanyUser(user);
  const [rows, setRows] = useState<HeadMeeting[] | null>(null);
  const [aes, setAes] = useState<Ae[]>([]);
  const [kpi, setKpi] = useState<KpiKey>("all");
  const [q, setQ] = useState("");
  const [sdr, setSdr] = useState("All SDRs");
  const [campaign, setCampaign] = useState("All Campaigns");
  const [ae, setAe] = useState("All AEs");
  const [range, setRange] = useState("All dates");
  const [outcomeRange, setOutcomeRange] = useState("This Month");
  const [sort, setSort] = useState<"date" | "ae">("date");
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState("");
  const [drawer, setDrawer] = useState<HeadMeeting | null>(null);
  const [assigning, setAssigning] = useState<HeadMeeting | null>(null);
  const [noting, setNoting] = useState<HeadMeeting | null>(null);
  const [noteText, setNoteText] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bulkAssign, setBulkAssign] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [now] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const enc = encodeURIComponent(actor);
      const [pRes, dRes, aRes] = await Promise.all([
        fetch(`/api/projects?actor=${enc}`, { cache: "no-store" }),
        fetch(`/api/details?actor=${enc}`, { cache: "no-store" }),
        fetch(`/api/enterprise/aes?actor=${enc}`, { cache: "no-store" }),
      ]);
      const pj = pRes.ok ? await pRes.json() : { projects: [] };
      const dj = dRes.ok ? await dRes.json() : { details: {} };
      const aj = aRes.ok ? await aRes.json() : { aes: [] };
      const aeList: Ae[] = (Array.isArray(aj.aes) ? aj.aes : []).map((a: Ae) => ({ email: String(a.email || "").toLowerCase(), name: a.name || a.email }));
      setAes(aeList);
      const aeNames = new Map(aeList.map((a) => [a.email, a.name]));
      const projName = new Map<string, string>((Array.isArray(pj.projects) ? pj.projects : []).map((p: { id: string; clientName?: string }) => [p.id, p.clientName || ""]));
      const out: HeadMeeting[] = [];
      for (const [pid, list] of Object.entries((dj.details || {}) as Record<string, Array<Record<string, unknown>>>)) {
        if (projName.size > 0 && !projName.has(pid)) continue;
        for (const d of list) {
          const m = fromDetail(pid, projName.get(pid) || "", d, aeNames);
          if (m) out.push(m);
        }
      }
      setRows(isDemoLogin(actor) ? [...out, ...demoMeetings()] : out.length > 0 ? out : demoCo ? demoMeetings() : []);
    } catch {
      if (demoCo) setRows(demoMeetings());
      else { setRows([]); setError("Couldn't load meetings — check your connection and refresh."); }
    }
  }, [actor, demoCo]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const all = useMemo(() => (rows || []).filter((m) => !m.cancelled), [rows]);
  const isDemo = all.length > 0 && !all[0].real;

  const counts = useMemo(() => {
    const booked = all.length;
    const accepted = all.filter((m) => m.decision === "accepted").length;
    const rejected = all.filter((m) => m.decision === "rejected").length;
    const pending = all.filter((m) => m.decision === "pending").length;
    const held = all.filter((m) => m.held).length;
    const upcoming = all.filter((m) => m.at >= now && m.at <= now + 7 * DAY && m.decision !== "rejected").length;
    return { booked, accepted, rejected, pending, held, upcoming };
  }, [all, now]);

  const sdrOptions = useMemo(() => ["All SDRs", ...Array.from(new Set(all.map((m) => m.sdr).filter(Boolean))).sort()], [all]);
  const campaignOptions = useMemo(() => {
    const names = Array.from(new Set(all.map((m) => m.campaign).filter(Boolean)));
    return ["All Campaigns", ...(names.length ? names.sort() : demoCo ? DEMO_CAMPAIGNS.map((c) => c.name) : [])];
  }, [all, demoCo]);
  const aeOptions = useMemo(() => ["All AEs", ...Array.from(new Set(all.map((m) => m.ae).filter(Boolean))).sort()], [all]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = all.filter((m) => {
      if (kpi === "accepted" && m.decision !== "accepted") return false;
      if (kpi === "rejected" && m.decision !== "rejected") return false;
      if (kpi === "held" && !m.held) return false;
      if (kpi === "upcoming" && !(m.at >= now && m.at <= now + 7 * DAY && m.decision !== "rejected")) return false;
      if (sdr !== "All SDRs" && m.sdr !== sdr) return false;
      if (campaign !== "All Campaigns" && m.campaign !== campaign) return false;
      if (ae !== "All AEs" && m.ae !== ae) return false;
      if (!inRange(m.at, range, now)) return false;
      if (needle && ![m.prospect, m.company, m.email, m.sdr, m.ae, m.campaign, m.notes].join(" ").toLowerCase().includes(needle)) return false;
      return true;
    });
    return list.sort((a, b) => (sort === "ae" ? (a.ae || "~").localeCompare(b.ae || "~") || b.at - a.at : b.at - a.at));
  }, [all, kpi, sdr, campaign, ae, range, q, sort, now]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, pages);
  const visible = filtered.slice((cur - 1) * PAGE, cur * PAGE);
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const outcomeRows = useMemo(() => {
    if (outcomeRange === "All time" || (isDemo && outcomeRange === "This Month")) return all;
    const label = outcomeRange === "This Month" ? "This month" : outcomeRange === "This Week" ? "This week" : "Last 30 days";
    return all.filter((m) => inRange(m.at, label, now));
  }, [all, outcomeRange, now, isDemo]);
  const outcome = useMemo(() => {
    const a = outcomeRows.filter((m) => m.decision === "accepted").length;
    const r = outcomeRows.filter((m) => m.decision === "rejected").length;
    const p = outcomeRows.filter((m) => m.decision === "pending").length;
    return { a, r, p, total: a + r + p };
  }, [outcomeRows]);

  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of all) if (row.decision === "rejected" && row.reason) m.set(row.reason, (m.get(row.reason) || 0) + 1);
    const list = Array.from(m.entries()).map(([label, count]) => ({ label, count })).sort((x, y) => y.count - x.count);
    if (list.length === 0) return demoCo ? REJECTION_REASONS.slice(0, 4).map((r) => ({ label: r.label, count: r.count })) : [];
    return list.slice(0, 5);
  }, [all, demoCo]);
  const reasonTotal = reasons.reduce((s, r) => s + r.count, 0) || 1;

  const patchLocal = (key: string, patch: Partial<HeadMeeting>) => {
    setRows((prev) => (prev || []).map((m) => (m.key === key ? { ...m, ...patch } : m)));
  };

  const save = async (m: HeadMeeting, data: Record<string, unknown>, local: Partial<HeadMeeting>) => {
    setError("");
    patchLocal(m.key, local);
    if (!m.real) return;
    try {
      const res = await fetch("/api/details", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: m.projectId, detailId: m.detailId, data, actor }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || "Could not save that change");
        void load();
      }
    } catch {
      setError("Network error — could not save");
      void load();
    }
  };

  const runBulk = async (list: HeadMeeting[], label: string, data: Record<string, unknown>, local: (m: HeadMeeting) => Partial<HeadMeeting>) => {
    setError(""); setNotice(""); setBulkBusy(true);
    let ok = 0;
    const failures: string[] = [];
    for (const m of list) {
      if (!m.real) { patchLocal(m.key, local(m)); ok += 1; continue; }
      try {
        const res = await fetch("/api/details", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: m.projectId, detailId: m.detailId, data, actor }),
        });
        if (res.ok) { patchLocal(m.key, local(m)); ok += 1; }
        else {
          const j = await res.json().catch(() => ({}));
          failures.push(`${m.prospect}: ${j.error || "couldn't be updated"}`);
        }
      } catch {
        failures.push(`${m.prospect}: network error`);
      }
    }
    setBulkBusy(false);
    if (ok) setNotice(`${label} — ${ok} meeting${ok === 1 ? "" : "s"} updated.`);
    if (failures.length) setError(failures.slice(0, 3).join(" · ") + (failures.length > 3 ? ` · +${failures.length - 3} more` : ""));
    setPicked(new Set());
    if (failures.length) void load();
  };

  const pickedRows = all.filter((m) => picked.has(m.key));

  const assign = (m: HeadMeeting, a: Ae) => {
    void save(m, { assignedAe: a.email, assignedAeName: a.name }, { ae: a.name, aeEmail: a.email, decision: m.decision === "rejected" ? "rejected" : "accepted" });
    setAssigning(null);
  };

  const addNote = (m: HeadMeeting) => {
    const text = noteText.trim();
    if (!text) return;
    const entry = { by: actor, byName: user?.name || actor, text, at: new Date().toISOString() };
    const raw = m.noteLog.map((n) => ({ by: n.by, byName: n.by, text: n.text, at: n.at ? new Date(n.at).toISOString() : new Date().toISOString() }));
    void save(m, { notes: [...raw, entry] }, { notes: text, noteLog: [...m.noteLog, { by: entry.byName, text, at: Date.now() }] });
    setNoting(null);
    setNoteText("");
  };

  const exportCsv = (list: HeadMeeting[] = filtered, name = "meetings.csv") => {
    const head = ["Date & Time", "Prospect", "Account", "Email", "SDR", "Campaign", "AE", "Status", "Outcome / Notes"];
    const lines = [head, ...list.map((m) => [fmtWhen(m.at), m.prospect, m.company, m.email, m.sdr, m.campaign, m.ae, statusOf(m, now), m.notes])]
      .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  };

  const toggleKpi = (k: KpiKey) => { setKpi((c) => (c === k ? "all" : k)); setPage(1); };
  const allPicked = visible.length > 0 && visible.every((m) => picked.has(m.key));
  const aeChoices: Ae[] = aes.length > 0 ? aes : demoCo ? DEMO_AES.map((n) => ({ email: "", name: n })) : [];
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

  return (
    <Page>
      <PageHeader icon={CalendarDays} tone="blue" title="Meetings"
        subtitle="Track meetings booked by your team, monitor AE acceptance, and ensure meeting quality."
        right={<ExportButton onClick={() => exportCsv()} />} />

      {error && <p className="mb-4 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-100 text-[13px] text-rose-700">{error}</p>}
      {notice && <p className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-100 text-[13px] text-emerald-700 flex items-center justify-between gap-3">{notice}<button type="button" onClick={() => setNotice("")} className="text-emerald-600 hover:text-emerald-800" aria-label="Dismiss"><X size={14} /></button></p>}

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1250px]:grid-cols-5 gap-4">
            <FilterTile icon={CalendarDays} tone="blue" value={counts.booked} label="Meetings Booked" active={kpi === "all"} onClick={() => { setKpi("all"); setPage(1); }}
              sub={demoCo ? <span className="text-emerald-600 font-semibold">↑ 12% <span className="text-slate-500 font-normal">vs last month</span></span> : <span>All time</span>} />
            <FilterTile icon={Check} tone="green" value={counts.accepted} label="Accepted by AEs" active={kpi === "accepted"} onClick={() => toggleKpi("accepted")}
              sub={<><span className="text-emerald-600 font-semibold">{pct(counts.accepted, counts.booked)}%</span> acceptance rate</>} />
            <FilterTile icon={X} tone="red" value={counts.rejected} label="Rejected by AEs" active={kpi === "rejected"} onClick={() => toggleKpi("rejected")}
              sub={<><span className="text-rose-600 font-semibold">{pct(counts.rejected, counts.booked)}%</span> rejection rate</>} />
            <FilterTile icon={Clock} tone="amber" value={counts.held} label="Meetings Held" active={kpi === "held"} onClick={() => toggleKpi("held")}
              sub={<><span className="text-emerald-600 font-semibold">{pct(counts.held, counts.booked)}%</span> show rate</>} />
            <FilterTile icon={Users} tone="blue" value={counts.upcoming} label="Upcoming Meetings" active={kpi === "upcoming"} onClick={() => toggleKpi("upcoming")}
              sub="Next 7 days" />
          </div>

          <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 pt-4 pb-4">
            <div className="flex items-center gap-3 flex-wrap mb-4">
              <SearchBox placeholder="Search meetings..." value={q} onChange={reset(setQ)} className="w-full sm:w-60" />
              <SelectPill options={sdrOptions} value={sdr} onChange={reset(setSdr)} width={150} />
              <SelectPill options={campaignOptions} value={campaign} onChange={reset(setCampaign)} width={170} />
              <SelectPill options={aeOptions} value={ae} onChange={reset(setAe)} width={150} />
              <div className="ml-auto"><SelectPill icon={CalendarDays} options={RANGES} value={range === "All dates" ? "Date Range" : range} onChange={(v) => { setRange(v === "Date Range" ? "All dates" : v); setPage(1); }} width={160} /></div>
            </div>

            {pickedRows.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#F3C3AE] bg-[#FEF3EE] px-3.5 py-2.5">
                <span className="text-[13px] font-semibold text-[#C94C1E] mr-1">{pickedRows.length} selected</span>
                <button type="button" disabled={bulkBusy} onClick={() => exportCsv(pickedRows, "meetings-selected.csv")} className="h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Export selected</button>
                <button type="button" disabled={bulkBusy} onClick={() => setBulkAssign(true)} className="h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5"><UserCheck size={13} />Reassign AE</button>
                <button type="button" disabled={bulkBusy} onClick={() => void runBulk(pickedRows, "Marked as held", { meetingStatus: "done" }, () => ({ held: true, noShow: false }))} className="h-8 px-3 rounded-lg bg-white border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1.5"><CalendarCheck size={13} />Mark as held</button>
                {confirmCancel ? (
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] text-rose-700">
                    Cancel {pickedRows.length} meeting{pickedRows.length === 1 ? "" : "s"}?
                    <button type="button" disabled={bulkBusy} onClick={() => { setConfirmCancel(false); void runBulk(pickedRows, "Cancelled", { sdrState: "cancelled", cancelledAt: new Date().toISOString(), cancelledBy: actor }, () => ({ cancelled: true })); }} className="h-8 px-3 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50">Yes, cancel</button>
                    <button type="button" onClick={() => setConfirmCancel(false)} className="h-8 px-3 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50">Keep</button>
                  </span>
                ) : (
                  <button type="button" disabled={bulkBusy} onClick={() => setConfirmCancel(true)} className="h-8 px-3 rounded-lg bg-white border border-rose-200 text-[12.5px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1.5"><X size={13} />Cancel meetings</button>
                )}
                <button type="button" onClick={() => { setPicked(new Set()); setConfirmCancel(false); }} className="ml-auto text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
                {bulkBusy && <span className="text-[12px] text-slate-500">Working…</span>}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] font-semibold text-slate-500 border-b border-slate-200 bg-slate-50/60">
                    <th className="px-3 py-2.5 w-10">
                      <input type="checkbox" checked={allPicked} onChange={() => setPicked((prev) => {
                        const next = new Set(prev);
                        if (allPicked) visible.forEach((m) => next.delete(m.key)); else visible.forEach((m) => next.add(m.key));
                        return next;
                      })} className="w-4 h-4 rounded border-slate-300" />
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => setSort("date")} className={cx("inline-flex items-center gap-1", sort === "date" && "text-slate-800")}>Date &amp; Time <ArrowDown size={12} /></button>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Prospect / Account</th>
                    <th className="px-3 py-2.5">SDR</th>
                    <th className="px-3 py-2.5">Campaign</th>
                    <th className="px-3 py-2.5">
                      <button type="button" onClick={() => setSort((s) => (s === "ae" ? "date" : "ae"))} className={cx("inline-flex items-center gap-1", sort === "ae" && "text-slate-800")}>AE <ChevronDown size={12} /></button>
                    </th>
                    <th className="px-3 py-2.5">
                      <button type="button" onClick={() => setKpi((k) => (k === "all" ? "accepted" : k === "accepted" ? "rejected" : k === "rejected" ? "held" : "all"))} className="inline-flex items-center gap-1">Status <ChevronDown size={12} /></button>
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Outcome / Notes</th>
                    <th className="px-3 py-2.5 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows === null && Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}><td colSpan={9} className="px-3 py-3"><div className="skln h-8 rounded-lg" /></td></tr>
                  ))}
                  {rows !== null && visible.length === 0 && (
                    <tr><td colSpan={9} className="px-3 py-10 text-center text-[13px] text-slate-500">{all.length === 0 ? "No meetings booked yet. Meetings your SDRs book will appear here." : "No meetings match these filters."}</td></tr>
                  )}
                  {visible.map((m, idx) => {
                    const status = statusOf(m, now);
                    const fresh = idx === 0 && cur === 1 && m.at >= now;
                    return (
                      <tr key={m.key} className="hover:bg-slate-50/60">
                        <td className="px-3 py-3">
                          <input type="checkbox" checked={picked.has(m.key)} onChange={() => setPicked((prev) => {
                            const next = new Set(prev);
                            if (next.has(m.key)) next.delete(m.key); else next.add(m.key);
                            return next;
                          })} className="w-4 h-4 rounded border-slate-300" />
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-slate-700">{fmtWhen(m.at)}</td>
                        <td className="px-3 py-3">
                          <button type="button" onClick={() => setDrawer(m)} className="text-left">
                            <span className="flex items-center gap-1.5 font-semibold text-slate-900">{fresh && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}{m.prospect}</span>
                            <span className="block text-[12px] text-slate-500">{m.company}</span>
                          </button>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2"><Avatar name={m.sdr} size={26} /><span className="font-medium text-slate-800">{m.sdr}</span></span>
                        </td>
                        <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{m.campaign || "—"}</td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {m.ae
                            ? <span className="inline-flex items-center gap-2"><Avatar name={m.ae} size={26} /><span className="font-medium text-slate-800">{m.ae}</span></span>
                            : <button type="button" onClick={() => setAssigning(m)} className="text-[12px] font-semibold text-[#C94C1E] hover:underline">Assign AE</button>}
                        </td>
                        <td className="px-3 py-3"><StatusPill status={status} /></td>
                        <td className="px-3 py-3 text-slate-600 max-w-[220px] truncate" title={m.notes}>{m.notes || "—"}</td>
                        <td className="px-3 py-3 text-center relative">
                          <button type="button" onClick={() => setMenu((k) => (k === m.key ? "" : m.key))} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label="Actions"><MoreHorizontal size={17} /></button>
                          {menu === m.key && (
                            <>
                              <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                              <FloatingMenu onClose={() => setMenu("")} className="z-40 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 text-left">
                                <MenuItem icon={History} label="View previous interactions" onClick={() => { setMenu(""); setDrawer(m); }} />
                                <MenuItem icon={UserCheck} label={m.ae ? "Reassign AE" : "Assign AE"} onClick={() => { setMenu(""); setAssigning(m); }} />
                                <MenuItem icon={CalendarCheck} label="Mark as held" onClick={() => { setMenu(""); void save(m, { meetingStatus: "done" }, { held: true, noShow: false }); }} />
                                <MenuItem icon={UserX} label="Mark as no-show" onClick={() => { setMenu(""); void save(m, { meetingStatus: "noShow" }, { held: false, noShow: true }); }} />
                                <MenuItem icon={StickyNote} label="Add note" onClick={() => { setMenu(""); setNoteText(""); setNoting(m); }} />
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
            <Pagination page={cur} pages={pages} onChange={setPage}
              summary={filtered.length === 0 ? "No meetings" : `Showing ${(cur - 1) * PAGE + 1}–${Math.min(cur * PAGE, filtered.length)} of ${filtered.length} meetings`} />
          </section>
        </div>

        <div className="space-y-5">
          <Card title="Meeting Outcomes" action={<SelectPill options={["This Month", "This Week", "Last 30 days", "All time"]} value={outcomeRange} onChange={setOutcomeRange} width={140} />}>
            <div className="flex items-center gap-6 py-2">
              <Donut size={150} thickness={18} center={outcome.total} sub="Meetings"
                segments={[{ value: outcome.a, color: "#22C55E" }, { value: outcome.r, color: "#EF4444" }, { value: outcome.p, color: "#3B82F6" }]} />
              <div className="flex-1 min-w-0">
                <Legend items={[
                  { label: "Accepted", color: "#22C55E", value: `${outcome.a} (${pct(outcome.a, outcome.total)}%)` },
                  { label: "Rejected", color: "#EF4444", value: `${outcome.r} (${pct(outcome.r, outcome.total)}%)` },
                  { label: "Pending", color: "#3B82F6", value: `${outcome.p} (${pct(outcome.p, outcome.total)}%)` },
                ]} />
              </div>
            </div>
          </Card>

          <Card title="Top Rejection Reasons" action={<ViewLink href="/command-center/ae-acceptance" />}>
            {reasons.length === 0 && <p className="py-6 text-center text-[13px] text-slate-400">No rejected meetings yet.</p>}
            <HBars labelWidth={150} valueWidth={64} rows={reasons.map((r, i) => ({
              label: r.label, value: r.count, max: reasons[0]?.count || 1, color: REASON_COLORS[i] || "#E2E8F0",
              display: `${r.count} (${Math.round((r.count / reasonTotal) * 100)}%)`,
            }))} />
          </Card>
        </div>
      </div>

      {drawer && <InteractionsDrawer meeting={drawer} actor={actor} all={all} onClose={() => setDrawer(null)} />}

      {assigning && (
        <Modal title={`Assign an AE · ${assigning.prospect}`} onClose={() => setAssigning(null)}>
          <ul className="space-y-1.5 max-h-80 overflow-y-auto">
            {aeChoices.map((a) => (
              <li key={a.email || a.name}>
                <button type="button" onClick={() => assign(assigning, a)}
                  className={cx("w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left hover:bg-slate-50",
                    (assigning.aeEmail && assigning.aeEmail === a.email) || (!assigning.aeEmail && assigning.ae === a.name) ? "border-[#C94C1E] bg-[#FEF3EE]" : "border-slate-200")}>
                  <Avatar name={a.name} size={30} />
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-slate-800">{a.name}</span>
                    {a.email && <span className="block text-[12px] text-slate-500">{a.email}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {bulkAssign && (
        <Modal title={`Reassign AE · ${pickedRows.length} meeting${pickedRows.length === 1 ? "" : "s"}`} onClose={() => setBulkAssign(false)}>
          <ul className="space-y-1.5 max-h-80 overflow-y-auto">
            {aeChoices.map((a) => (
              <li key={a.email || a.name}>
                <button type="button" onClick={() => { setBulkAssign(false); void runBulk(pickedRows, `Assigned to ${a.name}`, { assignedAe: a.email, assignedAeName: a.name }, (m) => ({ ae: a.name, aeEmail: a.email, decision: m.decision === "rejected" ? "rejected" : "accepted" })); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 text-left hover:bg-slate-50">
                  <Avatar name={a.name} size={30} />
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-slate-800">{a.name}</span>
                    {a.email && <span className="block text-[12px] text-slate-500">{a.email}</span>}
                  </span>
                </button>
              </li>
            ))}
            {aeChoices.length === 0 && <li className="py-6 text-center text-[13px] text-slate-500">No AEs in your team yet.</li>}
          </ul>
        </Modal>
      )}

      {noting && (
        <Modal title={`Add a note · ${noting.prospect}`} onClose={() => setNoting(null)}>
          <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={4} autoFocus
            placeholder="What happened, and what's next?"
            className="w-full px-3 py-2.5 text-[13.5px] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E]" />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setNoting(null)} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => addNote(noting)} disabled={!noteText.trim()}
              className="h-10 px-4 rounded-xl bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-50 inline-flex items-center gap-2"><Pencil size={14} /> Save note</button>
          </div>
        </Modal>
      )}
    </Page>
  );
}

function MenuItem({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
      <Icon size={15} className="text-slate-500" />{label}
    </button>
  );
}
