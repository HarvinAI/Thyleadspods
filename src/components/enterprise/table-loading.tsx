"use client";

import { BarChart3, Briefcase, Building2, Globe, Mail, MapPin, Phone, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

const TILES: Array<{ icon: LucideIcon; tone: string; left: string; top: string; delay: number }> = [
  { icon: Building2, tone: "text-[#C94C1E] bg-[#FEF3EE]", left: "18%", top: "14%", delay: 0 },
  { icon: Globe, tone: "text-sky-600 bg-sky-50", left: "58%", top: "8%", delay: 0.5 },
  { icon: Users, tone: "text-violet-600 bg-violet-50", left: "8%", top: "46%", delay: 1.1 },
  { icon: BarChart3, tone: "text-emerald-600 bg-emerald-50", left: "44%", top: "40%", delay: 1.6 },
  { icon: Mail, tone: "text-amber-600 bg-amber-50", left: "76%", top: "30%", delay: 0.8 },
  { icon: MapPin, tone: "text-rose-600 bg-rose-50", left: "30%", top: "72%", delay: 2.1 },
  { icon: Phone, tone: "text-indigo-600 bg-indigo-50", left: "64%", top: "66%", delay: 1.3 },
  { icon: Briefcase, tone: "text-teal-600 bg-teal-50", left: "86%", top: "78%", delay: 2.6 },
];

const COLS = ["w-[34%]", "w-[18%]", "w-[14%]", "w-[16%]"];

export function TableLoading({ rows = 8, label = "Loading results", className }: { rows?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cx("relative overflow-hidden", className)}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className="divide-y divide-slate-100">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 h-14">
            <span className="w-4 h-4 rounded bg-slate-100 shrink-0" />
            <span className="w-8 h-8 rounded-lg bg-slate-100 shrink-0" />
            {COLS.map((w, j) => <span key={j} className={cx("h-3 rounded-full bg-slate-100 tl-shimmer", w)} style={{ animationDelay: `${(i * 0.08 + j * 0.15).toFixed(2)}s` }} />)}
          </div>
        ))}
      </div>
      <div aria-hidden className="absolute inset-0 pointer-events-none">
        {TILES.map((t, i) => {
          const Icon = t.icon;
          return (
            <span key={i} className="tl-tile absolute grid place-items-center w-11 h-11 rounded-xl border border-slate-200 bg-white shadow-sm"
              style={{ left: t.left, top: t.top, animationDelay: `${t.delay}s` }}>
              <span className={cx("grid place-items-center w-7 h-7 rounded-lg", t.tone)}><Icon size={15} strokeWidth={2} /></span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function TableLoadingOverlay({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-[1.5px]">
      <TableLoading rows={7} label="Updating results" className="h-full" />
    </div>
  );
}
