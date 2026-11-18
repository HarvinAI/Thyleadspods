"use client";

import { cx } from "@/components/enterprise/head/kit";
import { FREE_LEADS_PER_COMPANY, MAX_LEADS_PER_COMPANY } from "@/lib/enterprise/pricing";

export const peopleCap = (free: boolean) => (free ? FREE_LEADS_PER_COMPANY : MAX_LEADS_PER_COMPANY);

export function PeoplePerCompany({ value, onChange, free, className }: { value: number; onChange: (n: number) => void; free: boolean; className?: string }) {
  const cap = peopleCap(free);
  return (
    <select value={Math.min(value, cap)} onChange={(e) => onChange(Number(e.target.value))} aria-label="People per company"
      className={cx("bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-200 focus:border-slate-400", className)}>
      {Array.from({ length: MAX_LEADS_PER_COMPANY }, (_, i) => i + 1).map((n) => (
        <option key={n} value={n} disabled={n > cap} className={n > cap ? "text-slate-400" : undefined}>
          {n} {n === 1 ? "person" : "people"}{n > cap ? " (paid plans)" : ""}
        </option>
      ))}
    </select>
  );
}
