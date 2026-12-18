"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Download, Search, Lightbulb } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

export type Tone = "blue" | "green" | "purple" | "orange" | "red" | "pink" | "amber" | "slate" | "sky" | "teal";

export const TONE: Record<Tone, { bg: string; fg: string; solid: string; soft: string; ring: string }> = {
  blue: { bg: "bg-blue-50", fg: "text-blue-600", solid: "#3B82F6", soft: "#DBEAFE", ring: "border-blue-200" },
  green: { bg: "bg-emerald-50", fg: "text-emerald-600", solid: "#22C55E", soft: "#DCFCE7", ring: "border-emerald-200" },
  purple: { bg: "bg-violet-50", fg: "text-violet-600", solid: "#8B5CF6", soft: "#EDE9FE", ring: "border-violet-200" },
  orange: { bg: "bg-orange-50", fg: "text-orange-500", solid: "#F97316", soft: "#FFEDD5", ring: "border-orange-200" },
  red: { bg: "bg-rose-50", fg: "text-rose-600", solid: "#EF4444", soft: "#FFE4E6", ring: "border-rose-200" },
  pink: { bg: "bg-pink-50", fg: "text-pink-600", solid: "#EC4899", soft: "#FCE7F3", ring: "border-pink-200" },
  amber: { bg: "bg-amber-50", fg: "text-amber-500", solid: "#F59E0B", soft: "#FEF3C7", ring: "border-amber-200" },
  slate: { bg: "bg-slate-100", fg: "text-slate-500", solid: "#94A3B8", soft: "#F1F5F9", ring: "border-slate-200" },
  sky: { bg: "bg-sky-50", fg: "text-sky-600", solid: "#38BDF8", soft: "#E0F2FE", ring: "border-sky-200" },
  teal: { bg: "bg-teal-50", fg: "text-teal-600", solid: "#14B8A6", soft: "#CCFBF1", ring: "border-teal-200" },
};

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function Card({ title, subtitle, action, children, className, bodyClassName, icon }: {
  title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; icon?: ReactNode;
}) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200 shadow-[0_1px_3px_rgba(15,23,42,0.06)]", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4">
          <div className="min-w-0">
            {title && <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2">{icon}{title}</h3>}
            {subtitle && <p className="text-[12px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={cx("px-5 pb-4", title || action ? "pt-3" : "pt-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function ViewLink({ href, children = "View all" }: { href?: string; children?: ReactNode }) {
  const cls = "text-[12.5px] font-semibold text-blue-600 hover:text-blue-700";
  return href ? <Link href={href} className={cls}>{children}</Link> : <button type="button" className={cls}>{children}</button>;
}

export function Breadcrumb({ items }: { items: Array<{ label: string; href?: string }> }) {
  return (
    <div className="flex items-center justify-between gap-4 mb-3">
      <nav className="flex items-center gap-1.5 text-[13px] text-slate-500 min-w-0">
        {items.map((it, i) => (
          <span key={it.label} className="flex items-center gap-1.5">
            {i > 0 && <ChevronRight size={13} className="text-slate-400" />}
            {it.href ? <Link href={it.href} className="hover:text-slate-800">{it.label}</Link> : <span className="text-slate-700 underline underline-offset-2">{it.label}</span>}
          </span>
        ))}
      </nav>
      <HeadCorner />
    </div>
  );
}

export function PageHeader({ icon: Icon, tone = "orange", title, subtitle, right, quote, breadcrumb }: {
  icon?: LucideIcon; tone?: Tone; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; quote?: string;
  breadcrumb?: Array<{ label: string; href?: string }>;
}) {
  return (
    <div className="mb-5">
      {breadcrumb && <Breadcrumb items={breadcrumb} />}
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div className="flex items-start gap-4 min-w-0">
          {Icon && (
            <span className={cx("w-14 h-14 rounded-2xl grid place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}>
              <Icon size={26} strokeWidth={1.8} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">{title}</h1>
            {subtitle && <p className="text-[14px] text-slate-500 mt-1">{subtitle}</p>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex items-center gap-4 flex-wrap justify-end">
            {right && <div className="flex items-center gap-2 flex-wrap justify-end">{right}</div>}
            {!breadcrumb && <HeadCorner />}
          </div>
          {quote && <p className="max-w-md text-right text-[14px] italic text-slate-500 leading-relaxed">“{quote}”</p>}
        </div>
      </div>
    </div>
  );
}

export function Delta({ value, suffix = "", invert = false, plain }: { value: number; suffix?: string; invert?: boolean; plain?: string }) {
  const good = invert ? value < 0 : value >= 0;
  const Icon = value >= 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 text-[12px] leading-snug">
      <span className={cx("inline-flex items-center gap-0.5 font-semibold whitespace-nowrap", good ? "text-emerald-600" : "text-rose-600")}>
        <Icon size={12} strokeWidth={2.5} />{Math.abs(value)}{suffix}
      </span>
      {plain && <span className="text-slate-500 whitespace-nowrap">{plain}</span>}
    </span>
  );
}

export function Kpi({ icon: Icon, tone, value, label, sub, delta, href }: {
  icon: LucideIcon; tone: Tone; value: ReactNode; label: ReactNode; sub?: ReactNode;
  delta?: { value: number; suffix?: string; plain?: string; invert?: boolean }; href?: string;
}) {
  const body = (
    <div className="flex items-start gap-3">
      <span className={cx("hidden @min-[175px]:grid w-10 h-10 rounded-xl place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}>
        <Icon size={19} strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[21px] leading-none font-bold text-slate-900 tracking-tight truncate">{value}</p>
        <p className="text-[12.5px] text-slate-600 mt-1.5 leading-tight">{label}</p>
        {delta ? <div className="mt-1"><Delta {...delta} /></div> : sub ? <p className="text-[11.5px] text-slate-500 mt-1 leading-snug">{sub}</p> : null}
      </div>
    </div>
  );
  const cls = "@container block bg-white rounded-2xl border border-slate-200/80 px-3.5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0";
  return href ? <Link href={href} className={cx(cls, "hover:border-slate-300 transition-colors")}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function KpiRow({ children, cols = 6 }: { children: ReactNode; cols?: 4 | 5 | 6 }) {
  const grid = cols === 6 ? "@min-[1060px]:grid-cols-6" : cols === 5 ? "@min-[1060px]:grid-cols-5" : "@min-[1060px]:grid-cols-4";
  return <div className={cx("grid grid-cols-2 @min-[620px]:grid-cols-3 gap-4 mb-5", grid)}>{children}</div>;
}

const AVATAR_TONES: Array<[string, string]> = [
  ["bg-violet-100", "text-violet-600"], ["bg-rose-100", "text-rose-600"], ["bg-orange-100", "text-orange-600"],
  ["bg-pink-100", "text-pink-600"], ["bg-sky-100", "text-sky-600"], ["bg-emerald-100", "text-emerald-600"],
  ["bg-amber-100", "text-amber-700"], ["bg-blue-100", "text-blue-600"],
];

export function initials(name: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

export function Avatar({ name, size = 28, square }: { name: string; size?: number; square?: boolean }) {
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, fg] = AVATAR_TONES[h % AVATAR_TONES.length];
  return (
    <span
      className={cx("inline-grid place-items-center font-bold shrink-0", square ? "rounded-md" : "rounded-full", bg, fg)}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.38)) }}
    >
      {initials(name)}
    </span>
  );
}

export function PersonCell({ name, sub, size = 28 }: { name: string; sub?: ReactNode; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <Avatar name={name} size={size} />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-800 truncate">{name}</span>
        {sub && <span className="block text-[11.5px] text-slate-500 truncate">{sub}</span>}
      </span>
    </span>
  );
}

export function Badge({ tone = "slate", children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-semibold border", TONE[tone].bg, TONE[tone].fg, TONE[tone].ring)}>
      {dot && <span className="w-1.5 h-1.5 rounded-full" style={{ background: TONE[tone].solid }} />}
      {children}
    </span>
  );
}

export type Health = "Healthy" | "On Track" | "Watch" | "At Risk";
export function HealthBadge({ status }: { status: Health }) {
  const tone: Tone = status === "At Risk" ? "red" : status === "Watch" ? "amber" : "green";
  return <Badge tone={tone} dot>{status}</Badge>;
}

export function pctTone(p: number, good = 100, ok = 85): string {
  return p >= good ? "text-emerald-600" : p >= ok ? "text-amber-500" : "text-rose-600";
}

export function HBars({ rows, labelWidth = 150, valueWidth = 80 }: {
  rows: Array<{ label: ReactNode; value: number; max?: number; display: ReactNode; color: string; extra?: ReactNode }>;
  labelWidth?: number; valueWidth?: number;
}) {
  const max = Math.max(1, ...rows.map((r) => r.max ?? r.value));
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="text-[13px] text-slate-700 shrink-0" style={{ width: labelWidth }}>{r.label}</div>
          <div className="flex-1 h-6 rounded-md bg-slate-100 overflow-hidden">
            <div className="h-full rounded-md" style={{ width: `${Math.max(2, (r.value / (r.max ?? max)) * 100)}%`, background: r.color }} />
          </div>
          <div className="text-[13px] text-slate-700 text-right shrink-0 tabular-nums" style={{ width: valueWidth }}>{r.display}</div>
          {r.extra}
        </div>
      ))}
    </div>
  );
}

export function Donut({ segments, center, sub, size = 170, thickness = 22 }: {
  segments: Array<{ value: number; color: string }>; center: ReactNode; sub?: ReactNode; size?: number; thickness?: number;
}) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((a, s) => a + (s.value / total) * c, 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F1F5F9" strokeWidth={thickness} />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          return <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={thickness} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-starts[i]} />;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="text-[28px] font-bold text-slate-900 leading-none">{center}</div>
          {sub && <div className="text-[12px] text-slate-500 mt-1">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: ReactNode; color: string; value?: ReactNode }> }) {
  return (
    <ul className="space-y-2.5">
      {items.map((it, i) => (
        <li key={i} className="flex items-center gap-2.5 text-[13px]">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: it.color }} />
          <span className="text-slate-700 flex-1">{it.label}</span>
          {it.value !== undefined && <span className="text-slate-600 tabular-nums">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}

export function ChartLegend({ items }: { items: Array<{ label: string; color: string; kind?: "dot" | "square" | "line" | "dash" }> }) {
  return (
    <div className="flex items-center gap-4 flex-wrap text-[12px] text-slate-600">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          {it.kind === "line" || it.kind === "dash"
            ? <span className="w-5 h-0 border-t-2" style={{ borderColor: it.color, borderStyle: it.kind === "dash" ? "dashed" : "solid" }} />
            : <span className={cx("w-2.5 h-2.5", it.kind === "square" ? "rounded-sm" : "rounded-full")} style={{ background: it.color }} />}
          {it.label}
        </span>
      ))}
    </div>
  );
}

