"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, FileText, Filter, MapPin, Phone, Plus, Users, Video,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Toast, useToast } from "@/components/enterprise/sdr/meetings/ui";
import { PageLoader } from "@/components/page-loader";
import { CompanyLogo, fmtRange, fmtTime, until, useAeActor, useAeData } from "@/components/enterprise/ae/ae-ui";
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

const C = {
  amber: "#8B2E3A", amberDeep: "#70232E", amberSoft: "var(--warm-amber-soft)", ink: "var(--warm-ink)", inkSoft: "var(--warm-ink-soft)", muted: "var(--warm-muted)",
  beige: "var(--warm-beige)", wash: "var(--warm-wash)", line: "var(--warm-line)", hair: "var(--warm-beige-deep)",
};

const HOUR_PX = 60;
const STAGE_NAMES: Record<string, string> = {
  discovery: "Discovery", qualification: "Qualification", evaluation: "Evaluation", solutioning: "Solutioning",
  proposal: "Proposal", negotiation: "Negotiation", closed_won: "Closed won", closed_lost: "Closed lost",
};

function MeetingIcon({ m, size }: { m: AeMeeting; size: number }) {
  if (m.source === "sdr" || m.source === "internal") return <Users size={size} />;
  if (m.stage === "proposal") return <FileText size={size} />;
  const p = m.platform.toLowerCase();
  if (p.includes("phone")) return <Phone size={size} />;
  if (p.includes("person")) return <MapPin size={size} />;
  return <Video size={size} />;
}

function headline(m: AeMeeting): string {
  return m.company && m.source !== "internal" && m.source !== "google" ? m.company : m.title;
}

