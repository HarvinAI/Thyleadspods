"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, CalendarCheck, Download, MoreHorizontal, Search, UserCheck, UserX, X, History, StickyNote,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, Pagination, cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { BOX, BTN, BTN_PRIMARY, FIELD, Dot, Notice, Section, Switch } from "@/components/enterprise/head/dialer/ui";
import { DEMO_AES, DEMO_CAMPAIGNS, REJECTION_REASONS } from "@/lib/enterprise/head-demo";
import { isDemoCompanyUser, isDemoLogin } from "@/lib/enterprise/demo-company";
import { demoMeetings, fromDetail, statusOf, type HeadMeeting, type MeetingStatusLabel } from "@/lib/enterprise/head-demo-meetings";
import InteractionsDrawer from "@/components/enterprise/head/meetings/interactions-drawer";
import FloatingMenu from "@/components/floating-menu";

type KpiKey = "all" | "accepted" | "rejected" | "held" | "upcoming";
type Ae = { email: string; name: string };

const PAGE = 10;
const DAY = 86_400_000;
const RANGES = ["All dates", "Today", "This week", "This month", "Last 30 days", "Next 7 days"];
const OUTCOME_RANGES = [
  { key: "This Week", label: "Week" }, { key: "This Month", label: "Month" }, { key: "All time", label: "All" },
];

const STATUS_DOT: Record<MeetingStatusLabel, string> = {
  Accepted: "bg-emerald-500",
  Rejected: "bg-rose-500",
  Held: "bg-sky-500",
  Scheduled: "bg-violet-500",
  "No-show": "bg-amber-500",
};

function fmtWhen(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
  return `${date}, ${time}`;
}

function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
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

function Tabs({ items, value, onChange }: {
  items: Array<{ key: KpiKey; label: string; value: number; sub: string }>; value: KpiKey; onChange: (k: KpiKey) => void;
}) {
  return (
    <div className="grid grid-cols-2 @min-[640px]:grid-cols-3 @min-[960px]:grid-cols-5 gap-px rounded-lg overflow-hidden border border-slate-200 bg-slate-200">
      {items.map((t) => {
        const on = value === t.key;
        return (
          <button key={t.key} type="button" onClick={() => onChange(t.key)} aria-pressed={on}
            className={cx("relative text-left bg-white px-5 py-4 min-w-0 hover:bg-slate-50", on && "bg-slate-50")}>
            {on && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--primary)]" />}
            <p className={cx("text-[12.5px] truncate", on ? "text-slate-900 font-medium" : "text-slate-500")}>{t.label}</p>
            <p className="mt-1.5 text-[24px] leading-none font-semibold text-slate-900 tabular-nums tracking-tight">{t.value}</p>
            <p className="mt-2 text-[12px] text-slate-500 truncate">{t.sub}</p>
          </button>
        );
      })}
    </div>
  );
}