type Series = { name: string; color: string; values: number[]; dashed?: boolean; area?: boolean; labels?: boolean };

function useWidth(fallback = 640): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width || 0);
      if (next > 0) setW(Math.max(260, next));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTop(peak: number, ticks: number, integer: boolean): number {
  const steps = Math.max(1, ticks - 1);
  const raw = Math.max(peak, integer ? steps : 1e-9) / steps;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  if (integer) step = Math.max(1, Math.ceil(step));
  return step * steps;
}

const GRID = { stroke: "var(--color-slate-100)" };
const AXIS = { fill: "var(--color-slate-400)" };
const TICK = { fill: "var(--color-slate-500)" };
const INK = { fill: "var(--color-slate-900)" };

export function LineChart({ labels, series, max, min = 0, height = 220, unit = "", ticks = 5, rightAxis, showDots = true }: {
  labels: string[]; series: Series[]; max?: number; min?: number; height?: number; unit?: string; ticks?: number;
  rightAxis?: { max: number; label?: string }; showDots?: boolean;
}) {
  const [box, W] = useWidth();
  const H = height, L = 44, R = rightAxis ? 44 : 12, T = 14, B = 28;
  const peak = Math.max(1, ...series.flatMap((s) => s.values));
  const top = max ?? niceTop(peak, ticks, series.every((s) => s.values.every(Number.isInteger)));
  const x = (i: number) => L + (labels.length <= 1 ? 0 : (i * (W - L - R)) / (labels.length - 1));
  const y = (v: number) => T + (1 - (v - min) / (top - min)) * (H - T - B);
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor((W - L - R) / 52))));
  return (
    <div ref={box} className="w-full">
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full h-auto">
      {Array.from({ length: ticks }).map((_, i) => {
        const v = min + ((top - min) * i) / (ticks - 1);
        return (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={GRID} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" style={AXIS}>{Math.round(v)}{unit}</text>
            {rightAxis && <text x={W - R + 8} y={y(v) + 4} fontSize="11" style={AXIS}>{Math.round((rightAxis.max * i) / (ticks - 1))}</text>}
          </g>
        );
      })}
      {labels.map((l, i) => (i % every === 0 || i === labels.length - 1) && <text key={l + i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" style={TICK}>{l}</text>)}
      {series.map((s) => {
        const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
        return (
          <g key={s.name}>
            {s.area && <path d={`${d} L${x(s.values.length - 1)},${y(min)} L${x(0)},${y(min)} Z`} fill={s.color} opacity="0.08" />}
            <path d={d} fill="none" stroke={s.color} strokeWidth="2.2" strokeDasharray={s.dashed ? "5 4" : undefined} />
            {showDots && s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={s.color} strokeWidth="1.5" style={{ stroke: "var(--color-white)" }} />)}
            {s.labels && s.values.map((v, i) => <text key={`t${i}`} x={x(i)} y={y(v) - 9} textAnchor="middle" fontSize="11" fontWeight="700" style={INK}>{v}{unit}</text>)}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

export function BarChart({ labels, series, max, height = 240, unit = "", ticks = 5, valueLabels = true, line, sublabels, overlay }: {
  labels: string[]; series: Array<{ name: string; color: string; values: number[] }>; max?: number; height?: number; unit?: string; ticks?: number;
  valueLabels?: boolean; line?: { color: string; values: number[]; max: number; unit?: string; dashed?: boolean }; sublabels?: string[]; overlay?: boolean;
}) {
  const [box, W] = useWidth();
  const H = height, L = 40, R = line ? 44 : 12, T = 18, B = sublabels ? 40 : 28;
  const peak = Math.max(1, ...series.flatMap((s) => s.values));
  const top = max ?? niceTop(peak, ticks, series.every((s) => s.values.every(Number.isInteger)));
  const band = (W - L - R) / Math.max(1, labels.length);
  const groups = overlay ? 1 : Math.max(1, series.length);
  const bw = Math.min(46, (band * 0.7) / groups);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const yl = (v: number) => (line ? T + (1 - v / line.max) * (H - T - B) : 0);
  const cxOf = (i: number) => L + band * i + band / 2;
  return (
    <div ref={box} className="w-full">
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full h-auto">
      {Array.from({ length: ticks }).map((_, i) => {
        const v = (top * i) / (ticks - 1);
        return (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} style={GRID} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" style={AXIS}>{Math.round(v)}{unit}</text>
            {line && <text x={W - R + 8} y={y(v) + 4} fontSize="11" style={AXIS}>{Math.round((line.max * i) / (ticks - 1))}{line.unit || ""}</text>}
          </g>
        );
      })}
      {labels.map((l, i) => (
        <g key={l + i}>
          {series.map((s, j) => {
            const x0 = cxOf(i) - (bw * groups) / 2 + (overlay ? 0 : j * bw);
            const v = s.values[i] ?? 0;
            return (
              <g key={s.name}>
                <rect x={x0 + 2} y={y(v)} width={bw - 4} height={Math.max(0, y(0) - y(v))} rx="3" style={{ fill: s.color }} />
                {valueLabels && v > 0 && <text x={x0 + bw / 2} y={y(v) - 5} textAnchor="middle" fontSize="11" fontWeight="700" style={INK}>{v}{unit}</text>}
              </g>
            );
          })}
          <text x={cxOf(i)} y={H - (sublabels ? 22 : 8)} textAnchor="middle" fontSize="11" style={TICK}>{l}</text>
          {sublabels && <text x={cxOf(i)} y={H - 8} textAnchor="middle" fontSize="11" style={TICK}>{sublabels[i]}</text>}
        </g>
      ))}
      {line && (
        <g>
          <path d={line.values.map((v, i) => `${i ? "L" : "M"}${cxOf(i)},${yl(v)}`).join(" ")} fill="none" stroke={line.color} strokeWidth="2" strokeDasharray={line.dashed ? "5 4" : undefined} />
          {line.values.map((v, i) => <circle key={i} cx={cxOf(i)} cy={yl(v)} r="4" fill={line.color} />)}
          {line.values.map((v, i) => <text key={`l${i}`} x={cxOf(i) + 14} y={yl(v) - 8} fontSize="11" fontWeight="600" style={INK}>{v}{line.unit || ""}</text>)}
        </g>
      )}
    </svg>
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }: { tabs: Array<{ key: string; label: ReactNode }>; value: string; onChange: (k: string) => void; className?: string }) {
  return (
    <div className={cx("flex items-center gap-8 border-b border-slate-200", className)}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={cx("relative pb-3 text-[14px] font-semibold transition-colors", value === t.key ? "text-[var(--select)]" : "text-slate-600 hover:text-slate-900")}
        >
          {t.label}
          {value === t.key && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#8B2E3A] rounded" />}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex items-center p-1 rounded-xl border border-slate-200 bg-white">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => onChange(o)}
          className={cx("px-4 py-1.5 rounded-lg text-[13px] font-medium", value === o ? "bg-slate-100 text-slate-900 font-semibold" : "text-slate-600 hover:text-slate-900")}>
          {o}
        </button>
      ))}
    </div>
  );
}

export function SelectPill({ label, options, value, onChange, icon: Icon, width }: {
  label?: string; options?: string[]; value?: string; onChange?: (v: string) => void; icon?: LucideIcon; width?: number;
}) {
  const [open, setOpen] = useState(false);
  const shown = value || label || options?.[0] || "";
  return (
    <div className="relative" style={width ? { width } : undefined}>
      <button type="button" onClick={() => options && setOpen((o) => !o)}
        className="w-full inline-flex items-center justify-between gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 hover:border-slate-300">
        <span className="inline-flex items-center gap-2 truncate">{Icon && <Icon size={14} className="text-slate-500" />}{shown}</span>
        <ChevronDown size={14} className="text-slate-400 shrink-0" />
      </button>
      {open && options && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute z-40 mt-1 min-w-full bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-auto">
            {options.map((o) => (
              <button key={o} type="button" onClick={() => { onChange?.(o); setOpen(false); }}
                className={cx("block w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50", o === value ? "font-semibold text-slate-900" : "text-slate-700")}>
                {o}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function SearchBox({ placeholder, value, onChange, className }: { placeholder: string; value?: string; onChange?: (v: string) => void; className?: string }) {
  return (
    <label className={cx("flex items-center gap-2 h-10 px-3.5 rounded-xl border border-slate-200 bg-white", className)}>
      <Search size={15} className="text-slate-400 shrink-0" />
      <input value={value} onChange={(e) => onChange?.(e.target.value)} placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
    </label>
  );
}

export function Button({ children, variant = "outline", icon: Icon, onClick, className, href }: {
  children: ReactNode; variant?: "primary" | "outline" | "soft" | "ghost"; icon?: LucideIcon; onClick?: () => void; className?: string; href?: string;
}) {
  const cls = cx(
    "inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold transition-colors",
    variant === "primary" && "bg-[#8B2E3A] text-white hover:bg-[#70232E] shadow-sm",
    variant === "outline" && "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50",
    variant === "soft" && "bg-[#FAEFF1] border border-[#F2D6DA] text-[#8B2E3A] hover:bg-[#F2D6DA]/60",
    variant === "ghost" && "text-slate-600 hover:bg-slate-100",
    className,
  );
  const inner = <>{Icon && <Icon size={15} />}{children}</>;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}

export function ExportButton({ onClick }: { onClick?: () => void }) {
  return <Button icon={Download} onClick={onClick}>Export</Button>;
}

export function Pagination({ page, pages, onChange, summary }: { page: number; pages: number; onChange: (p: number) => void; summary?: ReactNode }) {
  const nums = Array.from({ length: Math.min(pages, 5) }, (_, i) => i + 1);
  return (
    <div className="flex items-center justify-between gap-3 pt-4">
      <span className="text-[13px] text-slate-500">{summary}</span>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => onChange(Math.max(1, page - 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ChevronLeft size={15} /></button>
        {nums.map((n) => (
          <button key={n} type="button" onClick={() => onChange(n)}
            className={cx("w-9 h-9 rounded-lg text-[13px] font-semibold", n === page ? "border border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "text-slate-600 hover:bg-slate-50")}>{n}</button>
        ))}
        {pages > 5 && <span className="px-1 text-slate-400">…</span>}
        {pages > 5 && <button type="button" onClick={() => onChange(pages)} className="w-10 h-9 rounded-lg text-[13px] font-semibold text-slate-600 hover:bg-slate-50">{pages}</button>}
        <button type="button" onClick={() => onChange(Math.min(pages, page + 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50"><ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cx("overflow-x-auto", className)}>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] font-semibold text-slate-500 border-b border-slate-200 bg-slate-50/60">
            {head.map((h, i) => <th key={i} className="px-3 py-2.5 whitespace-nowrap font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx("px-3 py-2.5 text-slate-700 whitespace-nowrap", className)}>{children}</td>;
}

export function Insights({ title = "AI insights", headline, items, action, tone = "blue" }: {
  title?: string; headline?: ReactNode; items: Array<{ icon?: LucideIcon; tone?: Tone; title: ReactNode; body?: ReactNode }>; action?: ReactNode; tone?: Tone;
}) {
  return (
    <section className={cx("rounded-2xl border p-5 h-full", tone === "red" ? "bg-rose-50/60 border-rose-200" : "bg-white border-slate-200/80")}>
      <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2 mb-3">
        <Lightbulb size={17} className={tone === "red" ? "text-rose-500" : "text-blue-600"} />{title}
      </h3>
      {headline && <p className="text-[15px] font-bold text-slate-900 leading-snug mb-3">{headline}</p>}
      <ul className="space-y-2.5">
        {items.map((it, i) => {
          const Icon = it.icon;
          const t = TONE[it.tone || tone];
          return (
            <li key={i} className={cx("flex items-start gap-3", Icon && "p-3 rounded-xl bg-slate-50/80")}>
              {Icon ? <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", t.bg, t.fg)}><Icon size={17} /></span>
                : <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: t.solid }} />}
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-slate-800 leading-snug">{it.title}</p>
                {it.body && <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug">{it.body}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}

export function DemoNote({ children = "Sample data. This panel isn't connected yet." }: { children?: ReactNode }) {
  return <p className="mt-2 text-[10.5px] font-semibold uppercase tracking-wider text-amber-600/80">{children}</p>;
}

export function Page({ children }: { children: ReactNode }) {
  return <div className="px-8 pt-6 pb-10 max-w-[1680px]">{children}</div>;
}
