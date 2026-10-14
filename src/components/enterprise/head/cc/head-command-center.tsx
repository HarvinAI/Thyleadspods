"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarDays, CalendarRange, Check, CheckCircle2,
  ChevronRight, Clock, Gauge, Lightbulb, Megaphone, MessageSquareReply, Minus, Phone, Radio, RefreshCw, Target, TrendingUp, Users, Video,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { TONE, cx, type Tone } from "@/components/enterprise/head/kit";
import { greetingFor, quoteForDay, type AttentionItem, type CommandCenterPayload, type Delta, type FunnelStage, type ScheduleItem } from "@/lib/enterprise/command-center";
import { ErrorBox, KpiSkeleton, useCcData } from "@/components/enterprise/head/cc/shared";

const KPI_HREF: Record<string, string> = {
  sdrs: "/team",
  attainment: "/command-center/goal-attainment",
  booked: "/command-center/meetings-booked",
  held: "/meetings",
  qualified: "/command-center/ae-acceptance",
  pipeline: "/command-center/goal-attainment",
  replies: "/inbox",
};

const KPI_LOOK: Record<string, { icon: LucideIcon; tone: Tone }> = {
  sdrs: { icon: Users, tone: "blue" },
  attainment: { icon: Target, tone: "green" },
  booked: { icon: CalendarDays, tone: "purple" },
  held: { icon: Phone, tone: "orange" },
  qualified: { icon: Check, tone: "teal" },
  pipeline: { icon: BarChart3, tone: "pink" },
  replies: { icon: MessageSquareReply, tone: "sky" },
};

const FUNNEL_COLORS = ["#3B82F6", "#0EA5E9", "#8B5CF6", "#A855F7", "#F43F5E", "#F59E0B", "#10B981"];

