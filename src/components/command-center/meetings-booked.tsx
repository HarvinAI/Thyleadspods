"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Lightbulb,
  Loader2,
  Phone,
  Sparkles,
  Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PageLoader } from "@/components/page-loader";
import { RangePicker } from "@/components/command-center/command-center-topbar";
import { DeltaTag } from "@/components/command-center/command-center-panels";
import { useAuth } from "@/lib/auth-context";
import {
  DEFAULT_PRESET,
  resolveRange,
  type DateRange,
  type MeetingsBookedPayload,
  type RangePreset,
} from "@/lib/command-center";

/**
 * Meetings Booked, taken apart.
 *
 * The Command Center's card says how many and whether that is better than last period.
 * The head of sales' next question is always one of six: who booked them, off which
 * campaign, through which channel, which accounts keep coming back, what happened after
 * the booking, and why the rest fell over. This is that page, and it is reached from the
 * card itself as well as from the nav — the number and its explanation are one click
 * apart on purpose.
 */

const CARD = "bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(16,24,40,0.04)]";

const KPI_STYLE: Record<string, { icon: LucideIcon; bg: string; fg: string }> = {
  booked: { icon: CalendarDays, bg: "bg-blue-50", fg: "text-blue-500" },
  target: { icon: Target, bg: "bg-emerald-50", fg: "text-emerald-500" },
  held: { icon: Phone, bg: "bg-orange-50", fg: "text-orange-500" },
  qualified: { icon: CheckCircle2, bg: "bg-green-50", fg: "text-green-600" },
  pipeline: { icon: BarChart3, bg: "bg-violet-50", fg: "text-violet-500" },
};

const PRESET_TABS: Array<{ key: RangePreset; label: string }> = [
  { key: "this-week", label: "This Week" },
  { key: "last-30", label: "This Month" },
  { key: "last-90", label: "This Quarter" },
];

function Panel({ title, action, children, className = "" }: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`${CARD} p-5 h-full flex flex-col ${className}`}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">{title}</h2>
        {action}
      </div>
      <div className="flex-1 flex flex-col">{children}</div>
    </div>
  );
}

/**
 * Booked against target, with the contacted→meeting rate over the top.
 *
 * Drawn by hand rather than pulled from a chart library: it is four groups of two bars
 * and a line, and the rest of this codebase already draws its charts this way.
 */
