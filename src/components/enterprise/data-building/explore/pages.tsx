"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { n } from "@/components/enterprise/data-building/explore/api";

function numbers(page: number, last: number): number[] {
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 1, last - 4)), to = Math.min(last - 1, Math.max(page + 1, 5));
  const mid = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(from > 2 ? [0] : []), ...mid, ...(to < last - 1 ? [-1] : []), last];
}

export default function Pages({ page, last, busy, onPage }: { page: number; last: number; busy: boolean; onPage: (p: number) => void }) {
  const box = "grid place-items-center h-8 min-w-8 px-2 rounded-md text-[13px] tabular-nums transition-colors";
  const arrow = cx(box, "text-slate-500 enabled:hover:bg-slate-100 enabled:hover:text-slate-900 disabled:opacity-35");
  return (
    <nav aria-label="Pages of companies" className="flex items-center gap-0.5">
      <button type="button" className={arrow} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
      {numbers(page, last).map((p) => p < 1 ? <span key={p} aria-hidden className="w-6 text-center text-[13px] text-slate-400">…</span> : (
        <button key={p} type="button" onClick={() => p !== page && onPage(p)} aria-label={`Page ${n(p)}`} aria-current={p === page ? "page" : undefined}
          className={cx(box, p === page ? "border border-slate-300 bg-slate-100 font-semibold text-slate-900" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900", p === page && busy && "animate-pulse")}>{p}</button>
      ))}
      <button type="button" className={arrow} disabled={page >= last} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
    </nav>
  );
}
