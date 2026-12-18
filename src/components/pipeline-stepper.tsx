"use client";

import { useState } from "react";
import { XCircle, RefreshCw } from "lucide-react";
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
  const lostTotal = lostStages.reduce((a, b) => a + b.value, 0);
  const [showBack, setShowBack] = useState(false);
  const back = showBack && lostStages.length > 0;

  return (
    <div className="mb-4 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/60 shadow-sm px-3 py-3 sm:px-4 sm:py-3.5">
      <div className="flex items-center justify-between mb-2.5 px-0.5 gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
          {back ? "Drop-offs & Lost" : "Sales Pipeline"}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {activeStatus !== "all" && (
            <button type="button" onClick={() => onSelect("all")} className="text-[10px] font-semibold text-[#8B2E3A] hover:underline">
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
          {lostStages.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBack((s) => !s)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-slate-500 bg-white border border-slate-200 hover:border-[#8B2E3A] hover:text-[#8B2E3A] rounded-md transition-colors"
              title={back ? "Back to pipeline" : "Show drop-offs"}
            >
              <RefreshCw size={10} /> {back ? "Pipeline" : `Drop-offs (${lostTotal.toLocaleString()})`}
            </button>
          )}
        </div>
      </div>

      {back ? (
        <div className="flex items-stretch gap-2">
          {lostStages.map((ls, li) => {
            const isActive = activeStatus === ls.status;
            return (
              <button
                key={ls.status}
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
            );
          })}
        </div>
      ) : (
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
                    ? "bg-[var(--select-fill)] border-[var(--select-border)] z-10"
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
                    isActive ? "bg-[var(--select-fill)] border-[var(--select-border)]" : "bg-[#FAEFF1]/70 border-[#E7B2B9] hover:bg-[#FAEFF1]"
                  }`}
                >
                  <p className={`text-[8.5px] font-bold uppercase tracking-wide leading-tight truncate ${isActive ? "text-white/80" : "text-[#8B2E3A]"}`}>
                    {branch.short || branch.label}
                  </p>
                  <p className={`text-[19px] font-bold tabular-nums leading-none mt-1.5 ${isActive ? "text-white" : "text-[#561C24]"}`}>
                    {branch.value.toLocaleString()}
                  </p>
                </button>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
