"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, FileText, Filter, MapPin, Pencil, Phone, Plus, Target, Users, Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Toast, useToast } from "@/components/enterprise/sdr/meetings/ui";
import { PageLoader } from "@/components/page-loader";
import { fmtRange, fmtTime, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
import type { AeMeeting } from "@/lib/enterprise/ae-meetings";
import MiniCalendar from "./mini-calendar";
import CreateMeetingDrawer, { type DrawerKind } from "./create-meeting-drawer";
import {
  DEFAULT_COLORS, KIND_LABEL, KIND_ORDER, SWATCHES, addDays, kindOf, loadColors, sameDay, saveColors, startOfDay, startOfWeek, subLine, ymd,
  type KindKey,
} from "./meeting-kinds";

type Payload = {
  meetings: AeMeeting[];
  stats: { today: number; upcoming: number; completedThisWeek: number; followUpsDue: number; awaitingOutcome: number };
  me: { email: string; name: string; title: string };
};

type View = "Day" | "Week" | "Month";

const HOUR_PX = 64;
const STAGE_NAMES: Record<string, string> = {
  discovery: "Discovery", qualification: "Qualification", evaluation: "Evaluation", solutioning: "Solutioning",
  proposal: "Proposal", negotiation: "Negotiation", closed_won: "Closed Won", closed_lost: "Closed Lost",
};

function MeetingIcon({ m, size }: { m: AeMeeting; size: number }) {
  if (m.source === "sdr" || m.source === "internal") return <Users size={size} />;
  if (m.stage === "proposal") return <FileText size={size} />;
  const p = m.platform.toLowerCase();
  if (p.includes("phone")) return <Phone size={size} />;
  if (p.includes("person")) return <MapPin size={size} />;
  return <Video size={size} />;
}

function CheckRow({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left text-[13px] text-slate-700 hover:bg-slate-50">
      <span className={cx("w-4 h-4 rounded border grid place-items-center shrink-0", on ? "bg-[#C94C1E] border-[#C94C1E] text-white" : "border-slate-300")}>{on && <Check size={11} strokeWidth={3} />}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function rangeLabel(view: View, anchor: Date, days: Date[]): string {
  if (view === "Day") return anchor.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
  if (view === "Month") return anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const a = days[0];
  const b = days[days.length - 1];
  if (a.getMonth() === b.getMonth()) return `${a.toLocaleDateString("en-US", { month: "short" })} ${a.getDate()} – ${b.getDate()}, ${b.getFullYear()}`;
  return `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${b.getFullYear()}`;
}

function StatCard({ icon: Icon, color, value, label }: { icon: LucideIcon; color: string; value: number; label: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3.5 flex items-center gap-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
      <span className="w-11 h-11 rounded-xl grid place-items-center shrink-0" style={{ background: `${color}14`, color }}>
        <Icon size={21} strokeWidth={1.9} />
      </span>
      <div className="min-w-0">
        <p className="text-[24px] leading-none font-bold text-slate-900 tabular-nums">{value}</p>
        <p className="text-[13px] text-slate-500 mt-1 truncate">{label}</p>
      </div>
    </div>
  );
}

type Placed = { m: AeMeeting; lane: number; lanes: number };

function placeDay(list: AeMeeting[]): Placed[] {
  const sorted = [...list].sort((a, b) => a.startAt - b.startAt);
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = 0;
  const flush = () => {
    const lanes = cluster.reduce((n, p) => Math.max(n, p.lane + 1), 1);
    for (const p of cluster) p.lanes = lanes;
    out.push(...cluster);
    cluster = [];
  };
  for (const m of sorted) {
    const end = m.startAt + m.durationMin * 60_000;
    if (cluster.length && m.startAt >= clusterEnd) { flush(); clusterEnd = 0; }
    const used = new Set(cluster.filter((p) => p.m.startAt + p.m.durationMin * 60_000 > m.startAt).map((p) => p.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ m, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, end);
  }
  if (cluster.length) flush();
  return out;
}

function EventBlock({ p, color, top, height, onOpen }: { p: Placed; color: string; top: number; height: number; onOpen: () => void }) {
  const width = 100 / p.lanes;
  const compact = height < 56;
  return (
    <button type="button" onClick={onOpen} title={`${p.m.title} · ${fmtRange(p.m.startAt, p.m.durationMin)}`}
      className="absolute rounded-lg text-left overflow-hidden px-2.5 py-1.5 border-l-[3px] hover:shadow-md hover:z-10 transition-shadow"
      style={{ top, height, left: `calc(${p.lane * width}% + 3px)`, width: `calc(${width}% - 6px)`, background: `${color}1F`, borderLeftColor: color }}>
      <span className="absolute right-1.5 top-1.5" style={{ color }}><MeetingIcon m={p.m} size={compact ? 12 : 15} /></span>
      <p className={cx("font-semibold text-slate-900 leading-tight pr-4", compact ? "text-[11.5px] truncate" : "text-[12.5px] line-clamp-2")}>
        {p.m.company && p.m.source !== "internal" ? <>{p.m.company}<br />{p.m.meetingType}</> : p.m.title}
      </p>
      {!compact && <p className="text-[11.5px] text-slate-600 mt-0.5 truncate">{fmtRange(p.m.startAt, p.m.durationMin)}</p>}
      {height >= 84 && <p className="text-[11.5px] text-slate-500 truncate">{p.m.source === "sdr" ? `(Booked by ${p.m.bookedByName.split(" ")[0]})` : subLine(p.m)}</p>}
    </button>
  );
}

function TimeGrid({ days, events, colors, now, onOpen, onPickDay }: {
  days: Date[]; events: AeMeeting[]; colors: Record<KindKey, string>; now: number; onOpen: (m: AeMeeting) => void; onPickDay: (d: Date) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const byDay = days.map((d) => events.filter((m) => sameDay(new Date(m.startAt), d)));
  let startHour = 8;
  let endHour = 19;
  for (const list of byDay) {
    for (const m of list) {
      const s = new Date(m.startAt);
      startHour = Math.min(startHour, s.getHours());
      const e = new Date(m.startAt + m.durationMin * 60_000);
      endHour = Math.max(endHour, e.getHours() + (e.getMinutes() > 0 ? 1 : 0));
    }
  }
  endHour = Math.min(24, endHour);
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const today = new Date(now);
  const nowMin = today.getHours() * 60 + today.getMinutes();
  return (
    <div ref={scroller} className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid border-b border-slate-200" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => {
            const isToday = sameDay(d, today);
            return (
              <button key={d.toISOString()} type="button" onClick={() => onPickDay(d)}
                className={cx("py-3 text-center border-l border-slate-100 relative", isToday && "bg-[#FDF0E9]")}>
                <p className={cx("text-[14px] font-semibold", isToday ? "text-[#C94C1E]" : "text-slate-800")}>{d.toLocaleDateString("en-US", { weekday: "short" })}</p>
                <p className={cx("text-[13.5px]", isToday ? "text-[#C94C1E] font-semibold" : "text-slate-600")}>{d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>
                {isToday && <span className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#E8602C]" />}
              </button>
            );
          })}
        </div>
        <div className="grid relative" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div>
            {hours.map((h) => (
              <div key={h} className="relative text-right pr-2.5" style={{ height: HOUR_PX }}>
                <span className="absolute right-2.5 -top-2 text-[11.5px] text-slate-500 whitespace-nowrap">
                  {h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`}
                </span>
              </div>
            ))}
          </div>
          {days.map((d, i) => {
            const isToday = sameDay(d, today);
            const placed = placeDay(byDay[i]);
            return (
              <div key={d.toISOString()} className={cx("relative border-l border-slate-100", isToday && "bg-[#FDF0E9]/60")} style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, k) => <div key={h} className="absolute left-0 right-0 border-t border-slate-100" style={{ top: k * HOUR_PX }} />)}
                {isToday && nowMin >= startHour * 60 && nowMin <= endHour * 60 && (
                  <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: ((nowMin - startHour * 60) / 60) * HOUR_PX }}>
                    <span className="absolute -left-1 -top-[4px] w-2 h-2 rounded-full bg-rose-500" />
                    <div className="h-px bg-rose-500" />
                  </div>
                )}
                {placed.map((p) => {
                  const s = new Date(p.m.startAt);
                  const mins = s.getHours() * 60 + s.getMinutes() - startHour * 60;
                  const top = (mins / 60) * HOUR_PX + 2;
                  const height = Math.max(26, (p.m.durationMin / 60) * HOUR_PX - 4);
                  return <EventBlock key={p.m.key} p={p} color={colors[kindOf(p.m)]} top={top} height={height} onOpen={() => onOpen(p.m)} />;
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthGrid({ anchor, events, colors, now, onOpen, onPickDay }: {
  anchor: Date; events: AeMeeting[]; colors: Record<KindKey, string>; now: number; onOpen: (m: AeMeeting) => void; onPickDay: (d: Date) => void;
}) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const shown = cells[35].getMonth() !== anchor.getMonth() ? cells.slice(0, 35) : cells;
  const today = new Date(now);
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid grid-cols-7 border-b border-slate-200">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <p key={d} className="py-2.5 text-center text-[13px] font-semibold text-slate-600">{d}</p>)}
        </div>
        <div className="grid grid-cols-7">
          {shown.map((d) => {
            const list = events.filter((m) => sameDay(new Date(m.startAt), d)).sort((a, b) => a.startAt - b.startAt);
            const inMonth = d.getMonth() === anchor.getMonth();
            const isToday = sameDay(d, today);
            return (
              <div key={d.toISOString()} className={cx("min-h-[112px] border-b border-l border-slate-100 p-1.5", !inMonth && "bg-slate-50/60", isToday && "bg-[#FDF0E9]/70")}>
                <button type="button" onClick={() => onPickDay(d)}
                  className={cx("w-7 h-7 rounded-full text-[12.5px] font-semibold tabular-nums", isToday ? "bg-[#E8602C] text-white" : inMonth ? "text-slate-700 hover:bg-slate-100" : "text-slate-400 hover:bg-slate-100")}>
                  {d.getDate()}
                </button>
                <div className="mt-1 space-y-1">
                  {list.slice(0, 3).map((m) => {
                    const c = colors[kindOf(m)];
                    return (
                      <button key={m.key} type="button" onClick={() => onOpen(m)} title={m.title}
                        className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-left text-[11.5px] hover:brightness-95" style={{ background: `${c}1F` }}>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: c }} />
                        <span className="text-slate-500 tabular-nums shrink-0">{fmtTime(m.startAt).replace(":00", "")}</span>
                        <span className="text-slate-800 font-medium truncate">{m.company || m.title}</span>
                      </button>
                    );
                  })}
                  {list.length > 3 && (
                    <button type="button" onClick={() => onPickDay(d)} className="px-1.5 text-[11.5px] font-semibold text-[#C94C1E] hover:underline">+{list.length - 3} more</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FilterMenu({ kinds, setKinds, types, setTypes, stages, setStages, allTypes, allStages, onClose }: {
  kinds: Set<KindKey>; setKinds: (s: Set<KindKey>) => void; types: Set<string>; setTypes: (s: Set<string>) => void;
  stages: Set<string>; setStages: (s: Set<string>) => void; allTypes: string[]; allStages: string[]; onClose: () => void;
}) {
  const toggle = <T,>(set: Set<T>, v: T, apply: (s: Set<T>) => void) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v); else next.add(v);
    apply(next);
  };
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="absolute right-0 z-40 mt-2 w-[300px] bg-white border border-slate-200 rounded-2xl shadow-xl p-3 max-h-[70vh] overflow-y-auto">
        <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Category</p>
        {KIND_ORDER.map((k) => <CheckRow key={k} on={kinds.has(k)} label={KIND_LABEL[k]} onClick={() => toggle(kinds, k, setKinds)} />)}
        {allTypes.length > 0 && <p className="px-2 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Meeting type</p>}
        {allTypes.map((t) => <CheckRow key={t} on={types.has(t)} label={t} onClick={() => toggle(types, t, setTypes)} />)}
        {allStages.length > 0 && <p className="px-2 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Stage</p>}
        {allStages.map((s) => <CheckRow key={s} on={stages.has(s)} label={STAGE_NAMES[s] || s} onClick={() => toggle(stages, s, setStages)} />)}
        <div className="flex items-center justify-between pt-3 mt-2 border-t border-slate-100 px-1">
          <button type="button" onClick={() => { setKinds(new Set()); setTypes(new Set()); setStages(new Set()); }} className="text-[13px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>
          <button type="button" onClick={onClose} className="h-8 px-3.5 rounded-lg bg-[#C94C1E] text-white text-[12.5px] font-semibold hover:bg-[#A93D18]">Done</button>
        </div>
      </div>
    </>
  );
}

function Legend({ colors, onSave }: { colors: Record<KindKey, string>; onSave: (c: Record<KindKey, string>) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(colors);
  const [picking, setPicking] = useState<KindKey | null>(null);
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-[15px] font-bold text-slate-900">Meeting Types & Colors</p>
        {editing ? (
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setDraft({ ...DEFAULT_COLORS })} className="text-[12.5px] font-semibold text-slate-500 hover:text-slate-800">Reset</button>
            <button type="button" onClick={() => { onSave(draft); setEditing(false); setPicking(null); }} className="text-[13px] font-semibold text-[#2563EB] hover:underline">Save</button>
          </div>
        ) : (
          <button type="button" onClick={() => { setDraft(colors); setEditing(true); }} className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2563EB] hover:underline">
            <Pencil size={13} /> Edit
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {KIND_ORDER.map((k) => {
          const c = editing ? draft[k] : colors[k];
          return (
            <li key={k}>
              <div className="flex items-start gap-2.5">
                {editing ? (
                  <button type="button" onClick={() => setPicking(picking === k ? null : k)} aria-label={`Change colour for ${KIND_LABEL[k]}`}
                    className="mt-0.5 w-4 h-4 rounded-full ring-2 ring-offset-1 ring-slate-200 shrink-0" style={{ background: c }} />
                ) : (
                  <span className="mt-1 w-3 h-3 rounded-full shrink-0" style={{ background: c }} />
                )}
                <div className="min-w-0">
                  <p className="text-[13px] text-slate-700 leading-tight">{KIND_LABEL[k]}</p>
                  {k === "discovery" && <p className="text-[11px] text-slate-400">Auto-colored</p>}
                </div>
              </div>
              {editing && picking === k && (
                <div className="mt-2 ml-6 flex flex-wrap gap-1.5">
                  {SWATCHES.map((s) => (
                    <button key={s} type="button" onClick={() => { setDraft((d) => ({ ...d, [k]: s })); setPicking(null); }} aria-label={s}
                      className={cx("w-6 h-6 rounded-full", draft[k] === s && "ring-2 ring-offset-1 ring-slate-500")} style={{ background: s }} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type GoogleEvent = { id: string; title: string; start: number; end: number; allDay: boolean; link: string; meetLink: string; location: string };

function googleAsMeeting(e: GoogleEvent): AeMeeting {
  return {
    key: `gcal:${e.id}`, source: "google", projectId: "", id: e.id, title: e.title, meetingType: "Google Calendar",
    company: "", domain: "", prospect: e.location, prospectTitle: "", email: "", phone: "", linkedin: "", industry: "", location: e.location,
    startAt: e.start, durationMin: Math.max(15, Math.round((e.end - e.start) / 60_000)), tz: "", platform: e.meetLink ? "Google Meet" : "",
    link: e.link, status: e.end < Date.now() ? "completed" : "upcoming", rawStatus: "", stage: "", outcome: "", feedback: "", disqualReason: "",
    bookedByName: "", bookedByEmail: "", bookedByRole: "AE", sdrNotes: "", aeNotes: [], client: "", campaign: "", channel: "",
    opportunityId: "", attendees: "", createdAt: 0,
  };
}

function CalendarConnect({ cal, busy, error, count, onConnect, onDisconnect }: {
  cal: { configured: boolean; connected: boolean; account: string; viaImpersonation: boolean } | null;
  busy: boolean; error: string; count: number; onConnect: () => void; onDisconnect: () => void;
}) {
  if (!cal) return null;
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-xl bg-[#E6F6F5] text-[#0EA5A4] grid place-items-center shrink-0"><CalendarDays size={17} /></span>
        <div className="min-w-0">
          <p className="text-[14px] font-bold text-slate-900">Google Calendar</p>
          <p className="text-[12px] text-slate-500 truncate">{cal.connected ? `Connected${cal.account ? ` · ${cal.account}` : ""}` : "Not connected"}</p>
        </div>
      </div>
      {cal.connected ? (
        <>
          <p className="mt-3 text-[12.5px] text-slate-600 leading-snug">{error ? error : `Your calendar events appear here (${count} this period), and SDRs see when you're busy before booking.`}</p>
          <button type="button" disabled={busy} onClick={onDisconnect} className="mt-3 w-full h-9 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Disconnect</button>
        </>
      ) : (
        <>
          <p className="mt-3 text-[12.5px] text-slate-600 leading-snug">Connect your calendar so your other meetings show here and SDRs only book you when you&apos;re free.</p>
          {!cal.configured ? (
            <p className="mt-3 text-[12px] text-amber-700">Google Calendar isn&apos;t set up on this server yet.</p>
          ) : (
            <button type="button" disabled={busy} onClick={onConnect} className="mt-3 w-full h-9 rounded-lg bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold disabled:opacity-60">{busy ? "Opening Google…" : "Connect Google Calendar"}</button>
          )}
        </>
      )}
    </div>
  );
}

export default function AeCalendar() {
  const router = useRouter();
  const actor = useAeActor();
  const { data, error, loading, reload } = useAeData<Payload>("/api/ae/meetings");
  const [now, setNow] = useState(() => Date.now());
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [view, setView] = useState<View>("Week");
  const [kinds, setKinds] = useState<Set<KindKey>>(new Set());
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [stages, setStages] = useState<Set<string>>(new Set());
  const [filterOpen, setFilterOpen] = useState(false);
  const [createMenu, setCreateMenu] = useState(false);
  const params = useSearchParams();
  const [drawer, setDrawer] = useState<DrawerKind | null>(() => (params?.get("create") ? "ae" : null));
  const [colors, setColors] = useState<Record<KindKey, string>>(DEFAULT_COLORS);
  const [colorsFor, setColorsFor] = useState("");
  const [toast, showToast] = useToast();

  if (actor && colorsFor !== actor) {
    setColorsFor(actor);
    setColors(loadColors(actor));
  }

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const [cal, setCal] = useState<{ configured: boolean; connected: boolean; account: string; viaImpersonation: boolean } | null>(null);
  const [calBusy, setCalBusy] = useState(false);
  const [calTick, setCalTick] = useState(0);
  const [gEvents, setGEvents] = useState<{ range: string; events: GoogleEvent[]; error: string }>({ range: "", events: [], error: "" });
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/ae/calendar?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j) setCal({ configured: !!j.configured, connected: !!j.connected, account: String(j.account || ""), viaImpersonation: !!j.viaImpersonation }); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [actor, calTick]);
  const calState = params?.get("calendar") || "";
  const [calNoticeShown, setCalNoticeShown] = useState(false);
  if (calState && !calNoticeShown) {
    setCalNoticeShown(true);
    const text = calState === "connected" ? "Google Calendar connected" : calState === "denied" ? "Calendar connection was cancelled" : calState === "no_refresh" ? "Google didn't grant offline access — try connecting again" : "Couldn't connect Google Calendar — try again";
    setTimeout(() => { showToast(calState === "connected" ? "ok" : "err", text); router.replace("/ae"); }, 0);
  }
  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const rangeFrom = Math.min(startOfWeek(anchor).getTime(), startOfWeek(monthStart).getTime());
  const rangeTo = Math.max(startOfWeek(anchor).getTime() + 7 * 86_400_000, startOfWeek(monthStart).getTime() + 42 * 86_400_000);
  const rangeKey = `${rangeFrom}:${rangeTo}`;
  useEffect(() => {
    if (!actor || !cal?.connected) return;
    let off = false;
    fetch(`/api/ae/calendar/events?actor=${encodeURIComponent(actor)}&from=${rangeFrom}&to=${rangeTo}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) setGEvents({ range: rangeKey, events: Array.isArray(j.events) ? j.events : [], error: String(j.error || "") }); })
      .catch(() => { if (!off) setGEvents({ range: rangeKey, events: [], error: "Couldn't load Google Calendar" }); });
    return () => { off = true; };
  }, [actor, cal?.connected, rangeFrom, rangeTo, rangeKey, calTick]);

  async function connectCalendar() {
    setCalBusy(true);
    const r = await fetch("/api/ae/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "connect", ret: "/ae" }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && j.url) { window.location.href = j.url; return; }
    setCalBusy(false);
    showToast("err", j.error || "Couldn't start the Google sign-in");
  }
  async function disconnectCalendar() {
    setCalBusy(true);
    const r = await fetch("/api/ae/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "disconnect" }) }).catch(() => null);
    setCalBusy(false);
    if (!r?.ok) { showToast("err", "Couldn't disconnect"); return; }
    setGEvents({ range: "", events: [], error: "" });
    setCalTick((t) => t + 1);
    showToast("ok", "Google Calendar disconnected");
  }

  const harvin = useMemo(() => (data?.meetings || []).filter((m) => m.status !== "cancelled" && m.startAt > 0), [data]);
  const google = useMemo(() => {
    if (!cal?.connected) return [] as AeMeeting[];
    return gEvents.events
      .filter((e) => !e.allDay && !harvin.some((m) => Math.abs(m.startAt - e.start) < 60_000))
      .map((e) => googleAsMeeting(e));
  }, [cal?.connected, gEvents.events, harvin]);
  const all = useMemo(() => [...harvin, ...google].sort((a, b) => a.startAt - b.startAt), [harvin, google]);
  const allTypes = useMemo(() => Array.from(new Set(all.map((m) => m.meetingType).filter(Boolean))).sort(), [all]);
  const allStages = useMemo(() => Array.from(new Set(all.map((m) => m.stage).filter(Boolean))), [all]);
  const events = useMemo(() => all.filter((m) => (!kinds.size || kinds.has(kindOf(m)))
    && (!types.size || types.has(m.meetingType))
    && (!stages.size || stages.has(m.stage))), [all, kinds, types, stages]);
  const busyDays = useMemo(() => new Set(all.map((m) => ymd(new Date(m.startAt)))), [all]);

  const weekStart = startOfWeek(anchor);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const days = view === "Day" ? [anchor] : weekDays.filter((d, i) => i < 5 || events.some((m) => sameDay(new Date(m.startAt), d)));

  const shift = (dir: number) => {
    if (view === "Day") setAnchor((a) => addDays(a, dir));
    else if (view === "Week") setAnchor((a) => addDays(a, dir * 7));
    else setAnchor((a) => new Date(a.getFullYear(), a.getMonth() + dir, 1));
  };
  const open = (m: AeMeeting) => {
    if (m.source === "google") { if (m.link) window.open(m.link, "_blank", "noopener"); return; }
    router.push(`/ae/meetings/${encodeURIComponent(m.key)}`);
  };
  const pickDay = (d: Date) => { setAnchor(startOfDay(d)); setView("Day"); };

  const today = new Date(now);
  const agenda = all.filter((m) => sameDay(new Date(m.startAt), today)).sort((a, b) => a.startAt - b.startAt);
  const firstName = (data?.me.name || "").split(" ")[0];
  const filterCount = kinds.size + types.size + stages.size;

  if (loading && !data) return <div className="px-8 py-6"><PageLoader /></div>;

  return (
    <div className="px-8 pt-4 pb-10 max-w-[1680px]">
      <div className="grid grid-cols-1 @min-[1180px]:grid-cols-[minmax(0,1fr)_auto] gap-5 items-center mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">
            {greeting(today.getHours())}{firstName ? `, ${firstName}` : ""}! <span aria-hidden>👋</span>
          </h1>
          <p className="text-[15px] text-slate-500 mt-1">Here&apos;s your schedule for today. Stay prepared, close more opportunities.</p>
        </div>
        <div className="grid grid-cols-2 @min-[760px]:grid-cols-4 gap-3 @min-[1180px]:w-[840px]">
          <StatCard icon={CalendarDays} color="#3B6FE0" value={data?.stats.today || 0} label="Today's Meetings" />
          <StatCard icon={Clock} color="#E5484D" value={data?.stats.upcoming || 0} label="Upcoming" />
          <StatCard icon={CheckCircle2} color="#22A06B" value={data?.stats.completedThisWeek || 0} label="Completed (This Week)" />
          <StatCard icon={Target} color="#E8602C" value={data?.stats.followUpsDue || 0} label="Follow-ups Due" />
        </div>
      </div>

      {error && <p className="mb-4 text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5">{error} <button type="button" onClick={reload} className="font-semibold underline">Try again</button></p>}

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 border-b border-slate-200">
            <button type="button" onClick={() => setAnchor(startOfDay(new Date()))} className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-800 hover:bg-slate-50">Today</button>
            <div className="inline-flex rounded-xl border border-slate-200 overflow-hidden">
              <button type="button" aria-label="Previous" onClick={() => shift(-1)} className="w-10 h-10 grid place-items-center text-slate-600 hover:bg-slate-50"><ChevronLeft size={17} /></button>
              <button type="button" aria-label="Next" onClick={() => shift(1)} className="w-10 h-10 grid place-items-center text-slate-600 hover:bg-slate-50 border-l border-slate-200"><ChevronRight size={17} /></button>
            </div>
            <p className="text-[18px] font-bold text-slate-900 mr-auto whitespace-nowrap">{rangeLabel(view, anchor, days)}</p>
            <div className="inline-flex p-1 rounded-xl border border-slate-200 bg-white">
              {(["Day", "Week", "Month"] as View[]).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)}
                  className={cx("px-4 py-1.5 rounded-lg text-[13px] font-medium", view === v ? "bg-[#E9EEFB] text-slate-900 font-semibold" : "text-slate-600 hover:text-slate-900")}>{v}</button>
              ))}
            </div>
            <div className="relative">
              <button type="button" onClick={() => setFilterOpen((o) => !o)}
                className={cx("inline-flex items-center gap-2 h-10 px-4 rounded-xl border text-[13.5px] font-semibold", filterCount ? "border-[#F3B79A] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-800 hover:bg-slate-50")}>
                <Filter size={15} /> Filters{filterCount ? ` (${filterCount})` : ""}
              </button>
              {filterOpen && (
                <FilterMenu kinds={kinds} setKinds={setKinds} types={types} setTypes={setTypes} stages={stages} setStages={setStages}
                  allTypes={allTypes} allStages={allStages} onClose={() => setFilterOpen(false)} />
              )}
            </div>
            <div className="relative">
              <div className="inline-flex rounded-xl overflow-hidden shadow-sm">
                <button type="button" onClick={() => setDrawer("ae")} className="inline-flex items-center gap-2 h-10 pl-4 pr-3.5 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold">
                  <Plus size={16} /> Create Meeting
                </button>
                <button type="button" aria-label="More create options" onClick={() => setCreateMenu((o) => !o)} className="h-10 px-2.5 bg-[#C94C1E] hover:bg-[#A93D18] text-white border-l border-white/25">
                  <ChevronDown size={16} />
                </button>
              </div>
              {createMenu && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setCreateMenu(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
                    <button type="button" onClick={() => { setCreateMenu(false); setDrawer("ae"); }} className="w-full flex items-start gap-2.5 px-3.5 py-2 text-left hover:bg-slate-50">
                      <Video size={15} className="mt-0.5 text-[#C94C1E]" />
                      <span><span className="block text-[13.5px] font-semibold text-slate-800">Prospect / client meeting</span><span className="block text-[12px] text-slate-500">Demo, evaluation, proposal…</span></span>
                    </button>
                    <button type="button" onClick={() => { setCreateMenu(false); setDrawer("internal"); }} className="w-full flex items-start gap-2.5 px-3.5 py-2 text-left hover:bg-slate-50">
                      <Users size={15} className="mt-0.5 text-slate-500" />
                      <span><span className="block text-[13.5px] font-semibold text-slate-800">Internal meeting</span><span className="block text-[12px] text-slate-500">Syncs, pipeline reviews…</span></span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          {view === "Month"
            ? <MonthGrid anchor={anchor} events={events} colors={colors} now={now} onOpen={open} onPickDay={pickDay} />
            : <TimeGrid days={days} events={events} colors={colors} now={now} onOpen={open} onPickDay={pickDay} />}
          {all.length === 0 && !error && (
            <p className="px-5 py-4 text-[13px] text-slate-500 border-t border-slate-100">No meetings yet. Meetings your SDRs book for you show up here automatically — or use Create Meeting to add your own.</p>
          )}
        </section>

        <div className="space-y-4 min-w-0">
          <MiniCalendar selected={anchor} today={today} busyDays={busyDays} onPick={(d) => setAnchor(startOfDay(d))} />
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[15px] font-bold text-slate-900">Today&apos;s Agenda</p>
              <span className="text-[12.5px] text-slate-500">{agenda.length} meeting{agenda.length === 1 ? "" : "s"}</span>
            </div>
            {agenda.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-slate-500">Nothing on your calendar today.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {agenda.map((m) => (
                  <li key={m.key}>
                    <button type="button" onClick={() => open(m)} className="w-full flex items-center gap-3 py-2.5 text-left group">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: colors[kindOf(m)] }} />
                      <span className="w-[62px] shrink-0 text-[12.5px] text-slate-600 tabular-nums">{fmtTime(m.startAt)}</span>
                      <span className="min-w-0 flex-1 border-l border-slate-100 pl-3">
                        <span className="block text-[13px] font-semibold text-slate-900 truncate">{m.company && m.source !== "internal" ? `${m.company} – ${m.meetingType}` : m.title}</span>
                        <span className="block text-[12px] text-slate-500 truncate">{subLine(m)}</span>
                      </span>
                      <ChevronRight size={16} className="text-slate-400 group-hover:text-slate-700 shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <CalendarConnect cal={cal} busy={calBusy} error={gEvents.error} count={google.length} onConnect={() => void connectCalendar()} onDisconnect={() => void disconnectCalendar()} />
          <Legend colors={colors} onSave={(c) => { setColors(c); saveColors(actor, c); showToast("ok", "Calendar colours saved"); }} />
        </div>
      </div>

      {drawer && (
        <CreateMeetingDrawer kind={drawer} date={ymd(anchor)} onClose={() => setDrawer(null)}
          onCreated={(m) => {
            setDrawer(null);
            showToast("ok", "Meeting added to your calendar");
            if (m?.startAt) setAnchor(startOfDay(new Date(m.startAt)));
            reload();
          }} />
      )}
      <Toast msg={toast} />
    </div>
  );
}
