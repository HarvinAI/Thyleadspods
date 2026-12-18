"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays, CalendarPlus, ChevronRight, ClipboardCopy, Clock, Filter, Info, Loader2, Plus, RotateCcw, Send, UserMinus, Users,
} from "lucide-react";
import { Avatar, DemoNote, SearchBox, TONE, cx, type Tone } from "@/components/enterprise/head/kit";
import { CloseButton, Dropdown, ErrorText, Kebab, Modal, Portal, inputCls, type MenuItem } from "@/components/enterprise/sdr/meetings/ui";
import { DEMO_SDR_AES } from "@/lib/enterprise/sdr-demo-profile";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";

type AeRow = {
  email: string; name: string; jobTitle: string; team: string; region: string; status: "active" | "pending" | "inactive";
  calendarConnected: boolean; meetingsThisWeek: number; meetingsToday: number; busyNow: boolean; canManage: boolean; demo?: boolean;
};
type WeekDay = { date: string; busy: number; capacity: number; busyPct: number };
type TabKey = "all" | "active" | "pending" | "inactive";
type Filters = { team: string; calendar: string; availability: string };
const NO_FILTERS: Filters = { team: "", calendar: "", availability: "" };

const ROLES = ["Account Executive", "Senior Account Executive", "Enterprise Account Executive", "Mid-Market Account Executive"];
const MESSAGE_MAX = 500;
const STATUS: Record<AeRow["status"], { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "green" }, pending: { label: "Pending", tone: "amber" }, inactive: { label: "Inactive", tone: "slate" },
};

function template(name: string, from: string): string {
  const first = name.trim().split(/\s+/)[0] || "there";
  return `Hi ${first},\n\nI've added you to Harvin so we can work together on meeting scheduling and pipeline handoffs. Please connect your calendar so I can see your availability.\n\nThanks${from ? `\n${from}` : ""}`;
}

