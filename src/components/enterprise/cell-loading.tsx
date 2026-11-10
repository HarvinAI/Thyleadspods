"use client";

import { useEffect, useState } from "react";
import { cx } from "@/components/enterprise/head/kit";

const STEPS = ["Checking sources", "Matching records", "Verifying the value"];

export function CellLoading({ steps = STEPS, className, width = 104 }: { steps?: string[]; className?: string; width?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (steps.length < 2) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % steps.length), 2400);
    return () => window.clearInterval(t);
  }, [steps.length]);
  return (
    <span role="status" aria-live="polite" className={cx("inline-flex flex-col justify-center gap-1.5 align-middle", className)} style={{ width }}>
      <span className="cell-load-bar block h-1.5 w-full rounded-full" />
      <span key={i} className="cell-load-caption block text-[11px] leading-none text-slate-500 whitespace-nowrap">{steps[i]}</span>
    </span>
  );
}