function Card({ title, sub, icon: Icon, tone = "slate", action, children, className }: {
  title: string; sub?: string; icon?: LucideIcon; tone?: Tone; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cx("bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col min-w-0", className)}>
      <header className="flex items-start gap-3 px-5 pt-4 pb-3">
        {Icon && <span className={cx("w-9 h-9 rounded-xl grid place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}><Icon size={17} /></span>}
        <div className="min-w-0 flex-1">
          <h2 className="text-[15.5px] font-bold text-slate-900 leading-tight">{title}</h2>
          {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className="px-5 pb-5 flex-1 min-h-0">{children}</div>
    </section>
  );
}

function DeltaPill({ d, comparison }: { d: Delta; comparison: string }) {
  if (!d) return <span className="text-[12px] text-slate-400">No comparison yet</span>;
  const good = d.dir === "flat" ? null : (d.dir === "up") !== !!d.inverse;
  const Icon = d.dir === "up" ? ArrowUpRight : d.dir === "down" ? ArrowDownRight : Minus;
  const unit = d.unit === "count" ? "" : d.unit === "points" ? " pts" : "%";
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px]">
      <span className={cx("inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-semibold",
        good === null ? "bg-slate-100 text-slate-500" : good ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600")}>
        <Icon size={12} />{Math.abs(d.value)}{unit}
      </span>
      <span className="text-slate-400 truncate">{comparison}</span>
    </span>
  );
}

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-8 mt-2" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function KpiCard({ k, comparison }: { k: CommandCenterPayload["kpis"][number]; comparison: string }) {
  const look = KPI_LOOK[k.key] || { icon: Gauge, tone: "slate" as Tone };
  const Icon = look.icon;
  const href = KPI_HREF[k.key] || k.href;
  const body = (
    <div className="h-full bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 flex flex-col hover:border-slate-300 hover:shadow-md transition-all group">
      <div className="flex items-center gap-2.5">
        <span className={cx("w-9 h-9 rounded-xl grid place-items-center shrink-0", TONE[look.tone].bg, TONE[look.tone].fg)}><Icon size={17} /></span>
        <span className="text-[13px] font-semibold text-slate-600 leading-tight flex-1 min-w-0">{k.label}</span>
        {href && <ChevronRight size={15} className="text-slate-300 group-hover:text-slate-500 shrink-0" />}
      </div>
      <p className="mt-3 text-[28px] leading-none font-bold text-slate-900 tracking-tight tabular-nums">{k.display}</p>
      <p className="mt-1.5 text-[12px] text-slate-500 truncate" title={k.hint}>{k.sub || k.hint}</p>
      <div className="mt-2"><DeltaPill d={k.delta} comparison={comparison} /></div>
      <Spark values={k.spark || []} color={TONE[look.tone].solid} />
    </div>
  );
  return href ? <Link href={href} title={k.hint} className="block h-full">{body}</Link> : body;
}

function Funnel({ stages, comparison, insight, control }: {
  stages: FunnelStage[]; comparison: string; insight: CommandCenterPayload["insight"]; control: React.ReactNode;
}) {
  const top = Math.max(...stages.map((s) => s.value), 0);
  const empty = top === 0;
  return (
    <Card title="Team Funnel" sub="How this period's work moves from accounts to qualified meetings" icon={TrendingUp} tone="blue" action={control}>
      {empty && (
        <div className="mb-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-3 text-[12.5px] text-slate-600">
          Nothing has moved through the funnel in this period yet. Numbers fill in as your SDRs add accounts, reach out and book meetings.
        </div>
      )}
      <ol className="space-y-2.5">
        {stages.map((s, i) => {
          const width = empty ? 0 : Math.max(s.value > 0 ? 6 : 0, (s.value / top) * 100);
          const color = FUNNEL_COLORS[i % FUNNEL_COLORS.length];
          return (
            <li key={s.key} className="grid grid-cols-[140px_minmax(0,1fr)_64px_128px] items-center gap-3">
              <span className="text-[13px] font-medium text-slate-700 truncate">{s.label}</span>
              <span className="h-8 rounded-lg bg-slate-100 overflow-hidden relative">
                <span className="absolute inset-y-0 left-0 rounded-lg transition-[width] duration-500" style={{ width: `${width}%`, background: color }} />
                {i > 0 && s.conversion !== null && (
                  <span className={cx("absolute inset-y-0 right-2 grid place-items-center text-[11px] font-semibold", width > 80 ? "text-white" : "text-slate-500")}>
                    {s.conversion}% of previous
                  </span>
                )}
              </span>
              <span className="text-right text-[18px] font-bold text-slate-900 tabular-nums">{s.value.toLocaleString()}</span>
              <span className="text-right"><DeltaPill d={s.delta} comparison="" /></span>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-100 px-3.5 py-2.5">
        <Lightbulb size={15} className="text-amber-500 mt-0.5 shrink-0" />
        <p className="text-[12.5px] text-slate-600 leading-snug">
          {insight ? <><b className="text-slate-800">{insight.headline}</b> {insight.detail}</> : `Changes are shown ${comparison}.`}
        </p>
      </div>
    </Card>
  );
}

const ATTENTION_ICON: Record<AttentionItem["icon"], LucideIcon> = {
  person: Users, campaign: Megaphone, calendar: CalendarDays, workload: Gauge, accounts: Building2,
};
const ATTENTION_TONE: Record<AttentionItem["tone"], Tone> = { rose: "red", amber: "amber", blue: "blue", emerald: "green" };

function Attention({ items, onAction }: { items: AttentionItem[]; onAction: (href: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 3);
  return (
    <Card title="Needs Your Attention" sub={items.length ? `${items.length} thing${items.length === 1 ? "" : "s"} to decide on` : "Nothing outstanding"} icon={AlertTriangle} tone={items.length ? "red" : "green"}>
      {items.length === 0 ? (
        <div className="h-full min-h-[180px] rounded-xl bg-emerald-50/50 border border-emerald-100 grid place-items-center text-center px-6">
          <div>
            <CheckCircle2 size={26} className="mx-auto text-emerald-500" />
            <p className="mt-2 text-[14px] font-semibold text-slate-800">All clear</p>
            <p className="text-[12.5px] text-slate-500 mt-0.5">No SDR behind pace, no campaign slipping and every upcoming meeting has an owner.</p>
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {shown.map((it) => {
            const Icon = ATTENTION_ICON[it.icon] || AlertTriangle;
            const tone = ATTENTION_TONE[it.tone] || "slate";
            return (
              <li key={it.id} className={cx("rounded-xl border p-3.5", TONE[tone].ring, "bg-white")}>
                <div className="flex items-start gap-3">
                  <span className={cx("w-8 h-8 rounded-lg grid place-items-center shrink-0", TONE[tone].bg, TONE[tone].fg)}><Icon size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-slate-900">{it.title}</p>
                    <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug">{it.detail}</p>
                    {it.facts && it.facts.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {it.facts.map((f) => <span key={f} className={cx("px-2 py-0.5 rounded-md text-[11.5px] font-medium", TONE[tone].bg, TONE[tone].fg)}>{f}</span>)}
                      </div>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => onAction(it.action.href)}
                  className="mt-3 w-full h-8 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5">
                  {it.action.label}<ArrowRight size={13} />
                </button>
              </li>
            );
          })}
          {items.length > 3 && (
            <li>
              <button type="button" onClick={() => setAll((v) => !v)} className="w-full text-center text-[12.5px] font-semibold text-[#C94C1E] hover:underline">
                {all ? "Show fewer" : `Show ${items.length - 3} more`}
              </button>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

const SCHEDULE_LOOK: Record<ScheduleItem["kind"], { icon: LucideIcon; tone: Tone; label: string }> = {
  meeting: { icon: Video, tone: "purple", label: "Meeting" },
  event: { icon: CalendarRange, tone: "blue", label: "Calendar" },
  followup: { icon: Clock, tone: "amber", label: "Follow-up" },
};

function Schedule({ items, note }: { items: ScheduleItem[]; note: string }) {
  return (
    <Card title="Today's Schedule" sub="Team meetings and your calendar" icon={CalendarDays} tone="purple"
      action={<Link href="/meetings" className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline">All meetings</Link>}>
      {items.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-slate-500">{note || "Nothing scheduled for today."}</p>
      ) : (
        <ol className="relative border-l border-slate-200 ml-[66px] space-y-3">
          {items.map((it) => {
            const look = SCHEDULE_LOOK[it.kind] || SCHEDULE_LOOK.event;
            const Icon = look.icon;
            const row = (
              <div className="relative pl-4">
                <span className="absolute -left-[74px] top-2 w-[60px] text-right text-[12px] font-semibold text-slate-500 tabular-nums">{it.time}</span>
                <span className={cx("absolute -left-[5px] top-3 w-2.5 h-2.5 rounded-full border-2 border-white", TONE[look.tone].bg)} style={{ background: TONE[look.tone].solid }} />
                <div className="rounded-xl border border-slate-200 px-3 py-2.5 flex items-center gap-2.5 hover:bg-slate-50">
                  <span className={cx("w-7 h-7 rounded-lg grid place-items-center shrink-0", TONE[look.tone].bg, TONE[look.tone].fg)}><Icon size={14} /></span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-slate-900 truncate">{it.title}</p>
                    <p className="text-[11.5px] text-slate-500 truncate">{it.sub || look.label}</p>
                  </div>
                </div>
              </div>
            );
            return <li key={it.id}>{it.href ? <Link href={it.href}>{row}</Link> : row}</li>;
          })}
        </ol>
      )}
      {items.length > 0 && note && <p className="mt-3 text-[11.5px] text-slate-400">{note}</p>}
    </Card>
  );
}

function Signals({ highIntent, rows, window }: CommandCenterPayload["signals"]) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <Card title="Live Signals" sub={`Buying signals on your accounts · last ${window} days`} icon={Radio} tone="green"
      action={<Link href="/signals" className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline">View signals</Link>}>
      <div className="flex items-baseline gap-2">
        <span className="text-[30px] font-bold text-slate-900 tabular-nums leading-none">{highIntent}</span>
        <span className="text-[13px] text-slate-500">high-intent account{highIntent === 1 ? "" : "s"}</span>
      </div>
      {rows.length === 0 || rows.every((r) => r.count === 0) ? (
        <p className="mt-3 text-[12.5px] text-slate-500">No fresh funding, hiring or expansion news on the accounts in your book yet.</p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[110px_minmax(0,1fr)_32px] items-center gap-2.5">
              <span className="text-[12.5px] text-slate-600 truncate">{r.label}</span>
              <span className="h-2 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(r.count / max) * 100}%` }} /></span>
              <span className="text-right text-[12.5px] font-semibold text-slate-800 tabular-nums">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const QUICK: Array<{ label: string; sub: string; href: string; icon: LucideIcon; tone: Tone }> = [
  { label: "Goal attainment", sub: "Pace vs target by SDR", href: "/command-center/goal-attainment", icon: Target, tone: "green" },
  { label: "Meetings booked", sub: "Trend, sources and campaigns", href: "/command-center/meetings-booked", icon: CalendarDays, tone: "purple" },
  { label: "AE acceptance", sub: "Qualified vs rejected meetings", href: "/command-center/ae-acceptance", icon: CheckCircle2, tone: "teal" },
  { label: "Team", sub: "Health, coaching and targets", href: "/team", icon: Users, tone: "blue" },
  { label: "Database Building", sub: "Accounts and leads", href: "/accounts", icon: Building2, tone: "orange" },
];

function QuickLinks() {
  return (
    <Card title="Go deeper" sub="Detailed reports behind these numbers" icon={BarChart3} tone="orange">
      <ul className="space-y-1.5">
        {QUICK.map((q) => {
          const Icon = q.icon;
          return (
            <li key={q.href}>
              <Link href={q.href} className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-slate-50 group">
                <span className={cx("w-8 h-8 rounded-lg grid place-items-center shrink-0", TONE[q.tone].bg, TONE[q.tone].fg)}><Icon size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-800">{q.label}</span>
                  <span className="block text-[11.5px] text-slate-500 truncate">{q.sub}</span>
                </span>
                <ChevronRight size={15} className="text-slate-300 group-hover:text-slate-500" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default function HeadCommandCenter() {
  const { user } = useAuth();
  const router = useRouter();
  const { preset, range, setRange } = useHeadRange();
  const { data, error, reload } = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const firstName = data?.person.firstName || (user?.name || "").split(/\s+/)[0] || "there";
  const when = preset === "this-week" ? "this week" : preset === "this-month" ? "this month" : `from ${data?.range.label || ""}`;
  const updated = data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";

  return (
    <div className="px-8 pt-5 pb-10 max-w-[1680px] space-y-5">
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div className="min-w-0">
          {data?.company && <p className="text-[11px] font-semibold text-[#C94C1E] tracking-[0.12em] uppercase mb-1">{data.company} · Command Center</p>}
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">
            {greetingFor()}, {firstName}! <span aria-hidden>👋</span>
          </h1>
          <p className="text-[14.5px] text-slate-500 mt-1">Here&apos;s what&apos;s happening with your SDR team {when}{data?.range.label ? ` · ${data.range.label}` : ""}.</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <p className="max-w-md text-right text-[14px] italic text-slate-500 leading-relaxed">“{quoteForDay()}”</p>
          {data && (
            <button type="button" onClick={() => void reload()} className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-slate-800">
              <RefreshCw size={12} />Updated {updated}
            </button>
          )}
        </div>
      </div>

      {error && <ErrorBox error={error} onRetry={() => void reload()} />}
      {!data && !error && <KpiSkeleton n={6} />}

      {data && (
        <>
          <div className="grid grid-cols-2 @min-[700px]:grid-cols-3 @min-[1180px]:grid-cols-6 gap-4">
            {data.kpis.map((k) => <KpiCard key={k.key} k={k} comparison={data.range.comparison} />)}
          </div>

          <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-5 items-start">
            <Funnel stages={data.funnel} comparison={data.range.comparison} insight={data.insight}
              control={<RangePicker preset={preset} range={range} onChange={setRange} compact />} />
            <Attention items={data.attention} onAction={(href) => router.push(href)} />
          </div>

          <div className="grid grid-cols-1 @min-[760px]:grid-cols-2 @min-[1180px]:grid-cols-3 gap-5 items-start">
            <Schedule items={data.schedule} note={data.scheduleNote} />
            <Signals highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} />
            <QuickLinks />
          </div>
        </>
      )}
    </div>
  );
}
