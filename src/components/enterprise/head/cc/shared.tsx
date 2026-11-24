"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, CalendarDays, Check, Phone, Target, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { resolveRange, type Delta, type DateRange, type Kpi as ApiKpi, type RangePreset } from "@/lib/enterprise/command-center";
import { Kpi, type Tone } from "@/components/enterprise/head/kit";

export const KPI_LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  sdrs: { icon: Users, tone: "blue" },
  attainment: { icon: Target, tone: "green" },
  booked: { icon: CalendarDays, tone: "purple" },
  held: { icon: Phone, tone: "orange" },
  qualified: { icon: Check, tone: "green" },
  pipeline: { icon: BarChart3, tone: "pink" },
  target: { icon: Target, tone: "green" },
};

export function deltaProps(d: Delta, comparison: string) {
  if (!d) return undefined;
  const signed = d.dir === "down" ? -Math.abs(d.value) : Math.abs(d.value);
  return { value: signed, suffix: d.unit === "count" ? "" : "%", plain: comparison, invert: !!d.inverse };
}

export function ApiKpiTile({ k, comparison, href, tone, icon, label }: {
  k: ApiKpi; comparison: string; href?: string; tone?: Tone; icon?: LucideIcon; label?: string;
}) {
  const look = KPI_LOOK[k.key] || { icon: BarChart3, tone: "slate" as Tone };
  const delta = deltaProps(k.delta, comparison);
  return (
    <Kpi
      icon={icon || look.icon}
      tone={tone || look.tone}
      value={k.display}
      label={label || k.label}
      delta={delta}
      sub={delta ? undefined : k.sub}
      href={href}
    />
  );
}

export type Period = "This Week" | "This Month" | "This Quarter" | "Custom";

export function presetFor(period: Period): RangePreset {
  return period === "This Week" ? "this-week" : period === "This Month" ? "this-month" : period === "This Quarter" ? "last-90" : "custom";
}

export function useCcData<T>(path: string, preset: RangePreset, range: DateRange) {
  const { user } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!user?.email) return;
    try {
      const qs = new URLSearchParams({ actor: user.email });
      if (preset === "custom") { qs.set("from", range.from); qs.set("to", range.to); }
      else qs.set("preset", preset);
      const res = await fetch(`${path}?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Couldn't load this view.");
      setData(json as T);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this view.");
    }
  }, [user?.email, path, preset, range.from, range.to]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, reload: load };
}

export function rangeForPeriod(period: Period, shared: DateRange): DateRange {
  return period === "Custom" ? shared : resolveRange(presetFor(period));
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 p-4 mb-5 rounded-xl bg-rose-50 border border-rose-100">
      <p className="text-sm text-rose-700">{error}</p>
      <button type="button" onClick={onRetry} className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50">Try again</button>
    </div>
  );
}

export function KpiSkeleton({ n }: { n: number }) {
  return (
    <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-6 gap-4 mb-5">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="h-[104px] rounded-2xl border border-slate-200/80 bg-white p-4">
          <div className="skln w-12 h-12 rounded-xl" />
          <div className="skln h-3 w-2/3 rounded mt-3" />
        </div>
      ))}
    </div>
  );
}

export function downloadCsv(name: string, rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function CcEmpty({ title, text }: { title: string; text: string }) {
  return (
    <div className="py-10 px-4 text-center">
      <p className="text-[13.5px] font-semibold text-slate-700">{title}</p>
      <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm mx-auto">{text}</p>
    </div>
  );
}
