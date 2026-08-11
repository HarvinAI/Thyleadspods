"use client";

import { useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import type { MeetingStatus } from "@/lib/client-data";

export interface PipelineStage {
  status: MeetingStatus;
  label: string;
  value: number;
  sub?: string;
}

const STAGE_PALETTE = [
  { dot: "bg-amber-500", text: "text-amber-700", soft: "bg-amber-50", ring: "ring-amber-500/40 border-amber-500" },
  { dot: "bg-sky-500", text: "text-sky-700", soft: "bg-sky-50", ring: "ring-sky-500/40 border-sky-500" },
  { dot: "bg-emerald-500", text: "text-emerald-700", soft: "bg-emerald-50", ring: "ring-emerald-500/40 border-emerald-500" },
  { dot: "bg-indigo-500", text: "text-indigo-700", soft: "bg-indigo-50", ring: "ring-indigo-500/40 border-indigo-500" },
  { dot: "bg-violet-500", text: "text-violet-700", soft: "bg-violet-50", ring: "ring-violet-500/40 border-violet-500" },
  { dot: "bg-fuchsia-500", text: "text-fuchsia-700", soft: "bg-fuchsia-50", ring: "ring-fuchsia-500/40 border-fuchsia-500" },
];

export function PipelineFunnel({
  stages,
  dropoffs,
  activeStatus,
  onSelect,
  total,
  totalSub,
}: {
  stages: PipelineStage[];
  dropoffs?: PipelineStage[];
  activeStatus: string;
  onSelect: (status: MeetingStatus | "all") => void;
  total?: number;
  totalSub?: string;
}) {
  const [flipped, setFlipped] = useState(false);
  const peak = Math.max(1, ...stages.map((s) => s.value));
  const hasDropoffs = !!dropoffs && dropoffs.length > 0;
  const dropTotal = (dropoffs || []).reduce((a, s) => a + s.value, 0);
  const showBack = flipped && hasDropoffs;

  const header = (
    <div className="flex items-center justify-between mb-3 px-1">
      <div className="flex items-center gap-2">
        <span className={`text-[11px] font-bold uppercase tracking-wider ${showBack ? "text-rose-500" : "text-slate-500"}`}>
          {showBack ? "Drop-offs" : "Pipeline Funnel"}
        </span>
        {activeStatus !== "all" && (
          <button
            type="button"
            onClick={() => onSelect("all")}
            className="text-[10px] font-semibold text-[#C94C1E] hover:underline"
          >
            Clear filter
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {hasDropoffs && (
          <button
            type="button"
            onClick={() => setFlipped((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
            title={showBack ? "Back to pipeline funnel" : "Show drop-offs"}
          >
            <RefreshCw size={11} /> {showBack ? "Pipeline" : `Drop-offs (${dropTotal.toLocaleString()})`}
          </button>
        )}
        {typeof total === "number" && (
          <button
            type="button"
            onClick={() => onSelect("all")}
            className={`flex items-baseline gap-1.5 rounded-lg px-2.5 py-1 transition-colors ${
              activeStatus === "all" ? "bg-slate-900/5 ring-1 ring-slate-900/10" : "hover:bg-slate-100"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total</span>
            <span className="text-sm font-bold text-slate-900 tabular-nums">{total.toLocaleString()}</span>
            {totalSub && <span className="text-[10px] text-slate-400">· {totalSub}</span>}
          </button>
        )}
      </div>
    </div>
  );

  const front = (
    <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
      {stages.map((stage, i) => {
        const palette = STAGE_PALETTE[i % STAGE_PALETTE.length];
        const isActive = activeStatus === stage.status;
        const pct = Math.round((stage.value / peak) * 100);
        return (
          <div key={stage.status} className="flex items-stretch flex-1 min-w-[170px]">
            <button
              type="button"
              onClick={() => onSelect(isActive ? "all" : stage.status)}
              aria-pressed={isActive}
              title={stage.label}
              className={`relative w-full text-left rounded-xl bg-white border px-3.5 py-3 transition-all hover:-translate-y-px hover:shadow-md flex flex-col ${
                isActive ? `ring-2 ${palette.ring}` : "border-slate-200"
              }`}
            >
              <div className="flex items-start gap-1.5">
                <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${palette.dot}`} />
                <span className="text-[9px] font-bold text-slate-400 tabular-nums shrink-0 mt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-700 leading-tight break-words min-h-[26px]">
                  {stage.label}
                </span>
              </div>
              <p className={`text-[26px] font-bold tabular-nums tracking-tight leading-none mt-2 ${palette.text}`}>{stage.value.toLocaleString()}</p>
              {stage.sub && <p className="text-[10.5px] text-slate-400 mt-1.5 truncate">{stage.sub}</p>}
              <div className="mt-auto pt-2.5 h-1 rounded-full bg-slate-100 overflow-hidden">
                <div className={`h-full ${palette.dot} transition-all`} style={{ width: `${pct}%` }} />
              </div>
            </button>
            {i < stages.length - 1 && (
              <div className="flex items-center justify-center px-0.5 text-slate-300 shrink-0">
                <ChevronRight size={16} strokeWidth={2.5} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const dropPeak = Math.max(1, ...(dropoffs || []).map((s) => s.value));
  const back = (
    <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
      {(dropoffs || []).map((stage) => {
        const isActive = activeStatus === stage.status;
        const pct = Math.round((stage.value / dropPeak) * 100);
        return (
          <button
            key={stage.status}
            type="button"
            onClick={() => onSelect(isActive ? "all" : stage.status)}
            aria-pressed={isActive}
            title={stage.label}
            className={`relative text-left rounded-xl bg-white border px-3.5 py-3 transition-all hover:-translate-y-px hover:shadow-md flex flex-col flex-1 min-w-[170px] ${
              isActive ? "ring-2 ring-rose-500/40 border-rose-500" : "border-slate-200"
            }`}
          >
            <div className="flex items-start gap-1.5">
              <span className="mt-1 w-1.5 h-1.5 rounded-full shrink-0 bg-rose-500" />
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-700 leading-tight break-words min-h-[26px]">
                {stage.label}
              </span>
            </div>
            <p className="text-[26px] font-bold tabular-nums tracking-tight leading-none mt-2 text-rose-600">{stage.value.toLocaleString()}</p>
            {stage.sub && <p className="text-[10.5px] text-slate-400 mt-1.5 truncate">{stage.sub}</p>}
            <div className="mt-auto pt-2.5 h-1 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-rose-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="mb-4" style={{ perspective: "1600px" }}>
      <div
        className={`relative transition-transform duration-500 [transform-style:preserve-3d] ${showBack ? "[transform:rotateY(180deg)]" : ""}`}
      >
        <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/60 shadow-sm px-3 py-3 sm:px-4 sm:py-4 [backface-visibility:hidden]">
          {header}
          {front}
        </div>
        {hasDropoffs && (
          <div className="absolute inset-0 rounded-2xl border border-rose-200/70 bg-gradient-to-br from-white to-rose-50/40 shadow-sm px-3 py-3 sm:px-4 sm:py-4 [backface-visibility:hidden] [transform:rotateY(180deg)] overflow-hidden">
            {header}
            {back}
          </div>
        )}
      </div>
    </div>
  );
}
