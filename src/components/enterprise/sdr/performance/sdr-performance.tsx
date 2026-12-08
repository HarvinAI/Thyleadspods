"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, CalendarDays, ChevronDown, ChevronRight, ChevronUp, CircleDollarSign, Download, Info, Lightbulb, Mail, MailCheck,
  Phone, Target, TrendingUp, Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Donut, LineChart, cx } from "@/components/enterprise/head/kit";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { PageLoader } from "@/components/page-loader";
import { LinkedinGlyph } from "@/components/enterprise/sdr/home/glyphs";
import { comparisonLabel, formatInrCompact, resolveRange, type DateRange, type RangePreset } from "@/lib/enterprise/command-center";
import { dayKeyToDate, rangeLabel } from "@/lib/day-key";
import type { PerfInsight, PerfKpi, PerfKpiKey, PerfPayload } from "@/lib/enterprise/sdr-demo-performance";

const CACHE = new Map<string, PerfPayload>();
const START_PRESET: RangePreset = "last-30";

const TREND_OPTIONS: Array<{ label: string; n: number }> = [
  { label: "Last 7 days", n: 7 }, { label: "Last 14 days", n: 14 }, { label: "Last 30 days", n: 30 }, { label: "Last 90 days", n: 90 },
];

const SERIES = [
  { key: "emails", label: "Emails", color: "#F26B2E" },
  { key: "calls", label: "Calls", color: "#3B82F6" },
  { key: "linkedin", label: "LinkedIn", color: "#A855F7" },
  { key: "replies", label: "Replies", color: "#22C55E" },
  { key: "meetings", label: "Meetings", color: "#FACC15" },
] as const;

const KPI_META: Record<PerfKpiKey, { label: string; icon: LucideIcon | "linkedin"; tile: string }> = {
  emails: { label: "Emails sent", icon: Mail, tile: "bg-orange-50 text-orange-500" },
  calls: { label: "Calls made", icon: Phone, tile: "bg-emerald-50 text-emerald-600" },
  linkedin: { label: "LinkedIn touches", icon: "linkedin", tile: "bg-blue-50 text-[#0A66C2]" },
  replies: { label: "Replies received", icon: MailCheck, tile: "bg-blue-50 text-blue-600" },
  meetings: { label: "Meetings booked", icon: CalendarDays, tile: "bg-blue-50 text-blue-600" },
  pipeline: { label: "Pipeline created", icon: CircleDollarSign, tile: "bg-orange-50 text-orange-500" },
};

const HEAT_COLORS = ["#FCEDE4", "#F9D9C6", "#F4BC9C", "#EC8F5E", "#D9541E"];
const HEAT_LABELS = ["0–5%", "6–10%", "11–20%", "21–30%", "31%+"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PERSONA_COLORS = ["#8B5CF6", "#3B82F6", "#22C55E", "#F59E0B", "#F472B6", "#C4B5FD", "#94A3B8", "#A3B1C6"];
const CHANNEL_COLORS = { email: "#F97316", linkedin: "#3B82F6", calls: "#22C55E", others: "#A855F7" };

function fmtValue(key: PerfKpiKey, n: number): string {
  return key === "pipeline" ? formatInrCompact(n) : n.toLocaleString("en-US");
}

function pctChange(now: number, prev: number): number {
  if (prev <= 0) return now > 0 ? 100 : 0;
  return Math.round(((now - prev) / prev) * 100);
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, [open, close]);
  return ref;
}

