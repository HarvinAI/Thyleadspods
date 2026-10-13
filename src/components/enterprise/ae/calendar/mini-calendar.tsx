"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { addDays, sameDay, ymd } from "./meeting-kinds";

export default function MiniCalendar({ selected, today, busyDays, onPick }: {
  selected: Date; today: Date; busyDays: Set<string>; onPick: (d: Date) => void;
}) {
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  const [lastSelected, setLastSelected] = useState(selected);
  if (!sameDay(lastSelected, selected)) {
    setLastSelected(selected);
    if (selected.getMonth() !== month.getMonth() || selected.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
    }
  }
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = addDays(first, -first.getDay());
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const rows = cells[35].getMonth() !== month.getMonth() ? cells.slice(0, 35) : cells;
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-[15px] font-bold text-slate-900">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</p>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"><ChevronLeft size={16} /></button>
          <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400 mb-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {rows.map((d) => {
          const inMonth = d.getMonth() === month.getMonth();
          const isToday = sameDay(d, today);
          const isSel = sameDay(d, selected);
          const busy = busyDays.has(ymd(d));
          return (
            <button key={d.toISOString()} type="button" onClick={() => onPick(d)}
              className={cx("relative mx-auto w-8 h-8 rounded-full text-[12.5px] tabular-nums transition-colors",
                isToday ? "bg-[#E8602C] text-white font-bold" : isSel ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold ring-1 ring-[#F3B79A]" : inMonth ? "text-slate-700 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-50")}>
              {d.getDate()}
              {busy && !isToday && <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#E8602C]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
