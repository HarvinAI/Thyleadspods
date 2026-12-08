"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export type Block = { start: number; end: number; label: string; kind: "calendar" | "harvin" };

const START_HOUR = 8;
const END_HOUR = 19;
const SLOT_PX = 30;
const STEP = 30 * 60_000;
const SLOTS = ((END_HOUR - START_HOUR) * 60) / 30;

function hourLabel(h: number): string {
  const s = h % 12 === 0 ? 12 : h % 12;
  return `${s} ${h < 12 ? "AM" : "PM"}`;
}

function timeLabel(t: number): string {
  return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export default function AvailabilityGrid({
  days, now, slot, onPick, blocks, aeName, hasAe, calendar, week, onWeek, rangeLabel, tz, error,
}: {
  days: number[];
  now: number;
  slot: number;
  onPick: (t: number) => void;
  blocks: Block[];
  aeName: string;
  hasAe: boolean;
  calendar: "connected" | "not_connected" | "loading" | "none";
  week: number;
  onWeek: (w: number) => void;
  rangeLabel: string;
  tz: string;
  error?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(0);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = SLOT_PX * 2;
  }, []);

  const clash = (t: number) => blocks.some((b) => b.start < t + STEP && b.end > t);
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const nowMin = (now - todayStart.getTime()) / 60_000;
  const nowTop = ((nowMin - START_HOUR * 60) / 30) * SLOT_PX;

  return (
    <div className={cx("rounded-2xl border bg-white flex flex-col min-h-0 h-full", error ? "border-rose-300" : "border-slate-200")}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-200">
        <button type="button" onClick={() => onWeek(0)} disabled={week === 0}
          className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">Today</button>
        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
          <button type="button" aria-label="Previous week" disabled={week === 0} onClick={() => onWeek(Math.max(0, week - 1))}
            className="w-9 h-9 grid place-items-center text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={16} /></button>
          <button type="button" aria-label="Next week" onClick={() => onWeek(Math.min(25, week + 1))}
            className="w-9 h-9 grid place-items-center text-slate-600 hover:bg-slate-50 border-l border-slate-200"><ChevronRight size={16} /></button>
        </div>
        <p className="text-[15px] font-bold text-slate-900 mr-auto">{rangeLabel}</p>
        <span className="text-[12px] text-slate-500">30 min{tz ? ` · ${tz}` : ""}</span>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2 border-b border-slate-100 text-[11.5px] text-slate-600">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border border-slate-300 bg-white" />Free</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[repeating-linear-gradient(135deg,#CBD5E1_0_3px,#F1F5F9_3px_6px)]" />Busy in calendar</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-violet-200 border border-violet-300" />Meeting in Harvin</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-[#8B2E3A]" />Selected</span>
        <span className="ml-auto">
          {!hasAe ? <span className="text-amber-700">Choose an AE to see their availability</span>
            : calendar === "loading" ? <span className="text-slate-500">Checking {aeName || "the AE"}&apos;s calendar…</span>
            : calendar === "connected" ? <span className="inline-flex items-center gap-1.5 text-emerald-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Live Google Calendar for {aeName || "this AE"}</span>
            : <span className="text-slate-500">{aeName || "This AE"} hasn&apos;t connected a calendar. Showing Harvin meetings only.</span>}
        </span>
      </div>

      <div className="grid grid-cols-[56px_repeat(5,minmax(0,1fr))] border-b border-slate-200 bg-slate-50/60">
        <div />
        {days.map((d) => {
          const isToday = new Date(d).toDateString() === new Date(now).toDateString();
          return (
            <div key={d} className={cx("px-2 py-2 text-center border-l border-slate-200", isToday && "bg-[#FAEFF1]")}>
              <p className={cx("text-[12px] font-semibold uppercase tracking-wide", isToday ? "text-[#8B2E3A]" : "text-slate-500")}>{new Date(d).toLocaleDateString("en-US", { weekday: "short" })}</p>
              <p className={cx("text-[17px] font-bold leading-tight", isToday ? "text-[#8B2E3A]" : "text-slate-900")}>{new Date(d).getDate()}</p>
            </div>
          );
        })}
      </div>

      <div ref={scroller} className="relative flex-1 min-h-[320px] overflow-y-auto">
        <div className="grid grid-cols-[56px_repeat(5,minmax(0,1fr))] relative" style={{ height: SLOTS * SLOT_PX }}>
          <div className="relative">
            {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] text-slate-400 whitespace-nowrap" style={{ top: i * 2 * SLOT_PX }}>{i === 0 ? "" : hourLabel(START_HOUR + i)}</span>
            ))}
          </div>
          {days.map((d) => {
            const isToday = new Date(d).toDateString() === new Date(now).toDateString();
            const dayBlocks = blocks.filter((b) => b.end > d + START_HOUR * 3_600_000 && b.start < d + END_HOUR * 3_600_000);
            return (
              <div key={d} className={cx("relative border-l border-slate-200", isToday && "bg-[#FAEFF1]/40")}>
                {Array.from({ length: SLOTS }, (_, i) => {
                  const t = d + (START_HOUR * 60 + i * 30) * 60_000;
                  const past = t < now + 15 * 60_000;
                  const busy = clash(t);
                  const on = slot === t;
                  const disabled = past || busy;
                  return (
                    <button key={i} type="button" disabled={disabled && !on}
                      onMouseEnter={() => setHover(t)} onMouseLeave={() => setHover((h) => (h === t ? 0 : h))}
                      onClick={() => onPick(t)}
                      title={busy ? `${aeName || "The AE"} is busy at ${timeLabel(t)}` : past ? "This time has passed" : `Book ${timeLabel(t)} – ${timeLabel(t + STEP)}`}
                      className={cx("absolute left-0 right-0 border-t text-left px-2 transition-colors",
                        i % 2 === 0 ? "border-slate-200" : "border-slate-100 border-dashed",
                        past ? "bg-slate-50/80 cursor-not-allowed" : busy ? "cursor-not-allowed" : "hover:bg-[#FAEFF1] cursor-pointer")}
                      style={{ top: i * SLOT_PX, height: SLOT_PX }}>
                      {!disabled && hover === t && !on && <span className="text-[11px] font-semibold text-[#8B2E3A]">{timeLabel(t)}</span>}
                    </button>
                  );
                })}
                {dayBlocks.map((b, i) => {
                  const s = Math.max(b.start, d + START_HOUR * 3_600_000);
                  const e = Math.min(b.end, d + END_HOUR * 3_600_000);
                  const top = ((s - (d + START_HOUR * 3_600_000)) / STEP) * SLOT_PX;
                  const height = Math.max(SLOT_PX - 4, ((e - s) / STEP) * SLOT_PX - 3);
                  return (
                    <div key={`${b.kind}-${i}-${b.start}`} className={cx("absolute left-1 right-1 rounded-md px-2 py-1 overflow-hidden pointer-events-none",
                      b.kind === "calendar" ? "bg-[repeating-linear-gradient(135deg,#E2E8F0_0_4px,#F8FAFC_4px_8px)] border border-slate-300 text-slate-600"
                        : "bg-violet-100 border border-violet-300 text-violet-800")}
                      style={{ top: top + 1, height }}>
                      <p className="text-[11px] font-semibold truncate inline-flex items-center gap-1">{b.kind === "calendar" && <Lock size={10} />}{b.label}</p>
                      {height > 34 && <p className="text-[10.5px] opacity-80 truncate">{timeLabel(b.start)} – {timeLabel(b.end)}</p>}
                    </div>
                  );
                })}
                {slot >= d + START_HOUR * 3_600_000 && slot < d + END_HOUR * 3_600_000 && (
                  <div className="absolute left-1 right-1 rounded-md bg-[#8B2E3A] text-white px-2 py-1 shadow-md pointer-events-none"
                    style={{ top: ((slot - (d + START_HOUR * 3_600_000)) / STEP) * SLOT_PX + 1, height: SLOT_PX - 2 }}>
                    <p className="text-[11px] font-semibold truncate inline-flex items-center gap-1"><CalendarClock size={11} />{timeLabel(slot)} – {timeLabel(slot + STEP)}</p>
                  </div>
                )}
                {isToday && nowTop > 0 && nowTop < SLOTS * SLOT_PX && (
                  <div className="absolute left-0 right-0 pointer-events-none" style={{ top: nowTop }}>
                    <div className="h-[2px] bg-rose-500" />
                    <span className="absolute -left-1 -top-[4px] w-2.5 h-2.5 rounded-full bg-rose-500" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
