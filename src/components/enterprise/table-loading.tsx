"use client";

import { useState } from "react";
import { cx } from "@/components/enterprise/head/kit";

const TILES: Array<{ domain: string; name: string; left: string; top: string; delay: number }> = [
  { domain: "linkedin.com", name: "LinkedIn", left: "18%", top: "14%", delay: 0 },
  { domain: "crunchbase.com", name: "Crunchbase", left: "58%", top: "8%", delay: 0.5 },
  { domain: "google.com", name: "Google", left: "8%", top: "46%", delay: 1.1 },
  { domain: "glassdoor.com", name: "Glassdoor", left: "44%", top: "40%", delay: 1.6 },
  { domain: "g2.com", name: "G2", left: "76%", top: "30%", delay: 0.8 },
  { domain: "github.com", name: "GitHub", left: "30%", top: "72%", delay: 2.1 },
  { domain: "x.com", name: "X", left: "64%", top: "66%", delay: 1.3 },
  { domain: "wellfound.com", name: "Wellfound", left: "86%", top: "78%", delay: 2.6 },
];

const COLS = ["w-[34%]", "w-[18%]", "w-[14%]", "w-[16%]"];

function Tile({ domain, name, left, top, delay }: (typeof TILES)[number]) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <span className="tl-tile absolute grid place-items-center w-11 h-11 rounded-xl border border-slate-200 bg-white shadow-sm" style={{ left, top, animationDelay: `${delay}s` }}>
      <img src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`} alt={name} width={24} height={24} className="rounded-md" onError={() => setBroken(true)} />
    </span>
  );
}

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
        {TILES.map((t) => <Tile key={t.domain} {...t} />)}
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
