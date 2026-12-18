"use client";

import { Globe2 } from "lucide-react";
import { SEND_REGIONS, offsetLabel, regionForTz, sendWindowText, type SendRegion } from "@/lib/send-regions";

export default function RegionPicker({ timezone, start, end, onPick }: {
  timezone: string; start: string; end: string; onPick: (r: SendRegion) => void;
}) {
  const active = regionForTz(timezone);
  const win = sendWindowText(timezone, start, end);
  return (
    <div>
      <label className="flex items-center gap-2 text-[14px] font-bold text-slate-900 mb-1"><Globe2 size={15} className="text-[#8B2E3A]" />Where are your prospects?</label>
      <p className="text-[12px] text-slate-500 mb-2.5">Pick the region you&apos;re targeting. We switch to its timezone and local business hours so emails land while they&apos;re at work.</p>
      <div className="flex flex-wrap gap-2">
        {SEND_REGIONS.map((r) => {
          const on = active?.key === r.key;
          return (
            <button key={r.key} type="button" onClick={() => onPick(r)} title={`${r.city} · ${offsetLabel(r.tz)}`}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-[12.5px] font-semibold transition-colors ${
                on ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"}`}>
              <span aria-hidden>{r.flag}</span>{r.label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[12.5px] text-slate-600 leading-relaxed">
        Emails go out <b className="text-slate-900">{win.there}</b> {active ? `${active.city} time` : timezone} ({offsetLabel(timezone)})
        {!win.same && <> · that&apos;s <b className="text-slate-900">{win.here}</b> your time</>}.
      </div>
    </div>
  );
}