function Dropdown({ value, options, onChange, width = 140 }: { value: string; options: string[]; onChange: (v: string) => void; width?: number }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useOutside(open, close);
  return (
    <div ref={ref} className="relative shrink-0" style={{ width }}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className="w-full inline-flex items-center justify-between gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 hover:border-slate-300">
        <span className="truncate">{value}</span><ChevronDown size={14} className="text-slate-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute z-40 right-0 mt-1 min-w-full bg-white border border-slate-200 rounded-xl shadow-lg py-1">
          {options.map((o) => (
            <button key={o} type="button" onClick={() => { onChange(o); setOpen(false); }}
              className={cx("block w-full text-left px-3 py-2 text-[12.5px] whitespace-nowrap hover:bg-slate-50", o === value ? "font-semibold text-slate-900" : "text-slate-700")}>
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Panel({ title, info, action, children, className, sub }: { title: ReactNode; info?: string; action?: ReactNode; children: ReactNode; className?: string; sub?: ReactNode }) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 pt-4 pb-5 min-w-0", className)}>
      <header className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="text-[17px] font-bold text-slate-900 flex items-center gap-2">
            {title}
            {info && <span title={info} className="text-slate-400 cursor-help"><Info size={15} /></span>}
          </h3>
          {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function KpiCard({ k, compare }: { k: PerfKpi; compare: string }) {
  const meta = KPI_META[k.key];
  const ch = pctChange(k.value, k.prev);
  const good = ch >= 0;
  return (
    <div className="flex items-start gap-3.5 min-w-0 bg-white rounded-2xl border border-slate-200/80 px-4 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      title={k.live ? undefined : "Sample figures. This metric isn't connected for your workspace yet."}>
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", meta.tile)}>
        {meta.icon === "linkedin" ? <LinkedinGlyph size={24} /> : <meta.icon size={24} strokeWidth={1.9} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-slate-600 truncate">{meta.label}</p>
        <p className="text-[26px] leading-tight font-bold text-slate-900 tracking-tight tabular-nums truncate">{fmtValue(k.key, k.value)}</p>
        <p className="text-[12.5px] mt-0.5 flex flex-wrap items-center gap-x-1">
          <span className={cx("inline-flex items-center gap-0.5 font-semibold", good ? "text-emerald-600" : "text-rose-600")}>
            {good ? <ArrowUp size={13} strokeWidth={2.5} /> : <ArrowDown size={13} strokeWidth={2.5} />}{Math.abs(ch)}%
          </span>
          <span className="text-slate-500 whitespace-nowrap">{compare}</span>
        </p>
        <p className="text-[12.5px] text-slate-500 mt-1">Target: {fmtValue(k.key, k.target)}</p>
      </div>
    </div>
  );
}

function bucketByRate(v: number): number {
  return v <= 5 ? 0 : v <= 10 ? 1 : v <= 20 ? 2 : v <= 30 ? 3 : 4;
}

function Heatmap({ data, live }: { data: PerfPayload["heatmap"]; live: boolean }) {
  const [mode, setMode] = useState("By Reply Rate");
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const byVolume = mode === "By Volume";
  const max = Math.max(1, ...data.count.flat());
  const bucket = (r: number, c: number) => {
    if (!byVolume) return bucketByRate(data.rate[r][c]);
    const x = data.count[r][c] / max;
    return x <= 0.1 ? 0 : x <= 0.25 ? 1 : x <= 0.5 ? 2 : x <= 0.75 ? 3 : 4;
  };
  const metricLabel = live ? "Share of replies" : "Reply rate";
  return (
    <Panel title="Persona response time" info="When each persona replies to you, by weekday."
      sub="See which personas reply, and when. Based on the last 3 months."
      action={<Dropdown value={mode} options={["By Reply Rate", "By Volume"]} onChange={setMode} width={140} />}>
      <div className="overflow-x-auto">
        <div className="min-w-[440px]">
          <div className="grid grid-cols-[118px_repeat(7,minmax(0,1fr))] gap-1 mb-1.5">
            <span />
            {DAYS.map((d) => <span key={d} className="text-center text-[12px] font-medium text-slate-600">{d}</span>)}
          </div>
          {data.personas.map((p, r) => (
            <div key={p} className="grid grid-cols-[118px_repeat(7,minmax(0,1fr))] gap-1 mb-1 items-center">
              <span className="text-[12.5px] text-slate-700 truncate pr-2">{p}</span>
              {DAYS.map((d, c) => {
                const on = hover?.r === r && hover?.c === c;
                return (
                  <div key={d} className="relative" onMouseEnter={() => setHover({ r, c })} onMouseLeave={() => setHover(null)}>
                    <div className={cx("h-8 rounded-[5px] transition-shadow cursor-default", on && "ring-2 ring-slate-800/70")} style={{ background: HEAT_COLORS[bucket(r, c)] }} />
                    {on && (
                      <div className={cx("absolute z-30 top-full mt-1 w-[168px] rounded-lg bg-slate-900 text-white px-3 py-2 text-[11.5px] leading-snug shadow-xl pointer-events-none", c >= 4 ? "right-0" : "left-0")}>
                        <p className="font-semibold">{DAYS[c]}, {data.window[r][c]}</p>
                        <p className="text-slate-300">{p}</p>
                        <p>{metricLabel}: {data.rate[r][c]}%</p>
                        <p className="text-slate-300">({data.count[r][c]} {data.count[r][c] === 1 ? "reply" : "replies"})</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-x-4 gap-y-1.5 flex-wrap mt-3 text-[12px] text-slate-600">
        <span className="text-slate-500">{byVolume ? "Reply volume" : metricLabel}</span>
        {HEAT_COLORS.map((col, i) => (
          <span key={col} className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-[3px]" style={{ background: col }} />
            {byVolume ? ["Fewest", "Low", "Medium", "High", "Most"][i] : HEAT_LABELS[i]}
          </span>
        ))}
      </div>
    </Panel>
  );
}

const INSIGHT_STYLE: Record<PerfInsight["kind"], { icon: LucideIcon | "linkedin"; tile: string }> = {
  reply: { icon: TrendingUp, tile: "bg-emerald-50 text-emerald-600" },
  time: { icon: Lightbulb, tile: "bg-amber-50 text-amber-500" },
  persona: { icon: Users, tile: "bg-violet-50 text-violet-600" },
  target: { icon: Target, tile: "bg-rose-50 text-rose-500" },
  calls: { icon: Phone, tile: "bg-emerald-50 text-emerald-600" },
  linkedin: { icon: "linkedin", tile: "bg-blue-50 text-[#0A66C2]" },
};

function Insights({ items }: { items: PerfInsight[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <Panel title={<>AI insights <span className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-700 text-[11.5px] font-semibold">Beta</span></>}
      action={items.length > 4 ? (
        <button type="button" onClick={() => setAll((a) => !a)} className="text-[12.5px] font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 mt-1">
          {all ? <>Show less <ChevronUp size={13} /></> : "View all"}
        </button>
      ) : undefined}>
      {items.length === 0 && <p className="py-6 text-center text-[13px] text-slate-500">No insights yet. They&apos;ll appear once you have replies, calls and meetings in this period.</p>}
      <ul className="space-y-2">
        {shown.map((it, i) => {
          const s = INSIGHT_STYLE[it.kind];
          return (
            <li key={i}>
              <Link href={it.href} className="group flex items-center gap-3 p-2.5 -mx-1 rounded-xl hover:bg-slate-50">
                <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", s.tile)}>
                  {s.icon === "linkedin" ? <LinkedinGlyph size={22} /> : <s.icon size={22} strokeWidth={1.9} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-slate-900 leading-snug">{it.title}</span>
                  <span className="block text-[12.5px] text-slate-500 leading-snug mt-0.5">{it.body}</span>
                </span>
                <ChevronRight size={17} className="text-slate-400 shrink-0 group-hover:text-slate-700" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function PersonaBreakdown({ data }: { data: PerfPayload["persona"] }) {
  const [mode, setMode] = useState("By Replies");
  const rows = mode === "By Meetings" ? data.meetings : data.replies;
  const total = rows.reduce((s, r) => s + r.value, 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Panel title="Persona breakdown" info="Which personas your replies and meetings come from in the selected range."
      action={<Dropdown value={mode} options={["By Replies", "By Meetings"]} onChange={setMode} width={130} />}>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.persona} className="grid grid-cols-[minmax(0,118px)_minmax(0,1fr)_74px] items-center gap-3">
            <span className="text-[12.5px] text-slate-700 truncate">{r.persona}</span>
            <span className="h-3.5 rounded-full bg-slate-100 overflow-hidden">
              <span className="block h-full rounded-full" style={{ width: `${r.value ? Math.max(4, (r.value / max) * 100) : 0}%`, background: PERSONA_COLORS[i % PERSONA_COLORS.length] }} />
            </span>
            <span className="text-[12px] text-slate-600 text-right tabular-nums whitespace-nowrap">{Math.round((r.value / total) * 100)}% ({r.value})</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ChannelPerformance({ data }: { data: PerfPayload["channel"] }) {
  const total = data.email + data.linkedin + data.calls + data.others;
  const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const items = [
    { label: "Email", value: data.email, color: CHANNEL_COLORS.email, href: "/inbox" },
    { label: "LinkedIn", value: data.linkedin, color: CHANNEL_COLORS.linkedin, href: "/inbox?ch=linkedin" },
    { label: "Calls", value: data.calls, color: CHANNEL_COLORS.calls, href: "/dialer" },
    { label: "Others", value: data.others, color: CHANNEL_COLORS.others, href: "/inbox" },
  ];
  return (
    <Panel title="Channel performance">
      <div className="flex items-center gap-5 flex-wrap">
        <Donut size={140} thickness={18} center={total} sub="Total replies" segments={items.map((i) => ({ value: i.value, color: i.color }))} />
        <ul className="flex-1 min-w-[150px] space-y-2.5">
          {items.map((i) => (
            <li key={i.label}>
              <Link href={i.href} className="flex items-center gap-2.5 text-[13px] hover:bg-slate-50 rounded-md -mx-1 px-1 py-0.5">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: i.color }} />
                <span className="text-slate-700 flex-1">{i.label}</span>
                <span className="text-slate-700 tabular-nums">{i.value} ({share(i.value)}%)</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function MiniTable({ head, align, children }: { head: string[]; align: Array<"left" | "right" | "center">; children: ReactNode }) {
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px] min-w-[420px]">
        <thead>
          <tr className="border-b border-slate-200">
            {head.map((h, i) => (
              <th key={h} className={cx("px-2 pb-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap", align[i] === "right" ? "text-right" : align[i] === "center" ? "text-center" : "text-left")}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

function exportCsv(d: PerfPayload, compare: string) {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[][] = [];
  lines.push(["My performance", rangeLabel(d.range.from, d.range.to)]);
  lines.push([]);
  lines.push(["Metric", "Value", `Change ${compare}`, "Target"]);
  for (const k of d.kpis) lines.push([KPI_META[k.key].label, fmtValue(k.key, k.value), `${pctChange(k.value, k.prev)}%`, fmtValue(k.key, k.target)]);
  lines.push([]);
  lines.push(["Campaign", "Sent", "Reply %", "Meetings", "Pipeline"]);
  for (const c of d.campaigns) lines.push([c.name, String(c.sent), `${c.replyPct}%`, String(c.meetings), formatInrCompact(c.pipeline)]);
  lines.push([]);
  lines.push(["Template", "Reply %", "Used"]);
  for (const t of d.templates) lines.push([t.name, `${t.replyPct}%`, String(t.used)]);
  lines.push([]);
  lines.push(["Persona", "Replies", "Meetings"]);
  for (const p of d.persona.replies) lines.push([p.persona, String(p.value), String(d.persona.meetings.find((m) => m.persona === p.persona)?.value ?? 0)]);
  lines.push([]);
  lines.push(["Channel", "Replies"]);
  lines.push(["Email", String(d.channel.email)], ["LinkedIn", String(d.channel.linkedin)], ["Calls", String(d.channel.calls)], ["Others", String(d.channel.others)]);
  lines.push([]);
  lines.push(["Day", ...SERIES.map((s) => s.label)]);
  d.trend.days.forEach((day, i) => lines.push([day, ...SERIES.map((s) => String(d.trend[s.key][i] ?? 0))]));
  const csv = lines.map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `my-performance-${d.range.from}-to-${d.range.to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SdrPerformance() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [preset, setPreset] = useState<RangePreset>(START_PRESET);
  const [range, setRange] = useState<DateRange>(() => resolveRange(START_PRESET));
  const [trendN, setTrendN] = useState(30);
  const key = `${actor}|${range.from}|${range.to}|${trendN}`;
  const [result, setResult] = useState<{ key: string; data: PerfPayload | null; error: string }>(() => ({ key: "", data: null, error: "" }));

  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    const qs = new URLSearchParams({ actor, from: range.from, to: range.to, preset, trend: String(trendN) });
    fetch(`/api/sdr/performance?${qs.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 403 ? "You don't have access to this workspace." : "Couldn't load your performance. Try again.");
        return (await r.json()) as PerfPayload;
      })
      .then((j) => { CACHE.set(key, j); if (!cancelled) setResult({ key, data: j, error: "" }); })
      .catch((e: Error) => { if (!cancelled) setResult((prev) => ({ key, data: prev.data, error: e.message })); });
    return () => { cancelled = true; };
  }, [actor, key, range.from, range.to, preset, trendN]);

  const data = CACHE.get(key) || result.data;
  const loading = result.key !== key;
  const error = result.key === key ? result.error : "";

  const compare = comparisonLabel(range);
  const trendLabels = useMemo(() => (data?.trend.days || []).map((d) => dayKeyToDate(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })), [data]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const series = SERIES.filter((s) => !hidden.has(s.key)).map((s) => ({ name: s.label, color: s.color, values: data?.trend[s.key] || [] }));

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="min-w-0">
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">My performance</h1>
          <p className="text-[15px] text-slate-500 mt-1">Track your activity, see what&apos;s working and stay on pace for your goals.</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <RangePicker preset={preset} range={range} onChange={(n) => { setPreset(n.preset); setRange(n.range || resolveRange(n.preset)); }} />
          <button type="button" disabled={!data} onClick={() => data && exportCsv(data, compare)}
            className="inline-flex items-center gap-2 h-[42px] px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-50">
            <Download size={16} />Export report
          </button>
        </div>
      </div>

      {error && !data && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-[13.5px] text-rose-700">{error}</div>
      )}
      {error && data && <p className="mb-3 text-[12.5px] font-medium text-rose-600">{error} Showing the last loaded numbers.</p>}
      {!data && !error && <PageLoader label="Loading your performance…" />}

      {data && (
        <div className={cx("transition-opacity", loading && "opacity-70")}>
          <div className="grid grid-cols-2 @min-[700px]:grid-cols-3 @min-[1320px]:grid-cols-6 gap-4 mb-5">
            {data.kpis.map((k) => <KpiCard key={k.key} k={k} compare={compare} />)}
          </div>

          <div className="grid gap-5 @min-[1250px]:grid-cols-[minmax(0,2fr)_minmax(330px,0.82fr)] items-start">
            <div className="grid gap-5 @min-[900px]:grid-cols-2 min-w-0">
              <Panel title="Activity trend" info="Daily activity across your channels."
                action={<Dropdown value={TREND_OPTIONS.find((o) => o.n === trendN)?.label || "Last 30 days"} options={TREND_OPTIONS.map((o) => o.label)}
                  onChange={(v) => setTrendN(TREND_OPTIONS.find((o) => o.label === v)?.n || 30)} width={136} />}>
                <div className="flex items-center gap-4 flex-wrap text-[12.5px] text-slate-600 mb-3">
                  {SERIES.map((s) => (
                    <button key={s.key} type="button" onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; })}
                      className={cx("inline-flex items-center gap-1.5", hidden.has(s.key) && "opacity-40")}>
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} />{s.label}
                    </button>
                  ))}
                </div>
                {series.length > 0
                  ? <LineChart labels={trendLabels} series={series} height={270} showDots={trendLabels.length <= 31} />
                  : <div className="h-[270px] grid place-items-center text-[13px] text-slate-400">Select a series to display.</div>}
              </Panel>

              <Heatmap data={data.heatmap} live={data.live.heatmap} />

              <Panel title="Campaign performance" action={<Link href="/campaigns" className="text-[13px] font-semibold text-blue-600 hover:text-blue-700 mt-1">View all</Link>}>
                <MiniTable head={["Campaign", "Sent", "Reply %", "Meetings", "Pipeline"]} align={["left", "center", "center", "center", "center"]}>
                  {data.campaigns.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-2 py-2.5 max-w-[220px]"><Link href={c.href} className="block truncate text-slate-800 hover:text-[#8B2E3A]">{c.name}</Link></td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{c.sent.toLocaleString("en-US")}</td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{c.replyPct}%</td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{c.meetings}</td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{formatInrCompact(c.pipeline)}</td>
                    </tr>
                  ))}
                  {data.campaigns.length === 0 && <tr><td colSpan={5} className="px-2 py-6 text-center text-slate-400">No campaign activity in this range.</td></tr>}
                </MiniTable>
              </Panel>

              <Panel title="Top templates" action={<Link href="/templates" className="text-[13px] font-semibold text-blue-600 hover:text-blue-700 mt-1">View all</Link>}>
                <MiniTable head={["#", "Template name", "Reply %", "Used"]} align={["left", "left", "center", "center"]}>
                  {data.templates.map((t, i) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="px-2 py-2.5 w-8"><span className="inline-grid place-items-center w-6 h-6 rounded-md bg-slate-100 text-[11.5px] font-semibold text-slate-600">{i + 1}</span></td>
                      <td className="px-2 py-2.5 max-w-[220px]"><Link href={t.href} className="block truncate text-slate-800 hover:text-[#8B2E3A]">{t.name}</Link></td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{t.replyPct}%</td>
                      <td className="px-2 py-2.5 text-center tabular-nums text-slate-700">{t.used.toLocaleString("en-US")}</td>
                    </tr>
                  ))}
                  {data.templates.length === 0 && <tr><td colSpan={4} className="px-2 py-6 text-center text-slate-400">No template data yet.</td></tr>}
                </MiniTable>
              </Panel>
            </div>

            <div className="grid gap-5 @min-[900px]:grid-cols-2 @min-[1250px]:grid-cols-1 min-w-0">
              <div className="@min-[900px]:col-span-2 @min-[1250px]:col-span-1 min-w-0"><Insights items={data.insights} /></div>
              <PersonaBreakdown data={data.persona} />
              <ChannelPerformance data={data.channel} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