function TrendChart({ data }: { data: MeetingsBookedPayload["trend"] }) {
  const w = 620;
  const h = 260;
  const padL = 34;
  const padR = 40;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxBar = Math.max(1, ...data.map((d) => Math.max(d.booked, d.target)));
  const maxRate = Math.max(1, ...data.map((d) => d.conversion ?? 0));
  const groupW = plotW / Math.max(1, data.length);
  const barW = Math.min(38, groupW * 0.3);
  const yBar = (v: number) => padT + plotH - (v / maxBar) * plotH;
  const yRate = (v: number) => padT + plotH - (v / (maxRate * 1.4)) * plotH;
  const xOf = (i: number) => padL + groupW * i + groupW / 2;

  // Windows with too few replies carry no rate, so the line skips them rather than
  // dropping to the floor and inventing a collapse that never happened.
  const points = data
    .map((d, i) => ({ i, rate: d.conversion }))
    .filter((p): p is { i: number; rate: number } => typeof p.rate === "number");
  const line = points.map((p, n) => `${n === 0 ? "M" : "L"}${xOf(p.i)} ${yRate(p.rate).toFixed(1)}`).join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto min-w-[460px]" role="img" aria-label="Meetings booked trend">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={padT + plotH * t} y2={padT + plotH * t} stroke="#eef2f7" strokeWidth="1" />
            <text x={padL - 8} y={padT + plotH * t + 4} textAnchor="end" className="fill-slate-400" fontSize="10">
              {Math.round(maxBar * (1 - t))}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const cx = xOf(i);
          return (
            <g key={d.label}>
              <rect x={cx - barW - 3} y={yBar(d.booked)} width={barW} height={padT + plotH - yBar(d.booked)} rx="4" fill="#3b82f6" />
              <rect x={cx + 3} y={yBar(d.target)} width={barW} height={padT + plotH - yBar(d.target)} rx="4" fill="#bfdbfe" />
              <text x={cx - barW / 2 - 3} y={yBar(d.booked) - 5} textAnchor="middle" className="fill-slate-700 font-semibold" fontSize="11">{d.booked}</text>
              <text x={cx + barW / 2 + 3} y={yBar(d.target) - 5} textAnchor="middle" className="fill-slate-400" fontSize="11">{d.target}</text>
              <text x={cx} y={h - 12} textAnchor="middle" className="fill-slate-500" fontSize="10">{d.label}</text>
            </g>
          );
        })}

        <path d={line} fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p) => (
          <g key={`p-${p.i}`}>
            <circle cx={xOf(p.i)} cy={yRate(p.rate)} r="4" fill="#0f172a" />
            <text x={xOf(p.i) + 10} y={yRate(p.rate) + 4} className="fill-slate-600 font-semibold" fontSize="10">{p.rate}%</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

const DONUT_TONES = ["#3b82f6", "#8b5cf6", "#22c55e", "#f59e0b", "#94a3b8", "#ec4899"];

function SourceDonut({ rows, total }: { rows: MeetingsBookedPayload["bySource"]; total: number }) {
  const size = 168;
  const stroke = 26;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  // The running offset is worked out before the render rather than mutated inside it:
  // each arc has to start where the last one ended, and that is a fact about the data,
  // not something to accumulate while drawing.
  const segments = useMemo(
    () => rows.map((row, i) => {
      const frac = total > 0 ? row.count / total : 0;
      const before = rows.slice(0, i).reduce((sum, x) => sum + (total > 0 ? x.count / total : 0), 0);
      return {
        key: row.key,
        color: DONUT_TONES[i % DONUT_TONES.length],
        dash: `${(c * frac).toFixed(2)} ${(c * (1 - frac)).toFixed(2)}`,
        offset: -(c * before),
      };
    }),
    [rows, total, c],
  );
  return (
    <div className="flex items-center gap-5 flex-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" role="img" aria-label="Meetings by source">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef2f7" strokeWidth={stroke} />
          {segments.map((seg) => (
            <circle
              key={seg.key}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeDasharray={seg.dash}
              strokeDashoffset={seg.offset.toFixed(2)}
            />
          ))}
        </g>
        <text x={size / 2} y={size / 2 - 2} textAnchor="middle" className="fill-slate-900 font-bold" fontSize="22">{total}</text>
        <text x={size / 2} y={size / 2 + 15} textAnchor="middle" className="fill-slate-400" fontSize="10">Meetings</text>
      </svg>
      <div className="flex-1 min-w-[150px] space-y-2.5">
        {rows.map((row, i) => (
          <div key={row.key} className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: DONUT_TONES[i % DONUT_TONES.length] }} />
            <span className="flex-1 text-[13px] text-slate-600 truncate">{row.label}</span>
            <span className="text-[13px] font-semibold text-slate-800 tabular-nums">
              {row.share}% <span className="font-normal text-slate-400">({row.count})</span>
            </span>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-slate-400">No meetings in this period.</p>}
      </div>
    </div>
  );
}

function BarList({ rows, tones }: {
  rows: Array<{ label: string; value: number; share: number; note?: string }>;
  tones: string[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  // Spreading two rows over a card sized for six leaves a canyon between them. Rows
  // share out the height only when there are enough of them for that to read as a list.
  const spread = rows.length >= 4 ? "justify-between" : "justify-start";
  return (
    <div className={`flex-1 flex flex-col ${spread} gap-3`}>
      {rows.map((r, i) => (
        <div key={r.label} className="flex items-center gap-3">
          <span className="w-[112px] shrink-0 text-[12.5px] leading-tight text-slate-600">{r.label}</span>
          <div className="flex-1 min-w-0 h-7 rounded-md bg-slate-100/70 overflow-hidden">
            <div className="h-full rounded-md" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: tones[i % tones.length] }} />
          </div>
          <span className="w-[78px] shrink-0 text-right text-[12.5px] font-semibold text-slate-800 tabular-nums">
            {r.value.toLocaleString()} <span className="font-normal text-slate-400">({r.share}%)</span>
          </span>
        </div>
      ))}
      {rows.length === 0 && <p className="text-sm text-slate-400">Nothing to show for this period.</p>}
    </div>
  );
}

const INSIGHT_STYLE: Record<"up" | "down" | "idea", { icon: LucideIcon; bg: string; fg: string }> = {
  up: { icon: ChevronUp, bg: "bg-emerald-100", fg: "text-emerald-600" },
  down: { icon: ChevronDown, bg: "bg-rose-100", fg: "text-rose-500" },
  idea: { icon: Lightbulb, bg: "bg-violet-100", fg: "text-violet-500" },
};

const STATUS_PILL: Record<string, string> = {
  dealWon: "bg-emerald-50 text-emerald-700 border-emerald-200",
  done: "bg-emerald-50 text-emerald-700 border-emerald-200",
  opportunity: "bg-blue-50 text-blue-700 border-blue-200",
  contractSent: "bg-blue-50 text-blue-700 border-blue-200",
  scheduled: "bg-amber-50 text-amber-700 border-amber-200",
  pipeline: "bg-slate-100 text-slate-600 border-slate-200",
  noShow: "bg-rose-50 text-rose-600 border-rose-200",
  notInterested: "bg-rose-50 text-rose-600 border-rose-200",
  dealLost: "bg-rose-50 text-rose-600 border-rose-200",
};

export default function MeetingsBooked() {
  const { user } = useAuth();
  const [preset, setPreset] = useState<RangePreset>("last-30");
  const [range, setRange] = useState<DateRange>(() => resolveRange("last-30"));
  const [data, setData] = useState<MeetingsBookedPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?.email) return;
    setBusy(true);
    try {
      const qs = new URLSearchParams({ actor: user.email });
      if (preset === "custom") { qs.set("from", range.from); qs.set("to", range.to); }
      else qs.set("preset", preset);
      const res = await fetch(`/api/command-center/meetings-booked?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not load this breakdown");
      setData(json as MeetingsBookedPayload);
      if (json.range.from !== range.from || json.range.to !== range.to) {
        setRange({ from: json.range.from, to: json.range.to });
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load this breakdown");
    } finally {
      setBusy(false);
    }
  }, [user?.email, preset, range.from, range.to]);

  useEffect(() => { void load(); }, [load]);

  function changeRange(next: { preset: RangePreset; range?: DateRange }) {
    setPreset(next.preset);
    setRange(next.range ?? resolveRange(next.preset === "custom" ? DEFAULT_PRESET : next.preset));
  }

  /** The table as a file, built from what is on screen — no second query to disagree with it. */
  const exportCsv = useCallback(() => {
    if (!data) return;
    const lines: string[] = [];
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    lines.push(`Meetings Booked,${esc(data.range.label)}`);
    lines.push("");
    lines.push("SDR,Region,Target,Booked,% to target,vs previous");
    for (const s of data.bySdr) lines.push([esc(s.name), esc(s.region), s.target, s.booked, `${s.toTarget}%`, `${s.vsPrev}%`].join(","));
    lines.push("");
    lines.push("Campaign,Booked,% of total");
    for (const c of data.byCampaign) lines.push([esc(c.name), c.booked, `${c.share}%`].join(","));
    lines.push("");
    lines.push("Source,Meetings,% of total");
    for (const s of data.bySource) lines.push([esc(s.label), s.count, `${s.share}%`].join(","));
    lines.push("");
    lines.push("Reason not converted,Count,% of lost");
    for (const r of data.reasons) lines.push([esc(r.label), r.count, `${r.share}%`].join(","));
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meetings-booked-${data.range.from}-to-${data.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [data]);

  const sourceTotal = useMemo(() => (data?.bySource || []).reduce((s, r) => s + r.count, 0), [data]);

  return (
    <div className="min-h-full px-8 pt-6 pb-10 space-y-5">
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div>
          <p className="text-[13px] text-slate-400 mb-1.5">
            <Link href="/" className="hover:text-[#C94C1E] transition-colors">Command Center</Link>
            <span className="mx-1.5">›</span>
            <span className="text-slate-600 font-medium">Meetings Booked</span>
          </p>
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-12 h-12 rounded-2xl bg-blue-50">
              <CalendarDays size={22} className="text-blue-500" />
            </span>
            <div>
              <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Meetings Booked</h1>
              <p className="text-sm text-slate-500 mt-0.5">
                Detailed breakdown, trends and insights for meetings booked by your SDR team.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-3">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!data}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl shadow-sm hover:border-slate-300 disabled:opacity-50 transition-colors"
          >
            <Download size={15} /> Export
          </button>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
              {PRESET_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => changeRange({ preset: t.key })}
                  className={`px-3.5 py-1.5 text-[13px] font-medium rounded-lg transition-colors ${preset === t.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <RangePicker preset={preset} range={range} onChange={changeRange} compact />
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-rose-50 border border-rose-100">
          <p className="text-sm text-rose-700">{error}</p>
          <button onClick={() => void load()} className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50">
            Try again
          </button>
        </div>
      )}

      {!data && !error && <PageLoader label="Building the breakdown" size="sm" />}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            {data.kpis.map((k) => {
              const style = KPI_STYLE[k.key] || KPI_STYLE.booked;
              const Icon = style.icon;
              return (
                <div key={k.key} className={`${CARD} p-4`} title={k.hint}>
                  <div className="flex items-start gap-3">
                    <span className={`shrink-0 grid place-items-center w-10 h-10 rounded-xl ${style.bg}`}>
                      <Icon size={18} className={style.fg} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[22px] leading-tight font-bold text-slate-900 tabular-nums tracking-tight">{k.display}</p>
                      <p className="text-[12.5px] leading-snug text-slate-600 font-medium">{k.label}</p>
                    </div>
                  </div>
                  <div className="mt-2.5 whitespace-nowrap overflow-hidden text-ellipsis">
                    {k.delta
                      ? <DeltaTag delta={k.delta} comparison={data.range.comparison} />
                      : <span className="text-xs text-slate-400">{k.sub}</span>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
            <div className="xl:col-span-2">
              <Panel
                title="Meetings Booked Trend"
                action={
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-blue-500" /> Booked</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-blue-200" /> Target</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 bg-slate-900" /> Replied → meeting</span>
                  </div>
                }
              >
                <TrendChart data={data.trend} />
              </Panel>
            </div>

            <Panel
              title="AI Insights"
              action={<Sparkles size={16} className="text-violet-400" />}
            >
              <div className="flex-1 flex flex-col justify-between gap-2.5">
                {data.insights.map((it, i) => {
                  const style = INSIGHT_STYLE[it.tone];
                  const Icon = style.icon;
                  return (
                    <div key={it.title} className={`flex items-start gap-3 p-3 rounded-xl ${i === 0 ? "bg-blue-50/60 border border-blue-100" : ""}`}>
                      <span className={`shrink-0 grid place-items-center w-8 h-8 rounded-lg ${style.bg}`}>
                        <Icon size={15} className={style.fg} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-slate-900 leading-snug">{it.title}</p>
                        <p className="text-xs text-slate-500 leading-snug mt-0.5">{it.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
            <Panel
              title="Meetings Booked by SDR"
              action={<Link href="/members" className="text-sm font-medium text-blue-600 hover:text-blue-700">View Team</Link>}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <th className="text-left font-semibold py-2">SDR</th>
                      <th className="text-right font-semibold py-2 px-2">Target</th>
                      <th className="text-right font-semibold py-2 px-2">Booked</th>
                      <th className="text-right font-semibold py-2 px-2">% to target</th>
                      <th className="text-right font-semibold py-2">vs prev</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {data.bySdr.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5">
                          <Link href={s.href} className="flex items-center gap-2.5 group">
                            <span className="grid place-items-center w-7 h-7 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] text-[10px] font-bold shrink-0">
                              {s.initials}
                            </span>
                            <span className="min-w-0">
                              <span className="block font-medium text-slate-800 group-hover:text-[#C94C1E] truncate">{s.name}</span>
                              {s.region && <span className="block text-[11px] text-slate-400 truncate">{s.region}</span>}
                            </span>
                          </Link>
                        </td>
                        <td className="text-right px-2 tabular-nums text-slate-600">{s.target}</td>
                        <td className="text-right px-2 tabular-nums font-semibold text-slate-900">{s.booked}</td>
                        <td className={`text-right px-2 tabular-nums font-semibold ${s.toTarget >= 100 ? "text-emerald-600" : s.toTarget >= 70 ? "text-amber-600" : "text-rose-500"}`}>
                          {s.toTarget}%
                        </td>
                        <td className={`text-right tabular-nums font-semibold ${s.vsPrev >= 0 ? "text-emerald-600" : "text-rose-500"}`}>
                          {s.vsPrev >= 0 ? "+" : ""}{s.vsPrev}%
                        </td>
                      </tr>
                    ))}
                    {data.bySdr.length === 0 && (
                      <tr><td colSpan={5} className="py-6 text-center text-slate-400">No SDRs with meetings in this period.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel
              title="Meetings Booked by Campaign"
              action={<Link href="/campaigns" className="text-sm font-medium text-blue-600 hover:text-blue-700">View Campaigns</Link>}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <th className="text-left font-semibold py-2">Campaign</th>
                      <th className="text-right font-semibold py-2 px-2">Booked</th>
                      <th className="text-right font-semibold py-2">% of total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {data.byCampaign.map((c, i) => (
                      <tr key={c.name} className="hover:bg-slate-50/60">
                        <td className="py-2.5">
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: DONUT_TONES[i % DONUT_TONES.length] }} />
                            <span className="truncate text-slate-700">{c.name}</span>
                          </span>
                        </td>
                        <td className="text-right px-2 tabular-nums font-semibold text-slate-900">{c.booked}</td>
                        <td className="text-right tabular-nums text-slate-600">{c.share}%</td>
                      </tr>
                    ))}
                    {data.byCampaign.length === 0 && (
                      <tr><td colSpan={3} className="py-6 text-center text-slate-400">No meetings to attribute yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[11px] text-slate-400">
                Attributed through the account the meeting was booked at, and the campaigns it was worked in.
              </p>
            </Panel>

            <Panel
              title="Meetings by Source"
              action={<Link href="/campaigns" className="text-sm font-medium text-blue-600 hover:text-blue-700">View Lead Flow</Link>}
            >
              <div className="flex-1 flex items-center">
                <SourceDonut rows={data.bySource} total={sourceTotal} />
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
            <Panel
              title="Top Performing Accounts"
              action={<Link href="/master-accounts" className="text-sm font-medium text-blue-600 hover:text-blue-700">View Accounts</Link>}
            >
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <th className="text-left font-semibold py-2">Account</th>
                      <th className="text-left font-semibold py-2 px-2">Campaign</th>
                      <th className="text-right font-semibold py-2 px-2">Meetings</th>
                      <th className="text-right font-semibold py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {data.topAccounts.map((a) => (
                      <tr key={a.company} className="hover:bg-slate-50/60">
                        <td className="py-2.5 font-medium text-slate-800 truncate max-w-[140px]">{a.company}</td>
                        <td className="px-2 text-slate-500 truncate max-w-[120px]">{a.campaign}</td>
                        <td className="text-right px-2 tabular-nums font-semibold text-slate-900">{a.booked}</td>
                        <td className="text-right">
                          <span className={`inline-block px-2 py-0.5 text-[10.5px] font-semibold rounded border ${STATUS_PILL[a.statusKey] || "bg-slate-100 text-slate-600 border-slate-200"}`}>
                            {a.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {data.topAccounts.length === 0 && (
                      <tr><td colSpan={4} className="py-6 text-center text-slate-400">No accounts booked in this period.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel
              title="Meeting Quality (Post-Booking)"
              action={<Link href="/master-meetings" className="text-sm font-medium text-blue-600 hover:text-blue-700">View Handoffs</Link>}
            >
              <BarList
                rows={data.quality.map((q) => ({ label: q.label, value: q.value, share: q.share }))}
                tones={["#3b82f6", "#8b5cf6", "#22c55e", "#f59e0b"]}
              />
            </Panel>

            <Panel
              title="No-Show / Rejection Reasons"
              action={<Link href="/master-meetings" className="text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap">AE Feedback</Link>}
            >
              <BarList
                rows={data.reasons.map((r) => ({ label: r.label, value: r.count, share: r.share }))}
                tones={["#ef4444", "#f87171", "#8b5cf6", "#c4b5fd", "#94a3b8", "#cbd5e1"]}
              />
              <p className="mt-3 text-[11px] text-slate-400">
                {data.lostTotal} meeting{data.lostTotal === 1 ? "" : "s"} did not convert in this period. Reasons come from the
                remarks the team recorded on the meeting.
              </p>
            </Panel>
          </div>

          <div className="flex items-center justify-end">
            <button
              onClick={() => void load()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <ArrowUpRight size={12} />}
              {busy ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
