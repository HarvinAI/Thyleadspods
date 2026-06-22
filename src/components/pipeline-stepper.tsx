"use client";

import { XCircle } from "lucide-react";
import type { MeetingStatus } from "@/lib/client-data";

export interface StepperStage {
  status: MeetingStatus;
  label: string;
  short?: string;
  value: number;
}

export function PipelineStepper({
  stages,
  lost,
  branch,
  activeStatus,
  onSelect,
  total,
  totalSub,
}: {
  stages: StepperStage[];
  lost?: StepperStage | StepperStage[];
  branch?: StepperStage;
  activeStatus: string;
  onSelect: (status: MeetingStatus | "all") => void;
  total?: number;
  totalSub?: string;
}) {
  const lostStages = Array.isArray(lost) ? lost : lost ? [lost] : [];
  return (
    <div className="mb-4 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/60 shadow-sm px-3 py-3 sm:px-4 sm:py-3.5">
      <div className="flex items-center justify-between mb-2.5 px-0.5 gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">Sales Pipeline</span>
        <div className="flex items-center gap-2 shrink-0">
          {activeStatus !== "all" && (
            <button type="button" onClick={() => onSelect("all")} className="text-[10px] font-semibold text-[#6800FF] hover:underline">
              Clear filter
            </button>
          )}
          {typeof total === "number" && (
            <button
              type="button"
              onClick={() => onSelect("all")}
              className={`flex items-baseline gap-1.5 rounded-lg px-2 py-0.5 transition-colors ${
                activeStatus === "all" ? "bg-slate-900/5 ring-1 ring-slate-900/10" : "hover:bg-slate-100"
              }`}
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total</span>
              <span className="text-sm font-bold text-slate-900 tabular-nums">{total.toLocaleString()}</span>
              {totalSub && <span className="text-[10px] text-slate-400 hidden sm:inline">· {totalSub}</span>}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-stretch">
        {stages.map((stage, i) => {
          const isActive = activeStatus === stage.status;
          const isFirst = i === 0;
          const isLast = i === stages.length - 1;
          return (
            <button
              key={stage.status}
              type="button"
              onClick={() => onSelect(isActive ? "all" : stage.status)}
              aria-pressed={isActive}
              title={stage.label}
              className={`relative flex-1 min-w-0 px-1.5 py-2 border-y border-l transition-colors ${
                isFirst ? "rounded-l-xl" : ""
              } ${isLast ? "rounded-r-xl border-r" : ""} ${
                isActive
                  ? "bg-[#6800FF] border-[#6800FF] z-10"
                  : "bg-white border-slate-200 hover:bg-slate-50"
              }`}
            >
              <p className={`text-[8.5px] font-bold uppercase tracking-wide leading-tight truncate ${isActive ? "text-white/75" : "text-slate-400"}`}>
                {String(i + 1).padStart(2, "0")} · {stage.short || stage.label}
              </p>
              <p className={`text-[19px] font-bold tabular-nums leading-none mt-1.5 ${isActive ? "text-white" : "text-slate-900"}`}>
                {stage.value.toLocaleString()}
              </p>
            </button>
          );
        })}

        {branch && (() => {
          const isActive = activeStatus === branch.status;
          return (
            <>
              <div className="w-2 shrink-0 self-center text-slate-300 flex items-center justify-center" aria-hidden>·</div>
              <button
                type="button"
                onClick={() => onSelect(isActive ? "all" : branch.status)}
                aria-pressed={isActive}
                title={branch.label}
                className={`relative flex-1 min-w-0 px-1.5 py-2 rounded-xl border transition-colors ${
                  isActive ? "bg-[#6800FF] border-[#6800FF]" : "bg-violet-50/70 border-violet-200 hover:bg-violet-50"
                }`}
              >
                <p className={`text-[8.5px] font-bold uppercase tracking-wide leading-tight truncate ${isActive ? "text-white/80" : "text-violet-500"}`}>
                  {branch.short || branch.label}
                </p>
                <p className={`text-[19px] font-bold tabular-nums leading-none mt-1.5 ${isActive ? "text-white" : "text-violet-700"}`}>
                  {branch.value.toLocaleString()}
                </p>
              </button>
            </>
          );
        })()}

        {lostStages.map((ls, li) => {
          const isActive = activeStatus === ls.status;
          return (
            <div key={ls.status} className="contents">
              <div className="w-2 shrink-0 self-center text-slate-300 flex items-center justify-center" aria-hidden>·</div>
              <button
                type="button"
                onClick={() => onSelect(isActive ? "all" : ls.status)}
                aria-pressed={isActive}
                title={ls.label}
                className={`relative flex-1 min-w-0 px-1.5 py-2 rounded-xl border transition-colors ${
                  isActive ? "bg-rose-600 border-rose-600" : "bg-rose-50/70 border-rose-200 hover:bg-rose-50"
                }`}
              >
                <p className={`text-[8.5px] font-bold uppercase tracking-wide leading-tight truncate flex items-center gap-0.5 ${isActive ? "text-white/80" : "text-rose-500"}`}>
                  {li === 0 && <XCircle size={9} className="shrink-0" />} {ls.short || ls.label}
                </p>
                <p className={`text-[19px] font-bold tabular-nums leading-none mt-1.5 ${isActive ? "text-white" : "text-rose-700"}`}>
                  {ls.value.toLocaleString()}
                </p>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