function Week({ list, now, onOpen }: { list: HeadMeeting[]; now: number; onOpen: (m: HeadMeeting) => void }) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const s = start.getTime() + i * DAY;
    const items = list.filter((m) => m.at >= s && m.at < s + DAY).sort((a, b) => a.at - b.at);
    const d = new Date(s);
    return {
      s, items,
      name: i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString("en-US", { weekday: "short" }),
      date: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      weekend: d.getDay() === 0 || d.getDay() === 6,
    };
  });
  const total = days.reduce((n, d) => n + d.items.length, 0);
  const unassigned = days.reduce((n, d) => n + d.items.filter((m) => !m.ae).length, 0);
  return (
    <Section title="Coming up"
      meta={total === 0 ? "Nothing booked for the next 7 days" : `${total} coming up${unassigned ? `, ${unassigned} without an AE` : ""}`} flush>
      <div className="overflow-x-auto">
        <div className="grid grid-cols-7 min-w-[840px] divide-x divide-slate-100">
          {days.map((d, i) => (
            <div key={d.s} className={cx("min-w-0 flex flex-col", d.weekend && "bg-slate-50/60")}>
              <div className="px-3 pt-3 pb-2 flex items-baseline justify-between gap-2">
                <span className={cx("text-[12.5px] truncate", i === 0 ? "font-semibold text-slate-900" : "font-medium text-slate-700")}>{d.name}</span>
                <span className="text-[11.5px] text-slate-400 tabular-nums shrink-0">{d.date}</span>
              </div>
              <div className="px-2 pb-3 space-y-1.5 min-h-[112px]">
                {d.items.length === 0 && <p className="px-1 pt-1 text-[12px] text-slate-400">No meetings</p>}
                {d.items.slice(0, 3).map((m) => (
                  <button key={m.key} type="button" onClick={() => onOpen(m)}
                    className={cx("w-full text-left rounded-md border px-2 py-1.5 hover:border-slate-300",
                      m.ae ? "border-slate-200 bg-white" : "border-amber-200 bg-amber-50")}>
                    <span className="block text-[11.5px] text-slate-500 tabular-nums">{fmtTime(m.at)}{!m.ae && <span className="text-amber-700"> · No AE</span>}</span>
                    <span className="block text-[12.5px] font-medium text-slate-900 truncate">{m.prospect}</span>
                    <span className="block text-[11.5px] text-slate-500 truncate">{m.company}</span>
                  </button>
                ))}
                {d.items.length > 3 && <p className="px-1 text-[12px] text-slate-500">{d.items.length - 3} more</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/30" onClick={onClose} />
      <div className={cx(BOX, "fixed z-[71] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-md shadow-xl")}>
        <div className="flex items-center justify-between gap-3 h-12 px-5 border-b border-slate-200">
          <h3 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </>
  );
}

function AePicker({ choices, current, onPick }: { choices: Ae[]; current?: { email: string; name: string }; onPick: (a: Ae) => void }) {
  if (choices.length === 0) return <p className="py-6 text-center text-[13px] text-slate-500">No AEs on your team yet.</p>;
  return (
    <ul className="max-h-80 overflow-y-auto -mx-2">
      {choices.map((a) => {
        const on = !!current && ((current.email && current.email === a.email) || (!current.email && current.name === a.name));
        return (
          <li key={a.email || a.name}>
            <button type="button" onClick={() => onPick(a)}
              className={cx("w-full flex items-center gap-3 px-2 py-2 rounded-md text-left hover:bg-slate-50", on && "bg-slate-50")}>
              <Avatar name={a.name} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-slate-900 truncate">{a.name}</span>
                {a.email && <span className="block text-[12px] text-slate-500 truncate">{a.email}</span>}
              </span>
              {on && <span className="text-[12px] text-slate-500">Current</span>}
            </button>
          </li>
        );
      })}
    </ul>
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
      else { setRows([]); setError("Couldn't load meetings. Check your connection and refresh."); }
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
        setError(j.error || "Couldn't save this change. Try again.");
        void load();
      }
    } catch {
      setError("Couldn't connect, so your change wasn't saved. Try again.");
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
        failures.push(`${m.prospect}: couldn't connect`);
      }
    }
    setBulkBusy(false);
    if (ok) setNotice(`${label}. ${ok} meeting${ok === 1 ? "" : "s"} updated.`);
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

  const rangeLower = range === "All dates" ? "all dates" : range.toLowerCase();
  const filtersOn = !!q || sdr !== "All SDRs" || campaign !== "All Campaigns" || ae !== "All AEs" || range !== "All dates";
  const clearFilters = () => { setQ(""); setSdr("All SDRs"); setCampaign("All Campaigns"); setAe("All AEs"); setRange("All dates"); setPage(1); };
  const upcomingList = all.filter((m) => m.at >= new Date(now).setHours(0, 0, 0, 0) && m.decision !== "rejected");
  const outcomeParts = [
    { label: "Accepted", value: outcome.a, dot: "bg-emerald-500" },
    { label: "Pending", value: outcome.p, dot: "bg-slate-400" },
    { label: "Rejected", value: outcome.r, dot: "bg-rose-500" },
  ];
  const tabs: Array<{ key: KpiKey; label: string; value: number; sub: string }> = [
    { key: "all", label: "Booked", value: counts.booked, sub: `${counts.pending} awaiting AE decision` },
    { key: "accepted", label: "Accepted by AEs", value: counts.accepted, sub: `${pct(counts.accepted, counts.booked)}% acceptance` },
    { key: "rejected", label: "Rejected by AEs", value: counts.rejected, sub: `${pct(counts.rejected, counts.booked)}% rejection` },
    { key: "held", label: "Held", value: counts.held, sub: `${pct(counts.held, counts.booked)}% show rate` },
    { key: "upcoming", label: "Next 7 days", value: counts.upcoming, sub: "Upcoming meetings" },
  ];
  const sel = (options: string[], value: string, set: (v: string) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => reset(set)(e.target.value)} className={cx(FIELD, "max-w-[180px]")}>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap pb-2">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-tight font-semibold text-slate-900 tracking-tight">Meetings</h1>
            <p className="text-[13px] text-slate-500 mt-1">Meetings your SDRs booked and how your AEs responded</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => exportCsv()} disabled={filtered.length === 0} className={BTN}><Download size={13} />Export</button>
            <HeadCorner />
          </div>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        {notice && (
          <Notice tone="good">
            <span className="flex items-center justify-between gap-3">{notice}
              <button type="button" onClick={() => setNotice("")} className="opacity-70 hover:opacity-100" aria-label="Dismiss"><X size={14} /></button>
            </span>
          </Notice>
        )}

        {rows === null ? (
          <div className="space-y-4" aria-busy>
            <div className="h-[98px] rounded-lg skln" />
            <div className="h-[190px] rounded-lg skln" />
            <div className={cx(BOX, "h-[520px] skln")} />
          </div>
        ) : (
          <>
            <Tabs items={tabs} value={kpi} onChange={(k) => (k === "all" ? (setKpi("all"), setPage(1)) : toggleKpi(k))} />

            <Week list={upcomingList} now={now} onOpen={setDrawer} />

            <div className="grid grid-cols-1 @min-[1440px]:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
              <Section title={kpi === "all" ? "All meetings" : tabs.find((t) => t.key === kpi)?.label || "Meetings"}
                meta={`${filtered.length} ${filtered.length === 1 ? "meeting" : "meetings"}, ${rangeLower}`} flush>
                <div className="flex items-center gap-2 flex-wrap px-5 py-3 border-b border-slate-200">
                  <label className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input value={q} onChange={(e) => reset(setQ)(e.target.value)} placeholder="Search prospects, accounts or notes"
                      className={cx(FIELD, "pl-7 w-60")} />
                  </label>
                  {sel(sdrOptions, sdr, setSdr, "SDR")}
                  {sel(campaignOptions, campaign, setCampaign, "Campaign")}
                  {sel(aeOptions, ae, setAe, "AE")}
                  {sel(RANGES, range, setRange, "Date range")}
                  {filtersOn && <button type="button" onClick={clearFilters} className="h-8 px-2 text-[12.5px] text-slate-500 hover:text-slate-900">Clear</button>}
                </div>

                {pickedRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-5 py-2.5 border-b border-slate-200 bg-slate-50">
                    <span className="text-[12.5px] font-medium text-slate-900 mr-1">{pickedRows.length} selected</span>
                    <button type="button" disabled={bulkBusy} onClick={() => exportCsv(pickedRows, "meetings-selected.csv")} className={BTN}><Download size={13} />Export</button>
                    <button type="button" disabled={bulkBusy} onClick={() => setBulkAssign(true)} className={BTN}><UserCheck size={13} />Reassign AE</button>
                    <button type="button" disabled={bulkBusy} onClick={() => void runBulk(pickedRows, "Marked as held", { meetingStatus: "done" }, () => ({ held: true, noShow: false }))} className={BTN}><CalendarCheck size={13} />Mark as held</button>
                    {confirmCancel ? (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-rose-700">
                        Cancel {pickedRows.length} meeting{pickedRows.length === 1 ? "" : "s"}?
                        <button type="button" disabled={bulkBusy} onClick={() => { setConfirmCancel(false); void runBulk(pickedRows, "Cancelled", { sdrState: "cancelled", cancelledAt: new Date().toISOString(), cancelledBy: actor }, () => ({ cancelled: true })); }}
                          className="h-8 px-3 rounded-md bg-rose-600 text-white font-medium hover:bg-rose-700 disabled:opacity-50">Yes, cancel</button>
                        <button type="button" onClick={() => setConfirmCancel(false)} className={BTN}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" disabled={bulkBusy} onClick={() => setConfirmCancel(true)} className={cx(BTN, "text-rose-600 hover:bg-rose-50")}><X size={13} />Cancel meetings</button>
                    )}
                    {bulkBusy && <span className="text-[12px] text-slate-500">Working…</span>}
                    <button type="button" onClick={() => { setPicked(new Set()); setConfirmCancel(false); }} className="ml-auto text-[12.5px] text-slate-500 hover:text-slate-900">Clear selection</button>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                        <th className="pl-5 pr-2 w-9 font-medium">
                          <input type="checkbox" aria-label="Select page" checked={allPicked} onChange={() => setPicked((prev) => {
                            const next = new Set(prev);
                            if (allPicked) visible.forEach((m) => next.delete(m.key)); else visible.forEach((m) => next.add(m.key));
                            return next;
                          })} className="w-3.5 h-3.5 rounded border-slate-300 align-middle" />
                        </th>
                        <th className="px-3 font-medium whitespace-nowrap">
                          <button type="button" onClick={() => setSort("date")} className={cx("inline-flex items-center gap-1 hover:text-slate-900", sort === "date" && "text-slate-900")}>When {sort === "date" && <ArrowDown size={12} />}</button>
                        </th>
                        <th className="px-3 font-medium">Prospect</th>
                        <th className="px-3 font-medium">SDR</th>
                        <th className="px-3 font-medium">
                          <button type="button" onClick={() => setSort((s) => (s === "ae" ? "date" : "ae"))} className={cx("inline-flex items-center gap-1 hover:text-slate-900", sort === "ae" && "text-slate-900")}>AE {sort === "ae" && <ArrowUp size={12} />}</button>
                        </th>
                        <th className="px-3 font-medium">Status</th>
                        <th className="px-3 font-medium">Notes</th>
                        <th className="pr-5 pl-2 w-10 font-medium"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visible.length === 0 && (
                        <tr><td colSpan={8} className="px-5 py-14 text-center">
                          <p className="text-[13px] text-slate-700">{all.length === 0 ? "No meetings booked yet" : "No meetings match these filters"}</p>
                          <p className="mt-1 text-[12.5px] text-slate-500">{all.length === 0 ? "Meetings your SDRs book appear here." : <button type="button" onClick={() => { clearFilters(); setKpi("all"); }} className="text-[var(--primary)] hover:underline">Clear filters</button>}</p>
                        </td></tr>
                      )}
                      {visible.map((m) => {
                        const status = statusOf(m, now);
                        const on = picked.has(m.key);
                        return (
                          <tr key={m.key} className={cx("h-[52px] hover:bg-slate-50", on && "bg-slate-50")}>
                            <td className="pl-5 pr-2">
                              <input type="checkbox" aria-label={`Select ${m.prospect}`} checked={on} onChange={() => setPicked((prev) => {
                                const next = new Set(prev);
                                if (next.has(m.key)) next.delete(m.key); else next.add(m.key);
                                return next;
                              })} className="w-3.5 h-3.5 rounded border-slate-300 align-middle" />
                            </td>
                            <td className="px-3 whitespace-nowrap text-slate-700 tabular-nums">{fmtWhen(m.at)}</td>
                            <td className="px-3 max-w-[260px]">
                              <button type="button" onClick={() => setDrawer(m)} className="block text-left min-w-0 max-w-full group">
                                <span className="block font-medium text-slate-900 truncate group-hover:underline">{m.prospect}</span>
                                <span className="block text-[12px] text-slate-500 truncate">{[m.company, m.campaign].filter(Boolean).join(", ")}</span>
                              </button>
                            </td>
                            <td className="px-3 whitespace-nowrap">
                              <span className="inline-flex items-center gap-2"><Avatar name={m.sdr} size={22} /><span className="text-slate-700">{m.sdr}</span></span>
                            </td>
                            <td className="px-3 whitespace-nowrap">
                              {m.ae
                                ? <span className="inline-flex items-center gap-2"><Avatar name={m.ae} size={22} /><span className="text-slate-700">{m.ae}</span></span>
                                : <button type="button" onClick={() => setAssigning(m)} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-dashed border-slate-300 text-[12px] text-slate-600 hover:border-slate-400 hover:text-slate-900"><UserCheck size={12} />Assign</button>}
                            </td>
                            <td className="px-3 whitespace-nowrap">
                              <span className="inline-flex items-center gap-2 text-slate-700"><Dot className={STATUS_DOT[status]} />{status}</span>
                            </td>
                            <td className="px-3 text-slate-500 max-w-[240px] truncate" title={m.notes}>{m.notes || "—"}</td>
                            <td className="pr-5 pl-2 text-right relative">
                              <button type="button" onClick={() => setMenu((k) => (k === m.key ? "" : m.key))} className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100" aria-label="Actions"><MoreHorizontal size={16} /></button>
                              {menu === m.key && (
                                <>
                                  <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                                  <FloatingMenu onClose={() => setMenu("")} className="z-40 w-56 bg-white border border-slate-200 rounded-lg shadow-lg py-1 text-left">
                                    <MenuItem icon={History} label="Previous interactions" onClick={() => { setMenu(""); setDrawer(m); }} />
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
                {pages > 1 && (
                  <div className="px-5 pb-4 border-t border-slate-200">
                    <Pagination page={cur} pages={pages} onChange={setPage}
                      summary={`${(cur - 1) * PAGE + 1}–${Math.min(cur * PAGE, filtered.length)} of ${filtered.length} meetings`} />
                  </div>
                )}
              </Section>

              <div className="grid grid-cols-1 @min-[760px]:grid-cols-2 @min-[1440px]:grid-cols-1 gap-4 items-start min-w-0">
                <Section title="AE decisions" meta={`${outcome.total} meetings`}
                  action={<Switch options={OUTCOME_RANGES} value={outcomeRange} onChange={setOutcomeRange} />}>
                  <div className="flex h-2 rounded-full overflow-hidden bg-slate-100">
                    {outcome.total > 0 && outcomeParts.map((p) => p.value > 0 && (
                      <span key={p.label} className={p.dot} style={{ width: `${(p.value / outcome.total) * 100}%` }} />
                    ))}
                  </div>
                  <ul className="mt-4 space-y-2.5">
                    {outcomeParts.map((p) => (
                      <li key={p.label} className="flex items-center gap-2.5 text-[13px]">
                        <Dot className={p.dot} />
                        <span className="flex-1 text-slate-700">{p.label}</span>
                        <span className="tabular-nums text-slate-900 font-medium">{p.value}</span>
                        <span className="w-10 text-right tabular-nums text-slate-500">{pct(p.value, outcome.total)}%</span>
                      </li>
                    ))}
                  </ul>
                </Section>

                <Section title="Why AEs reject" meta={reasons.length ? `${reasonTotal} rejected` : undefined}>
                  {reasons.length === 0 ? (
                    <p className="py-4 text-[13px] text-slate-500">No rejected meetings yet.</p>
                  ) : (
                    <ul className="space-y-3">
                      {reasons.map((r) => (
                        <li key={r.label}>
                          <div className="flex items-baseline justify-between gap-3 text-[13px]">
                            <span className="text-slate-700 truncate">{r.label}</span>
                            <span className="tabular-nums text-slate-500 shrink-0"><span className="text-slate-900 font-medium">{r.count}</span> · {Math.round((r.count / reasonTotal) * 100)}%</span>
                          </div>
                          <div className="mt-1.5 h-1 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full rounded-full bg-rose-400" style={{ width: `${(r.count / (reasons[0]?.count || 1)) * 100}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
            </div>
          </>
        )}
      </div>

      {drawer && <InteractionsDrawer meeting={drawer} actor={actor} all={all} onClose={() => setDrawer(null)} />}

      {assigning && (
        <Modal title={`${assigning.ae ? "Reassign" : "Assign"} an AE to ${assigning.prospect}`} onClose={() => setAssigning(null)}>
          <AePicker choices={aeChoices} current={{ email: assigning.aeEmail, name: assigning.ae }} onPick={(a) => assign(assigning, a)} />
        </Modal>
      )}

      {bulkAssign && (
        <Modal title={`Reassign ${pickedRows.length} meeting${pickedRows.length === 1 ? "" : "s"}`} onClose={() => setBulkAssign(false)}>
          <AePicker choices={aeChoices} onPick={(a) => { setBulkAssign(false); void runBulk(pickedRows, `Assigned to ${a.name}`, { assignedAe: a.email, assignedAeName: a.name }, (m) => ({ ae: a.name, aeEmail: a.email, decision: m.decision === "rejected" ? "rejected" : "accepted" })); }} />
        </Modal>
      )}

      {noting && (
        <Modal title={`Note on ${noting.prospect}`} onClose={() => setNoting(null)}>
          <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={4} autoFocus
            placeholder="What happened and what's next?"
            className="w-full px-3 py-2 text-[13px] bg-white text-slate-900 border border-slate-200 rounded-md focus:outline-none focus:border-slate-400" />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setNoting(null)} className={BTN}>Cancel</button>
            <button type="button" onClick={() => addNote(noting)} disabled={!noteText.trim()} className={BTN_PRIMARY}>Save note</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-2.5 px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">
      <Icon size={14} className="text-slate-400" />{label}
    </button>
  );
}