function StatTile({ icon: Icon, tone, label, value }: { icon: typeof Users; tone: Tone; label: string; value: number }) {
  return (
    <div className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 py-5 min-w-0">
      <div className="flex items-center gap-4">
        <span className={cx("hidden @min-[190px]:grid w-14 h-14 rounded-2xl place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}><Icon size={27} strokeWidth={1.8} /></span>
        <div className="min-w-0">
          <p className="text-[14.5px] text-slate-600 truncate">{label}</p>
          <p className="text-[28px] leading-tight font-bold text-slate-900 mt-0.5">{value}</p>
        </div>
      </div>
    </div>
  );
}

function ActiveDot() {
  return <span className="w-5 h-5 rounded-full bg-emerald-500 block" />;
}

export default function MyAes({ actor, readOnly, toast, onBack }: { actor: string; readOnly: boolean; toast: (k: "ok" | "err", t: string) => void; onBack: () => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<AeRow[] | null>(null);
  const [week, setWeek] = useState<WeekDay[]>([]);
  const [defaultRegion, setDefaultRegion] = useState("");
  const [me, setMe] = useState({ email: "", name: "" });
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<TabKey>("all");
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [learnMore, setLearnMore] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<AeRow | null>(null);
  const [busy, setBusy] = useState("");
  const filterRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/aes?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setLoadError(j.error || "Couldn't load your AEs. Try again."); setRows([]); return; }
      setRows(Array.isArray(j.aes) ? j.aes : []);
      setWeek(Array.isArray(j.week) ? j.week : []);
      setDefaultRegion(j.defaultRegion || "");
      if (j.me) setMe(j.me);
      setLoadError("");
    } catch {
      setLoadError("Network error. Couldn't load your AEs.");
      setRows([]);
    }
  }, [actor]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!filterOpen) return;
    const onDoc = (e: MouseEvent) => { if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [filterOpen]);

  const { user } = useAuth();
  const isDemo = isDemoCompanyUser(user) && !!rows && rows.length === 0 && !loadError;
  const list: AeRow[] = useMemo(() => {
    if (!isDemo) return rows || [];
    return DEMO_SDR_AES.map((a) => ({ ...a, region: "", meetingsToday: 0, busyNow: a.email.startsWith("sneha"), canManage: false, demo: true, status: a.status as AeRow["status"] }));
  }, [isDemo, rows]);

  const counts = {
    all: list.length,
    active: list.filter((a) => a.status === "active").length,
    pending: list.filter((a) => a.status === "pending").length,
    inactive: list.filter((a) => a.status === "inactive").length,
  };
  const live = list.filter((a) => a.status !== "inactive");
  const connected = live.filter((a) => a.calendarConnected).length;
  const connectedPct = live.length ? Math.round((connected / live.length) * 100) : 0;
  const teams = Array.from(new Set(list.map((a) => a.team).filter(Boolean))).sort();

  const weekBars = useMemo(() => {
    if (!isDemo) return week;
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    const monday = base.getTime() - ((base.getDay() + 6) % 7) * 86_400_000;
    return [42, 38, 55, 31, 22].map((p, i) => ({ date: new Date(monday + i * 86_400_000).toISOString(), busy: 0, capacity: 0, busyPct: p }));
  }, [isDemo, week]);

  const filtered = list.filter((a) => {
    if (tab !== "all" && a.status !== tab) return false;
    if (filters.team && a.team !== filters.team) return false;
    if (filters.calendar === "connected" && !a.calendarConnected) return false;
    if (filters.calendar === "not" && a.calendarConnected) return false;
    if (filters.availability === "available" && (a.status !== "active" || a.busyNow)) return false;
    if (filters.availability === "busy" && !(a.status === "active" && a.busyNow)) return false;
    const n = q.trim().toLowerCase();
    return !n || a.name.toLowerCase().includes(n) || a.email.includes(n) || a.team.toLowerCase().includes(n);
  });
  const activeFilters = Object.values(filters).filter(Boolean).length;

  async function resend(a: AeRow) {
    if (readOnly) { toast("err", "Only the SDR can send invites."); return; }
    setBusy(a.email);
    try {
      const r = await fetch("/api/enterprise/invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, email: a.email, name: a.name, role: "ae", region: a.region || defaultRegion || a.team || "General" }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast("err", j.error || "Couldn't resend the invite. Try again.");
      else toast("ok", `Invite resent to ${a.email}`);
    } catch { toast("err", "Network error. The invite wasn't sent."); } finally { setBusy(""); }
  }

  async function setActive(a: AeRow, action: "remove" | "reactivate") {
    setBusy(a.email);
    try {
      const r = await fetch("/api/sdr/aes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, email: a.email, action }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast("err", j.error || "Couldn't update this AE. Try again."); return; }
      toast("ok", action === "remove" ? `${a.name} removed — they won't appear when scheduling` : `${a.name} is active again`);
      await load();
    } catch { toast("err", "Network error. Nothing was changed."); } finally { setBusy(""); }
  }

  async function copyEmail(email: string) {
    try { await navigator.clipboard.writeText(email); toast("ok", "Email copied."); } catch { toast("err", "Couldn't copy. Your browser blocked clipboard access."); }
  }

  function menu(a: AeRow): MenuItem[] {
    if (a.demo) return [{ label: "Invite a real AE", icon: Send, onClick: () => setInviting(true) }];
    return [
      { label: "Schedule a meeting", icon: CalendarPlus, onClick: () => router.push("/meetings"), hidden: a.status !== "active" },
      { label: "Resend invite", icon: Send, onClick: () => void resend(a), hidden: a.status !== "pending" || !a.canManage },
      { label: "Copy email", icon: ClipboardCopy, onClick: () => void copyEmail(a.email) },
      { label: "Reactivate", icon: RotateCcw, onClick: () => void setActive(a, "reactivate"), hidden: a.status !== "inactive" || !a.canManage || readOnly },
      { label: "Remove", icon: UserMinus, onClick: () => setRemoving(a), danger: true, hidden: a.status === "inactive" || !a.canManage || readOnly },
    ];
  }

  const TABS: Array<{ key: TabKey; label: string }> = [
    { key: "all", label: "All" }, { key: "active", label: "Active" }, { key: "pending", label: "Pending" }, { key: "inactive", label: "Inactive" },
  ];

  return (
    <div>
      <nav className="flex items-center gap-1.5 text-[13px] text-slate-500 mb-2">
        <button type="button" onClick={onBack} className="hover:text-slate-800">Profile settings</button>
        <ChevronRight size={13} className="text-slate-400" />
        <span className="text-slate-700">My AEs</span>
      </nav>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">My AEs</h1>
          <p className="text-[15px] text-slate-500 mt-1">Manage your AEs, their calendar access and their meeting availability.</p>
        </div>
        <button type="button" disabled={readOnly} onClick={() => setInviting(true)}
          className="inline-flex items-center gap-2 h-12 px-6 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm disabled:opacity-60">
          <Plus size={19} strokeWidth={2.4} />Invite AE
        </button>
      </div>

      {loadError && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700 flex items-center justify-between gap-3">
        <span>{loadError}</span><button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button>
      </div>}

      <div className="grid grid-cols-1 @min-[1250px]:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        <div className="min-w-0 space-y-5">
          <div className="grid grid-cols-1 @min-[620px]:grid-cols-3 gap-4">
            <StatTile icon={Users} tone="blue" label="Total AEs" value={counts.all} />
            <div className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 py-5 min-w-0">
              <div className="flex items-center gap-4">
                <span className="hidden @min-[190px]:grid w-14 h-14 rounded-2xl place-items-center shrink-0 bg-emerald-50"><ActiveDot /></span>
                <div className="min-w-0">
                  <p className="text-[14.5px] text-slate-600 truncate">Active AEs</p>
                  <p className="text-[28px] leading-tight font-bold text-slate-900 mt-0.5">{counts.active}</p>
                </div>
              </div>
            </div>
            <StatTile icon={Clock} tone="orange" label="Pending invites" value={counts.pending} />
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50/60 px-5 py-4 flex-wrap">
            <Info size={20} className="text-blue-600 shrink-0 mt-0.5" />
            <p className="flex-1 min-w-[220px] text-[14px] text-slate-700 leading-relaxed">
              When an AE connects their calendar, you can see their available slots while scheduling meetings. Only availability is shown. Private event details stay hidden.
            </p>
            <button type="button" onClick={() => setLearnMore(true)} className="text-[14px] font-semibold text-[#8B2E3A] underline underline-offset-2 hover:text-[#70232E] shrink-0 self-center">Learn more</button>
          </div>

          <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-end justify-between gap-x-4 gap-y-3 flex-wrap px-5 pt-3 border-b border-slate-200">
              <div className="flex items-center gap-7 overflow-x-auto">
                {TABS.map((t) => (
                  <button key={t.key} type="button" onClick={() => setTab(t.key)}
                    className={cx("relative py-3.5 text-[14px] font-semibold whitespace-nowrap", tab === t.key ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}>
                    {t.label} ({counts[t.key]})
                    {tab === t.key && <span className="absolute left-0 right-0 -bottom-px h-[2.5px] bg-[#8B2E3A] rounded" />}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2.5 pb-2.5 w-full @min-[1060px]:w-auto">
                <SearchBox placeholder="Search AEs by name or email" value={q} onChange={setQ} className="flex-1 @min-[1060px]:w-[260px]" />
                <div ref={filterRef} className="relative">
                  <button type="button" onClick={() => setFilterOpen((o) => !o)}
                    className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-[13.5px] font-semibold",
                      activeFilters ? "border-[#8B2E3A] text-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-200 text-slate-700 bg-white hover:bg-slate-50")}>
                    <Filter size={15} />Filters{activeFilters > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-[#8B2E3A] text-white text-[11px] grid place-items-center">{activeFilters}</span>}
                  </button>
                  {filterOpen && (
                    <div className="absolute right-0 top-full mt-2 z-40 w-[290px] bg-white border border-slate-200 rounded-2xl shadow-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-[14px] font-bold text-slate-900">Filter AEs</p>
                        <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>
                      </div>
                      <div>
                        <p className="text-[12px] font-semibold text-slate-500 mb-1">Team or pod</p>
                        <Dropdown value={filters.team} onChange={(v) => setFilters((f) => ({ ...f, team: v === "__any" ? "" : v }))}
                          options={[{ value: "__any", label: "All teams" }, ...teams.map((t) => ({ value: t, label: t }))]} placeholder="All teams" />
                      </div>
                      <div>
                        <p className="text-[12px] font-semibold text-slate-500 mb-1">Calendar</p>
                        <Dropdown value={filters.calendar} onChange={(v) => setFilters((f) => ({ ...f, calendar: v === "__any" ? "" : v }))}
                          options={[{ value: "__any", label: "Any" }, { value: "connected", label: "Connected" }, { value: "not", label: "Not connected" }]} placeholder="Any" />
                      </div>
                      <div>
                        <p className="text-[12px] font-semibold text-slate-500 mb-1">Availability right now</p>
                        <Dropdown value={filters.availability} onChange={(v) => setFilters((f) => ({ ...f, availability: v === "__any" ? "" : v }))}
                          options={[{ value: "__any", label: "Any" }, { value: "available", label: "Available" }, { value: "busy", label: "In a meeting" }]} placeholder="Any" />
                      </div>
                      <div className="flex justify-end pt-1">
                        <button type="button" onClick={() => setFilterOpen(false)} className="h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E]">Done</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto px-2 pt-2">
              <table className="w-full text-[13.5px] min-w-[900px]">
                <thead>
                  <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50/70">
                    <th className="px-3 py-3 font-semibold rounded-l-lg">AE</th>
                    <th className="px-3 py-3 font-semibold">Role</th>
                    <th className="px-3 py-3 font-semibold">Email</th>
                    <th className="px-3 py-3 font-semibold">Calendar</th>
                    <th className="px-3 py-3 font-semibold"><span className="inline-flex items-center gap-1">Availability<span title="Based on meetings booked in Harvin until the AE connects a calendar"><Info size={13} /></span></span></th>
                    <th className="px-3 py-3 font-semibold text-center">Meetings<br />this week</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 font-semibold rounded-r-lg text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows === null && Array.from({ length: 4 }).map((_, i) => (
                    <tr key={`sk${i}`}><td colSpan={8} className="px-3 py-4"><div className="h-10 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
                  ))}
                  {rows !== null && filtered.length === 0 && list.length === 0 && (
                    <tr><td colSpan={8} className="px-3 py-12 text-center">
                      <p className="text-[14px] font-semibold text-slate-700">No AEs yet</p>
                      <p className="text-[13px] text-slate-500 mt-1">Invite the Account Executives you book meetings for, and they&apos;ll appear here.</p>
                    </td></tr>
                  )}
                  {rows !== null && filtered.length === 0 && list.length > 0 && (
                    <tr><td colSpan={8} className="px-3 py-12 text-center">
                      <p className="text-[14px] font-semibold text-slate-700">No AEs match your filters</p>
                      <p className="text-[13px] text-slate-500 mt-1">Try another tab or clear the search and filters.</p>
                    </td></tr>
                  )}
                  {rows !== null && filtered.map((a) => {
                    const st = STATUS[a.status];
                    const [local, domain] = a.email.split("@");
                    return (
                      <tr key={a.email} className={cx("align-middle", busy === a.email && "opacity-60")}>
                        <td className="px-3 py-3.5"><span className="inline-flex items-center gap-2.5 min-w-0"><Avatar name={a.name} size={38} /><span className="font-semibold text-slate-900 truncate max-w-[150px]">{a.name}</span></span></td>
                        <td className="px-3 py-3.5 text-slate-600 max-w-[140px]">{a.jobTitle}{a.team && <span className="block text-[12px] text-slate-400">{a.team}</span>}</td>
                        <td className="px-3 py-3.5 text-slate-600 max-w-[180px] break-words">{local}@<wbr />{domain}</td>
                        <td className="px-3 py-3.5">
                          <span className="inline-flex items-start gap-2">
                            <CalendarDays size={20} className={a.calendarConnected ? "text-emerald-600 shrink-0" : "text-slate-400 shrink-0"} />
                            <span>
                              <span className="block font-semibold text-slate-800 whitespace-nowrap">{a.calendarConnected ? "Connected" : "Not connected"}</span>
                              {a.status === "pending" && a.canManage && !readOnly ? (
                                <button type="button" onClick={() => void resend(a)} className="text-[12.5px] font-semibold text-[#8B2E3A] underline underline-offset-2">Send invite</button>
                              ) : a.demo && a.status === "pending" ? (
                                <button type="button" onClick={() => setInviting(true)} className="text-[12.5px] font-semibold text-[#8B2E3A] underline underline-offset-2">Send invite</button>
                              ) : (
                                <span className="block text-[12px] text-slate-500 whitespace-nowrap">{a.calendarConnected ? "Google Calendar" : a.status === "pending" ? "Invite pending" : "Not linked yet"}</span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3.5">
                          {a.status !== "active" ? <span className="text-slate-400">—</span> : (
                            <span>
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 whitespace-nowrap">
                                <span className={cx("w-2.5 h-2.5 rounded-full", a.busyNow ? "bg-rose-500" : "bg-emerald-500")} />{a.busyNow ? "Busy" : "Available"}
                              </span>
                              <span className="block text-[12px] text-slate-500 whitespace-nowrap">{a.meetingsToday ? `${a.meetingsToday} booked today` : "Nothing booked today"}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-center font-semibold text-slate-800 tabular-nums">{a.meetingsThisWeek}</td>
                        <td className="px-3 py-3.5"><span className={cx("inline-flex px-2.5 py-1 rounded-md text-[12px] font-semibold border", TONE[st.tone].bg, TONE[st.tone].fg, TONE[st.tone].ring)}>{st.label}</span></td>
                        <td className="px-3 py-3.5 text-center"><Kebab items={menu(a)} label={`Actions for ${a.name}`} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 text-[13px] text-slate-500 flex items-center justify-between gap-3 flex-wrap">
              <span>Showing {filtered.length} of {list.length} AEs · meetings counted for the next 7 days</span>
            </div>
            {isDemo && <div className="px-5 pb-4"><DemoNote>These are sample AEs. They&apos;ll be replaced once you invite your first AE.</DemoNote></div>}
          </section>
        </div>

        <aside className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 py-5 min-w-0">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 grid place-items-center shrink-0"><CalendarDays size={19} /></span>
            <div className="min-w-0">
              <h3 className="text-[17px] font-bold text-slate-900">AE availability</h3>
              <p className="text-[14px] text-slate-600 mt-1.5 leading-snug"><span className="font-bold text-slate-900">{connected} of {live.length} AEs</span> have connected their calendars</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3 pl-[52px]">
            <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${connectedPct}%` }} /></div>
            <span className="text-[13px] text-slate-600 tabular-nums w-10 text-right">{connectedPct}%</span>
          </div>
          <h4 className="mt-6 text-[14.5px] font-bold text-slate-900">This week&apos;s availability</h4>
          <div className="mt-3 grid grid-cols-5 gap-3 items-end">
            {weekBars.map((d) => {
              const avail = 100 - d.busyPct;
              const dt = new Date(d.date);
              return (
                <div key={d.date} className="text-center" title={d.capacity ? `${d.busy} meeting${d.busy === 1 ? "" : "s"} booked` : undefined}>
                  <div className="mx-auto w-full max-w-[40px] h-[92px] rounded-md bg-slate-200 overflow-hidden flex flex-col justify-end">
                    <div className="bg-emerald-500 w-full" style={{ height: `${avail}%` }} />
                  </div>
                  <p className="mt-1.5 text-[12px] text-slate-600">{dt.toLocaleDateString("en-US", { weekday: "short" })}</p>
                  <p className="text-[11.5px] text-slate-500">{dt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-4 text-[12.5px] text-slate-600">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />Available</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-300" />Busy</span>
          </div>
          <p className="mt-3 text-[11.5px] text-slate-500 leading-snug">Based on meetings booked in Harvin across your active AEs. Connected calendars will add their busy time here.</p>
        </aside>
      </div>

      {learnMore && (
        <Modal onClose={() => setLearnMore(false)} width={520} label="About AE calendars">
          <div className="p-6">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-[18px] font-bold text-slate-900">How AE availability works</h3>
              <CloseButton onClick={() => setLearnMore(false)} />
            </div>
            <ul className="mt-3 space-y-2.5 text-[13.5px] text-slate-600 leading-relaxed list-disc pl-5">
              <li>Every meeting you book in Harvin is assigned to an AE, so their booked slots are unavailable when you schedule.</li>
              <li>When an AE connects their calendar, only free and busy times are used. Titles, attendees and notes stay private.</li>
              <li>Invited AEs show as <span className="font-semibold">Pending</span> until they accept the email invite and sign in.</li>
              <li>Removing an AE hides them from scheduling; their past meetings stay on record.</li>
            </ul>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setLearnMore(false)} className="h-10 px-5 rounded-xl bg-[#8B2E3A] text-white text-[13.5px] font-semibold hover:bg-[#70232E]">Got it</button>
            </div>
          </div>
        </Modal>
      )}

      {removing && (
        <Modal onClose={() => setRemoving(null)} width={440} label="Remove AE">
          <div className="p-6">
            <h3 className="text-[17px] font-bold text-slate-900">Remove {removing.name}?</h3>
            <p className="text-[13.5px] text-slate-600 mt-2 leading-relaxed">
              They&apos;ll move to Inactive and won&apos;t appear when you schedule meetings{removing.status === "pending" ? ", and their pending invite link stops working" : ""}. Existing meetings stay as they are. You can reactivate them later.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button type="button" onClick={() => setRemoving(null)} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={() => { const a = removing; setRemoving(null); void setActive(a, "remove"); }}
                className="h-10 px-4 rounded-xl bg-rose-600 text-white text-[13.5px] font-semibold hover:bg-rose-700">Remove</button>
            </div>
          </div>
        </Modal>
      )}

      {inviting && (
        <InviteDrawer actor={actor} fromName={me.name} teams={teams} existing={list.filter((a) => !a.demo).map((a) => a.email)} defaultRegion={defaultRegion}
          onClose={() => setInviting(false)} onDone={() => { setInviting(false); void load(); }} toast={toast} />
      )}
    </div>
  );
}

function InviteDrawer({ actor, fromName, teams, existing, defaultRegion, onClose, onDone, toast }: {
  actor: string; fromName: string; teams: string[]; existing: string[]; defaultRegion: string;
  onClose: () => void; onDone: () => void; toast: (k: "ok" | "err", t: string) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(ROLES[0]);
  const [team, setTeam] = useState("");
  const [message, setMessage] = useState(() => template("", fromName));
  const [touched, setTouched] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const [sending, setSending] = useState(false);

  useEffect(() => { if (!touched) setMessage(template(name, fromName)); }, [name, fromName, touched]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !sending) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const teamOptions = Array.from(new Set([...teams, "Pod A", "Pod B", "Pod C"]));

  async function send() {
    const e: { name?: string; email?: string } = {};
    const em = email.trim().toLowerCase();
    if (!name.trim()) e.name = "Enter the AE's name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) e.email = em ? "Enter a valid work email" : "Enter the AE's work email";
    else if (existing.includes(em)) e.email = "This AE is already on your list.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSending(true);
    try {
      const c = await fetch(`/api/sdr/aes?actor=${encodeURIComponent(actor)}&check=${encodeURIComponent(em)}`, { cache: "no-store" });
      const cj = await c.json().catch(() => ({}));
      if (c.ok && cj.exists && cj.sameCompany && cj.entRole && cj.entRole !== "ae") {
        setErrors({ email: `This person is already on your team as ${cj.entRole === "ent_admin" ? "the workspace admin" : "an SDR"}` });
        return;
      }
      if (c.ok && cj.otherWorkspace) { setErrors({ email: "This person already belongs to another workspace." }); return; }

      const r = await fetch("/api/enterprise/invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, email: em, name: name.trim(), role: "ae", region: defaultRegion || team || "General" }),
      });
      const j = await r.json().catch(() => ({}));
      const saved = r.ok || j.invited === true;
      if (!saved) { toast("err", j.error || "Couldn't send the invite. Try again."); return; }

      const p = await fetch("/api/sdr/aes", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, email: em, jobTitle: role, team, message: message.trim() }),
      });
      const pj = await p.json().catch(() => ({}));
      if (!r.ok) toast("err", j.error || "The AE was added, but the invite email couldn't be sent.");
      else if (!p.ok) toast("err", `Invite sent, but the role and team couldn't be saved: ${pj.error || "unknown error"}`);
      else if (message.trim() && !pj.noteSent) toast("err", "Invite sent, but your personal note couldn't be emailed.");
      else toast("ok", `Invite sent to ${em}`);
      onDone();
    } catch {
      toast("err", "Network error. The invite may not have been sent.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Portal>
      <aside role="dialog" aria-label="Invite AE" className="fixed top-0 right-0 bottom-0 z-[60] w-full max-w-[460px] bg-white border-l border-slate-200 shadow-[-12px_0_32px_rgba(15,23,42,0.10)] flex flex-col">
        <div className="flex-1 overflow-y-auto px-8 pt-8 pb-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[24px] font-bold text-slate-900">Invite AE</h2>
            <CloseButton onClick={onClose} />
          </div>
          <p className="text-[14px] text-slate-500 mt-2 leading-relaxed">Invite your AE to Harvin. Once they join, they can connect their calendar.</p>

          <label className="block mt-6">
            <span className="block text-[14.5px] font-semibold text-slate-800 mb-2">Name<span className="text-rose-500"> *</span></span>
            <input value={name} onChange={(e) => { setName(e.target.value.slice(0, 80)); setErrors((x) => ({ ...x, name: undefined })); }} placeholder="Full name"
              className={cx(inputCls, errors.name ? "border-rose-400" : "border-slate-200")} />
            <ErrorText>{errors.name}</ErrorText>
          </label>
          <label className="block mt-5">
            <span className="block text-[14.5px] font-semibold text-slate-800 mb-2">Work email<span className="text-rose-500"> *</span></span>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErrors((x) => ({ ...x, email: undefined })); }} placeholder="name@company.com"
              className={cx(inputCls, errors.email ? "border-rose-400" : "border-slate-200")} />
            <ErrorText>{errors.email}</ErrorText>
          </label>
          <div className="mt-5">
            <span className="block text-[14.5px] font-semibold text-slate-800 mb-2">Role<span className="text-rose-500"> *</span></span>
            <Dropdown value={role} onChange={setRole} options={ROLES.map((r) => ({ value: r, label: r }))} />
          </div>
          <div className="mt-5">
            <span className="block text-[14.5px] font-semibold text-slate-800 mb-2">Team or pod <span className="font-normal text-slate-500">(optional)</span></span>
            <Dropdown value={team} onChange={(v) => setTeam(v === "__none" ? "" : v)} placeholder="No team"
              options={[{ value: "__none", label: "No team" }, ...teamOptions.map((t) => ({ value: t, label: t }))]} />
          </div>
          <label className="block mt-5">
            <span className="block text-[14.5px] font-semibold text-slate-800 mb-2">Message <span className="font-normal text-slate-500">(optional)</span></span>
            <textarea value={message} rows={9} maxLength={MESSAGE_MAX} onChange={(e) => { setTouched(true); setMessage(e.target.value.slice(0, MESSAGE_MAX)); }}
              className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-white text-[14px] text-slate-800 leading-relaxed focus:outline-none focus:border-[#8B2E3A] resize-y" />
            <span className="block text-right text-[12px] text-slate-500">{message.length}/{MESSAGE_MAX}</span>
          </label>
          <p className="mt-1 text-[12px] text-slate-500 leading-relaxed">Your message is emailed with the invite link.</p>
        </div>
        <footer className="shrink-0 px-8 py-5 border-t border-slate-100 flex gap-3">
          <button type="button" disabled={sending} onClick={onClose} className="flex-1 h-12 rounded-xl border border-slate-200 text-[15px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
          <button type="button" disabled={sending} onClick={send}
            className="flex-1 h-12 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm inline-flex items-center justify-center gap-2 disabled:opacity-70">
            {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}Send Invite
          </button>
        </footer>
      </aside>
    </Portal>
  );
}