function CheckRow({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left text-[13px] text-[#4A433C] hover:bg-[#FBF8F3]">
      <span className={cx("w-4 h-4 rounded border grid place-items-center shrink-0", on ? "bg-[#1A1714] border-[#1A1714] text-white" : "border-[#CFC4B4]")}>{on && <Check size={11} strokeWidth={3} />}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function rangeLabel(view: View, anchor: Date, days: Date[]): string {
  if (view === "Day") return anchor.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  if (view === "Month") return anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const a = days[0];
  const b = days[days.length - 1];
  if (a.getMonth() === b.getMonth()) return `${a.toLocaleDateString("en-US", { month: "long" })} ${a.getDate()} – ${b.getDate()}, ${b.getFullYear()}`;
  return `${a.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${b.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${b.getFullYear()}`;
}

function StatStrip({ items }: { items: Array<{ label: string; value: number; hint: string; accent?: boolean }> }) {
  return (
    <div className="grid grid-cols-2 @min-[720px]:grid-cols-5 bg-white border border-[#E6DBCB] rounded-xl overflow-hidden">
      {items.map((s, i) => (
        <div key={s.label} className={cx("px-5 py-4 min-w-0 border-[#EFE6D8]", i > 0 && "@min-[720px]:border-l", i % 2 === 1 && "border-l @min-[720px]:border-l", i >= 2 && "border-t @min-[720px]:border-t-0")}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8A7E70] truncate">{s.label}</p>
          <p className={cx("mt-1.5 text-[26px] leading-none font-semibold tabular-nums", s.accent && s.value > 0 ? "text-[#8B2E3A]" : "text-[#1A1714]")}>{s.value}</p>
          <p className="mt-1.5 text-[12px] text-[#8A7E70] truncate">{s.hint}</p>
        </div>
      ))}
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

function EventBlock({ p, color, top, height, past, onOpen }: { p: Placed; color: string; top: number; height: number; past: boolean; onOpen: () => void }) {
  const width = 100 / p.lanes;
  const compact = height < 50;
  return (
    <button type="button" onClick={onOpen} title={`${p.m.title} · ${fmtRange(p.m.startAt, p.m.durationMin)}`}
      className={cx("absolute rounded-md text-left overflow-hidden pl-2.5 pr-2 py-1 border border-l-[3px] bg-white hover:z-10 hover:shadow-[0_4px_14px_rgba(26,23,20,0.12)] transition-shadow", past && "opacity-60")}
      style={{ top, height, left: `calc(${p.lane * width}% + 3px)`, width: `calc(${width}% - 6px)`, borderColor: `${color}40`, borderLeftColor: color, background: `linear-gradient(0deg, ${color}0D, ${color}0D), #fff` }}>
      <div className="flex items-start gap-1.5">
        <p className={cx("flex-1 min-w-0 font-semibold text-[#1A1714] leading-tight", compact ? "text-[11.5px] truncate" : "text-[12.5px] line-clamp-2")}>{headline(p.m)}</p>
        <span className="shrink-0 mt-px" style={{ color }}><MeetingIcon m={p.m} size={12} /></span>
      </div>
      {!compact && <p className="text-[11.5px] text-[#4A433C] mt-0.5 truncate tabular-nums">{fmtRange(p.m.startAt, p.m.durationMin)}</p>}
      {height >= 78 && <p className="text-[11.5px] text-[#8A7E70] truncate">{p.m.source === "internal" || p.m.source === "google" ? subLine(p.m) : p.m.meetingType}</p>}
    </button>
  );
}

function hourLabel(h: number): string {
  return h === 0 ? "12 AM" : h < 12 ? `${h} AM` : h === 12 ? "12 PM" : `${h - 12} PM`;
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
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;
  return (
    <div ref={scroller} className="overflow-x-auto">
      <div className="min-w-[640px]">
        <div className="grid border-b border-[#E6DBCB]" style={{ gridTemplateColumns: cols }}>
          <div />
          {days.map((d) => {
            const isToday = sameDay(d, today);
            const count = events.filter((m) => sameDay(new Date(m.startAt), d)).length;
            return (
              <button key={d.toISOString()} type="button" onClick={() => onPickDay(d)}
                className="py-2.5 px-3 text-left border-l border-[#EFE6D8] hover:bg-[#FBF8F3] transition-colors">
                <p className={cx("text-[11px] font-semibold uppercase tracking-[0.1em]", isToday ? "text-[#8B2E3A]" : "text-[#8A7E70]")}>{d.toLocaleDateString("en-US", { weekday: "short" })}</p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className={cx("text-[20px] leading-none font-semibold tabular-nums", isToday ? "inline-grid place-items-center w-8 h-8 -ml-1 rounded-full bg-[#1A1714] text-white text-[15px]" : "text-[#1A1714]")}>{d.getDate()}</span>
                  {count > 0 && <span className="text-[11.5px] text-[#8A7E70]">{count} mtg{count === 1 ? "" : "s"}</span>}
                </div>
              </button>
            );
          })}
        </div>
        <div className="grid relative" style={{ gridTemplateColumns: cols }}>
          <div>
            {hours.map((h, k) => (
              <div key={h} className="relative" style={{ height: HOUR_PX }}>
                {k > 0 && <span className="absolute right-2 -top-[7px] text-[10.5px] text-[#8A7E70] whitespace-nowrap tabular-nums">{hourLabel(h)}</span>}
              </div>
            ))}
          </div>
          {days.map((d, i) => {
            const isToday = sameDay(d, today);
            const placed = placeDay(byDay[i]);
            return (
              <div key={d.toISOString()} className={cx("relative border-l border-[#EFE6D8]", isToday && "bg-[#FBF8F3]")} style={{ height: hours.length * HOUR_PX }}>
                {hours.map((h, k) => (
                  <div key={h}>
                    {k > 0 && <div className="absolute left-0 right-0 border-t border-[#EFE6D8]" style={{ top: k * HOUR_PX }} />}
                    <div className="absolute left-0 right-0 border-t border-dashed border-[#F3ECE1]" style={{ top: k * HOUR_PX + HOUR_PX / 2 }} />
                  </div>
                ))}
                {isToday && nowMin >= startHour * 60 && nowMin <= endHour * 60 && (
                  <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: ((nowMin - startHour * 60) / 60) * HOUR_PX }}>
                    <span className="absolute -left-[5px] -top-[4.5px] w-2.5 h-2.5 rounded-full bg-[#8B2E3A] ring-2 ring-white" />
                    <div className="h-[1.5px] bg-[#8B2E3A]" />
                  </div>
                )}
                {placed.map((p) => {
                  const s = new Date(p.m.startAt);
                  const mins = s.getHours() * 60 + s.getMinutes() - startHour * 60;
                  const top = (mins / 60) * HOUR_PX + 1;
                  const height = Math.max(24, (p.m.durationMin / 60) * HOUR_PX - 3);
                  const past = p.m.startAt + p.m.durationMin * 60_000 < now;
                  return <EventBlock key={p.m.key} p={p} color={colors[kindOf(p.m)]} top={top} height={height} past={past} onOpen={() => onOpen(p.m)} />;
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
        <div className="grid grid-cols-7 border-b border-[#E6DBCB]">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <p key={d} className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8A7E70]">{d}</p>)}
        </div>
        <div className="grid grid-cols-7">
          {shown.map((d, i) => {
            const list = events.filter((m) => sameDay(new Date(m.startAt), d)).sort((a, b) => a.startAt - b.startAt);
            const inMonth = d.getMonth() === anchor.getMonth();
            const isToday = sameDay(d, today);
            return (
              <div key={d.toISOString()} className={cx("min-h-[112px] border-b border-[#EFE6D8] p-1.5", i % 7 > 0 && "border-l", !inMonth && "bg-[#FBF8F3]/70")}>
                <button type="button" onClick={() => onPickDay(d)}
                  className={cx("w-7 h-7 rounded-full text-[12.5px] font-semibold tabular-nums", isToday ? "bg-[#1A1714] text-white" : inMonth ? "text-[#1A1714] hover:bg-[#F6F1E8]" : "text-[#CFC4B4] hover:bg-[#F6F1E8]")}>
                  {d.getDate()}
                </button>
                <div className="mt-1 space-y-0.5">
                  {list.slice(0, 3).map((m) => {
                    const c = colors[kindOf(m)];
                    return (
                      <button key={m.key} type="button" onClick={() => onOpen(m)} title={m.title}
                        className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded text-left text-[11.5px] hover:bg-[#F6F1E8]">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: c }} />
                        <span className="text-[#8A7E70] tabular-nums shrink-0">{fmtTime(m.startAt).replace(":00", "")}</span>
                        <span className="text-[#1A1714] font-medium truncate">{headline(m)}</span>
                      </button>
                    );
                  })}
                  {list.length > 3 && (
                    <button type="button" onClick={() => onPickDay(d)} className="px-1.5 text-[11.5px] font-semibold text-[#8B2E3A] hover:underline">+{list.length - 3} more</button>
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
      <div className="absolute right-0 z-40 mt-2 w-[300px] bg-white border border-[#E6DBCB] rounded-xl shadow-[0_12px_32px_rgba(26,23,20,0.14)] p-3 max-h-[70vh] overflow-y-auto">
        <p className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8A7E70]">Category</p>
        {KIND_ORDER.map((k) => <CheckRow key={k} on={kinds.has(k)} label={KIND_LABEL[k]} onClick={() => toggle(kinds, k, setKinds)} />)}
        {allTypes.length > 0 && <p className="px-2 pt-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8A7E70]">Meeting type</p>}
        {allTypes.map((t) => <CheckRow key={t} on={types.has(t)} label={t} onClick={() => toggle(types, t, setTypes)} />)}
        {allStages.length > 0 && <p className="px-2 pt-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8A7E70]">Stage</p>}
        {allStages.map((s) => <CheckRow key={s} on={stages.has(s)} label={STAGE_NAMES[s] || s} onClick={() => toggle(stages, s, setStages)} />)}
        <div className="flex items-center justify-between pt-3 mt-2 border-t border-[#EFE6D8] px-1">
          <button type="button" onClick={() => { setKinds(new Set()); setTypes(new Set()); setStages(new Set()); }} className="text-[12.5px] font-medium text-[#8A7E70] hover:text-[#1A1714]">Clear all</button>
          <button type="button" onClick={onClose} className="h-8 px-3.5 rounded-md bg-[#1A1714] text-white text-[12.5px] font-medium hover:bg-[#8B2E3A]">Done</button>
        </div>
      </div>
    </>
  );
}

function Panel({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-xl border border-[#E6DBCB]">
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <h2 className="text-[13px] font-semibold text-[#1A1714]">{title}</h2>
        {aside}
      </div>
      <div className="px-4 pb-4">{children}</div>
    </section>
  );
}

function Legend({ colors, kinds, counts, onToggle, onSave }: {
  colors: Record<KindKey, string>; kinds: Set<KindKey>; counts: Record<string, number>; onToggle: (k: KindKey) => void; onSave: (c: Record<KindKey, string>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(colors);
  const [picking, setPicking] = useState<KindKey | null>(null);
  return (
    <Panel title="Categories" aside={editing ? (
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setDraft({ ...DEFAULT_COLORS })} className="text-[12px] font-medium text-[#8A7E70] hover:text-[#1A1714]">Reset</button>
        <button type="button" onClick={() => { onSave(draft); setEditing(false); setPicking(null); }} className="text-[12px] font-semibold text-[#8B2E3A] hover:underline">Save</button>
      </div>
    ) : (
      <button type="button" onClick={() => { setDraft(colors); setEditing(true); }} className="text-[12px] font-medium text-[#8A7E70] hover:text-[#1A1714]">Edit colors</button>
    )}>
      <ul className="space-y-0.5">
        {KIND_ORDER.map((k) => {
          const c = editing ? draft[k] : colors[k];
          const dim = kinds.size > 0 && !kinds.has(k);
          return (
            <li key={k}>
              {editing ? (
                <button type="button" onClick={() => setPicking(picking === k ? null : k)} className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-[#FBF8F3]">
                  <span className="w-3.5 h-3.5 rounded-full ring-2 ring-offset-1 ring-[#E6DBCB] shrink-0" style={{ background: c }} />
                  <span className="text-[12.5px] text-[#4A433C] truncate">{KIND_LABEL[k]}</span>
                </button>
              ) : (
                <button type="button" onClick={() => onToggle(k)} title={dim ? "Show this category" : "Show only this category"}
                  className={cx("w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-[#FBF8F3] transition-opacity", dim && "opacity-45")}>
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: c }} />
                  <span className="flex-1 min-w-0 text-[12.5px] text-[#4A433C] truncate">{KIND_LABEL[k]}</span>
                  <span className="text-[11.5px] text-[#8A7E70] tabular-nums">{counts[k] || 0}</span>
                </button>
              )}
              {editing && picking === k && (
                <div className="mt-1 mb-2 ml-8 flex flex-wrap gap-1.5">
                  {SWATCHES.map((s) => (
                    <button key={s} type="button" onClick={() => { setDraft((d) => ({ ...d, [k]: s })); setPicking(null); }} aria-label={s}
                      className={cx("w-5 h-5 rounded-full", draft[k] === s && "ring-2 ring-offset-1 ring-[#1A1714]")} style={{ background: s }} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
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
    <section className="bg-white rounded-xl border border-[#E6DBCB] p-4">
      <div className="flex items-center gap-3">
        <span className="w-8 h-8 rounded-lg bg-[#F6F1E8] text-[#4A433C] grid place-items-center shrink-0"><CalendarDays size={15} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-[#1A1714]">Google Calendar</p>
          <p className="text-[12px] text-[#8A7E70] truncate">
            {cal.connected ? <><span className="inline-block w-1.5 h-1.5 rounded-full bg-[#2F7D5B] mr-1.5 align-middle" />{cal.account || "Connected"}</> : "Not connected"}
          </p>
        </div>
        {cal.connected && (
          <button type="button" disabled={busy} onClick={onDisconnect} className="text-[12px] font-medium text-[#8A7E70] hover:text-[#1A1714] disabled:opacity-50">Disconnect</button>
        )}
      </div>
      {cal.connected ? (
        <p className="mt-3 text-[12px] text-[#4A433C] leading-snug">{error || `${count} event${count === 1 ? "" : "s"} synced for this period. SDRs can see when you're busy before they book.`}</p>
      ) : (
        <>
          <p className="mt-3 text-[12px] text-[#4A433C] leading-snug">Sync your other meetings so SDRs only book you when you&apos;re free.</p>
          {!cal.configured ? (
            <p className="mt-2.5 text-[12px] text-[#8A6A3B]">Google Calendar isn&apos;t available for your workspace yet.</p>
          ) : (
            <button type="button" disabled={busy} onClick={onConnect} className="mt-3 w-full h-9 rounded-md border border-[#1A1714] text-[12.5px] font-medium text-[#1A1714] hover:bg-[#1A1714] hover:text-white transition-colors disabled:opacity-60">{busy ? "Opening Google…" : "Connect Google Calendar"}</button>
          )}
        </>
      )}
    </section>
  );
}

function UpNext({ m, now, color, onOpen }: { m: AeMeeting | null; now: number; color: string; onOpen: (m: AeMeeting) => void }) {
  if (!m) {
    return (
      <section className="rounded-xl border border-[#E6DBCB] bg-white p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8A7E70]">Up next</p>
        <p className="mt-2 text-[13px] text-[#4A433C]">Nothing else scheduled. Meetings your SDRs book appear here.</p>
      </section>
    );
  }
  const live = m.startAt <= now;
  const join = m.link && /^https?:/i.test(m.link) ? m.link : "";
  return (
    <section className="rounded-xl bg-[#1A1714] text-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#CFC4B4]">{live ? "In progress" : "Up next"}</p>
        <span className={cx("text-[11.5px] font-medium px-2 py-0.5 rounded-full", live ? "bg-[#8B2E3A] text-white" : "bg-white/10 text-[#F2E1E3]")}>
          {live ? "Now" : until(m.startAt)}
        </span>
      </div>
      <div className="mt-3 flex items-start gap-3">
        {m.company && m.source !== "internal" && m.source !== "google"
          ? <CompanyLogo name={m.company} domain={m.domain} size={36} />
          : <span className="w-9 h-9 rounded-lg grid place-items-center shrink-0 bg-white/10" style={{ color }}><MeetingIcon m={m} size={16} /></span>}
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-snug truncate">{headline(m)}</p>
          <p className="text-[12.5px] text-[#CFC4B4] truncate">{m.meetingType}{m.prospect && m.source !== "google" ? ` · ${m.prospect}` : ""}</p>
          <p className="text-[12.5px] text-white/80 mt-1 tabular-nums">{new Date(m.startAt).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · {fmtRange(m.startAt, m.durationMin)}</p>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        {join && (
          <a href={join} target="_blank" rel="noopener noreferrer" className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-md bg-[#8B2E3A] hover:bg-[#70232E] text-[12.5px] font-medium">
            <Video size={14} /> Join
          </a>
        )}
        <button type="button" onClick={() => onOpen(m)} className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-md bg-white/10 hover:bg-white/15 text-[12.5px] font-medium">
          {m.source === "google" ? "Open in Google" : "Prepare"} <ArrowUpRight size={14} />
        </button>
      </div>
    </section>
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
    const text = calState === "connected" ? "Google Calendar connected" : calState === "denied" ? "Calendar connection was canceled" : calState === "no_refresh" ? "Google didn't grant offline access. Try connecting again." : "Couldn't connect Google Calendar. Try again.";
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
      .catch(() => { if (!off) setGEvents({ range: rangeKey, events: [], error: "Couldn't load Google Calendar events." }); });
    return () => { off = true; };
  }, [actor, cal?.connected, rangeFrom, rangeTo, rangeKey, calTick]);

  async function connectCalendar() {
    setCalBusy(true);
    const r = await fetch("/api/ae/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "connect", ret: "/ae" }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && j.url) { window.location.href = j.url; return; }
    setCalBusy(false);
    showToast("err", j.error || "Couldn't start Google sign-in. Try again.");
  }
  async function disconnectCalendar() {
    setCalBusy(true);
    const r = await fetch("/api/ae/calendar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "disconnect" }) }).catch(() => null);
    setCalBusy(false);
    if (!r?.ok) { showToast("err", "Couldn't disconnect Google Calendar. Try again."); return; }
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
  const periodTo = (view === "Day" ? addDays(anchor, 1) : view === "Week" ? addDays(weekStart, 7) : new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)).getTime();
  const periodFrom = (view === "Day" ? anchor : view === "Week" ? weekStart : monthStart).getTime();
  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const m of all) {
      if (m.startAt < periodFrom || m.startAt >= periodTo) continue;
      const k = kindOf(m);
      out[k] = (out[k] || 0) + 1;
    }
    return out;
  }, [all, periodFrom, periodTo]);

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
  const toggleKind = (k: KindKey) => {
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next.size === KIND_ORDER.length ? new Set() : next;
    });
  };

  const today = new Date(now);
  const agenda = all.filter((m) => sameDay(new Date(m.startAt), today)).sort((a, b) => a.startAt - b.startAt);
  const next = all.find((m) => m.startAt + m.durationMin * 60_000 > now) || null;
  const leftToday = agenda.filter((m) => m.startAt + m.durationMin * 60_000 > now).length;
  const filterCount = kinds.size + types.size + stages.size;
  const s = data?.stats;

  if (loading && !data) return <div className="px-8 py-6"><PageLoader /></div>;

  return (
    <div className="px-8 pt-3 pb-10 max-w-[1680px]">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8A7E70]">{today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
          <h1 className="text-[26px] leading-tight font-semibold text-[#1A1714] tracking-tight mt-1">My calendar</h1>
          <p className="text-[13.5px] text-[#4A433C] mt-1">
            {agenda.length === 0 ? "No meetings today." : leftToday === 0 ? `All ${agenda.length} of today's meeting${agenda.length === 1 ? "" : "s"} are done.` : `${leftToday} of ${agenda.length} meeting${agenda.length === 1 ? "" : "s"} remaining today.`}
            {(s?.awaitingOutcome || 0) > 0 && <> <button type="button" onClick={() => router.push("/ae/meetings")} className="text-[#8B2E3A] font-medium hover:underline">{s?.awaitingOutcome} awaiting an outcome.</button></>}
          </p>
        </div>
        <div className="relative">
          <div className="inline-flex rounded-lg overflow-hidden">
            <button type="button" onClick={() => setDrawer("ae")} className="inline-flex items-center gap-2 h-10 pl-4 pr-3.5 bg-[#1A1714] hover:bg-[#8B2E3A] text-white text-[13.5px] font-medium transition-colors">
              <Plus size={16} /> New meeting
            </button>
            <button type="button" aria-label="More create options" onClick={() => setCreateMenu((o) => !o)} className="h-10 px-2.5 bg-[#1A1714] hover:bg-[#8B2E3A] text-white border-l border-white/20 transition-colors">
              <ChevronDown size={16} />
            </button>
          </div>
          {createMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setCreateMenu(false)} />
              <div className="absolute right-0 z-40 mt-2 w-64 bg-white border border-[#E6DBCB] rounded-xl shadow-[0_12px_32px_rgba(26,23,20,0.14)] py-1.5">
                <button type="button" onClick={() => { setCreateMenu(false); setDrawer("ae"); }} className="w-full flex items-start gap-2.5 px-3.5 py-2 text-left hover:bg-[#FBF8F3]">
                  <Video size={15} className="mt-0.5 text-[#8B2E3A]" />
                  <span><span className="block text-[13.5px] font-medium text-[#1A1714]">Prospect or client meeting</span><span className="block text-[12px] text-[#8A7E70]">Demo, evaluation, proposal</span></span>
                </button>
                <button type="button" onClick={() => { setCreateMenu(false); setDrawer("internal"); }} className="w-full flex items-start gap-2.5 px-3.5 py-2 text-left hover:bg-[#FBF8F3]">
                  <Users size={15} className="mt-0.5 text-[#8A7E70]" />
                  <span><span className="block text-[13.5px] font-medium text-[#1A1714]">Internal meeting</span><span className="block text-[12px] text-[#8A7E70]">Syncs, pipeline reviews</span></span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <StatStrip items={[
        { label: "Today", value: s?.today || 0, hint: leftToday ? `${leftToday} remaining` : "Nothing left today" },
        { label: "Upcoming", value: s?.upcoming || 0, hint: "Scheduled" },
        { label: "Done this week", value: s?.completedThisWeek || 0, hint: "Completed meetings" },
        { label: "Follow-ups due", value: s?.followUpsDue || 0, hint: "Waiting on you", accent: true },
        { label: "Awaiting outcome", value: s?.awaitingOutcome || 0, hint: "Log the outcome", accent: true },
      ]} />

      {error && <p className="mt-4 text-[13px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-4 py-2.5">{error} <button type="button" onClick={reload} className="font-semibold underline">Try again</button></p>}

      <div className="mt-5 grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
        <section className="bg-white rounded-xl border border-[#E6DBCB] min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 border-b border-[#E6DBCB]">
            <div className="inline-flex items-center rounded-lg border border-[#E6DBCB] overflow-hidden">
              <button type="button" aria-label="Previous" onClick={() => shift(-1)} className="w-9 h-9 grid place-items-center text-[#4A433C] hover:bg-[#FBF8F3]"><ChevronLeft size={16} /></button>
              <button type="button" onClick={() => setAnchor(startOfDay(new Date()))} className="h-9 px-3.5 border-x border-[#E6DBCB] text-[13px] font-medium text-[#1A1714] hover:bg-[#FBF8F3]">Today</button>
              <button type="button" aria-label="Next" onClick={() => shift(1)} className="w-9 h-9 grid place-items-center text-[#4A433C] hover:bg-[#FBF8F3]"><ChevronRight size={16} /></button>
            </div>
            <p className="ml-1 text-[16px] font-semibold text-[#1A1714] mr-auto whitespace-nowrap">{rangeLabel(view, anchor, days)}</p>
            <div className="inline-flex p-0.5 rounded-lg bg-[#F6F1E8]">
              {(["Day", "Week", "Month"] as View[]).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)}
                  className={cx("px-3.5 h-8 rounded-md text-[12.5px] font-medium transition-colors", view === v ? "bg-white text-[#1A1714] shadow-[0_1px_2px_rgba(26,23,20,0.12)]" : "text-[#8A7E70] hover:text-[#1A1714]")}>{v}</button>
              ))}
            </div>
            <div className="relative">
              <button type="button" onClick={() => setFilterOpen((o) => !o)}
                className={cx("inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border text-[13px] font-medium", filterCount ? "border-[#1A1714] bg-[#1A1714] text-white" : "border-[#E6DBCB] text-[#1A1714] hover:bg-[#FBF8F3]")}>
                <Filter size={14} /> Filter{filterCount ? ` · ${filterCount}` : ""}
              </button>
              {filterOpen && (
                <FilterMenu kinds={kinds} setKinds={setKinds} types={types} setTypes={setTypes} stages={stages} setStages={setStages}
                  allTypes={allTypes} allStages={allStages} onClose={() => setFilterOpen(false)} />
              )}
            </div>
          </div>
          {view === "Month"
            ? <MonthGrid anchor={anchor} events={events} colors={colors} now={now} onOpen={open} onPickDay={pickDay} />
            : <TimeGrid days={days} events={events} colors={colors} now={now} onOpen={open} onPickDay={pickDay} />}
          {all.length === 0 && !error && (
            <p className="px-5 py-4 text-[13px] text-[#8A7E70] border-t border-[#EFE6D8]">No meetings yet. Meetings your SDRs book appear here, or select New meeting to add your own.</p>
          )}
        </section>

        <div className="space-y-4 min-w-0">
          <UpNext m={next} now={now} color={next ? colors[kindOf(next)] : C.amber} onOpen={open} />
          <Panel title="Today" aside={<span className="text-[12px] text-[#8A7E70]">{agenda.length} meeting{agenda.length === 1 ? "" : "s"}</span>}>
            {agenda.length === 0 ? (
              <p className="py-3 text-[12.5px] text-[#8A7E70]">Nothing on your calendar today.</p>
            ) : (
              <ol className="relative">
                {agenda.map((m, i) => {
                  const done = m.startAt + m.durationMin * 60_000 <= now;
                  const live = !done && m.startAt <= now;
                  return (
                    <li key={m.key} className="relative pl-5">
                      {i < agenda.length - 1 && <span className="absolute left-[4px] top-4 bottom-0 w-px bg-[#E6DBCB]" />}
                      <span className={cx("absolute left-0 top-[9px] w-[9px] h-[9px] rounded-full border-2", live ? "border-[#8B2E3A] bg-[#8B2E3A]" : done ? "border-[#CFC4B4] bg-[#CFC4B4]" : "bg-white")}
                        style={!live && !done ? { borderColor: colors[kindOf(m)] } : undefined} />
                      <button type="button" onClick={() => open(m)} className={cx("w-full text-left py-1.5 pb-3 group", done && "opacity-60")}>
                        <span className="block text-[11.5px] text-[#8A7E70] tabular-nums">{fmtRange(m.startAt, m.durationMin)}{live && <span className="ml-1.5 text-[#8B2E3A] font-medium">· Now</span>}</span>
                        <span className="block text-[13px] font-medium text-[#1A1714] truncate group-hover:text-[#8B2E3A]">{headline(m)}</span>
                        <span className="block text-[12px] text-[#8A7E70] truncate">{subLine(m)}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
          <MiniCalendar selected={anchor} today={today} busyDays={busyDays} onPick={(d) => setAnchor(startOfDay(d))} />
          <Legend colors={colors} kinds={kinds} counts={counts} onToggle={toggleKind} onSave={(c) => { setColors(c); saveColors(actor, c); showToast("ok", "Calendar colors saved"); }} />
          <CalendarConnect cal={cal} busy={calBusy} error={gEvents.error} count={google.length} onConnect={() => void connectCalendar()} onDisconnect={() => void disconnectCalendar()} />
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
