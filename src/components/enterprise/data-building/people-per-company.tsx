"use client";

import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { FREE_LEADS_PER_COMPANY, MAX_LEADS_PER_COMPANY } from "@/lib/enterprise/pricing";

export const peopleCap = (free: boolean) => (free ? FREE_LEADS_PER_COMPANY : MAX_LEADS_PER_COMPANY);

export function PeoplePerCompany({ value, onChange, free, className }: { value: number; onChange: (n: number) => void; free: boolean; className?: string }) {
  const cap = peopleCap(free);
  return (
    <Dropdown variant="custom" className={className} ariaLabel="People per company" value={String(Math.min(value, cap))} onChange={(v) => onChange(Number(v))} searchable={false}
      options={Array.from({ length: MAX_LEADS_PER_COMPANY }, (_, i) => i + 1).map((n) => ({ value: String(n), label: `${n} ${n === 1 ? "person" : "people"}`, disabled: n > cap, hint: n > cap ? "Paid plans" : undefined }))} />
  );
}
