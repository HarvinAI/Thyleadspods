"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Coins,
  Gauge,
  Megaphone,
  MessageSquareX,
  Phone,
  Quote,
  Radio,
  Target,
  TrendingUp,
  UserRound,
  Users,
  Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type {
  AeFeedback,
  AttentionItem,
  AttentionTone,
  CampaignHealth,
  Delta,
  FunnelStage,
  Kpi,
  ScheduleItem,
  SignalRow,
} from "@/lib/command-center";

/**
 * The panels the Command Center is made of.
 *
 * Kept together because they share one visual language — a white card, a soft icon tile,
 * a number and the change against the window before it — and splitting that language
 * across eight files is how two cards end up disagreeing about what "up" looks like.
 */

/** One card, one surface. Every panel opens with this so the page reads as one system. */
const CARD = "bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(16,24,40,0.04)]";

export function PanelHeading({
  title, sub, action,
}: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">{title}</h2>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/** "↑ 2 vs last week". Green for better, red for worse — and the two are not always up. */
export function DeltaTag({ delta, comparison }: { delta: Delta; comparison: string }) {
  if (!delta) return <span className="text-xs text-slate-400">no prior period</span>;
  if (delta.dir === "flat") return <span className="text-xs text-slate-400">unchanged {comparison}</span>;
  const good = delta.inverse ? delta.dir === "down" : delta.dir === "up";
  const suffix = delta.unit === "percent" ? "%" : delta.unit === "points" ? " pts" : "";
  return (
    <span className={`text-xs font-semibold ${good ? "text-emerald-600" : "text-rose-500"}`}>
      {delta.dir === "up" ? "↑" : "↓"} {delta.value.toLocaleString()}{suffix}{" "}
      <span className="font-normal text-slate-400">{comparison}</span>
    </span>
  );
}

/**
 * The shape of how a number got here.
 *
 * Deliberately unlabelled and unscaled: at this size it is not there to be read off, it is
 * there to say "steady", "spiky" or "fell off a cliff" before the eye reaches the delta.
 */
function Sparkline({ points, tone }: { points: number[]; tone: string }) {
  if (!points || points.length < 2 || points.every((p) => p === points[0])) return null;
  const w = 48;
  const h = 18;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = w / (points.length - 1);
  const coords = points.map((p, i) => [i * step, h - 2 - ((p - min) / span) * (h - 4)] as const);
  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${w} ${h} L0 ${h} Z`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={tone} aria-hidden>
      <path d={area} fill="currentColor" opacity="0.10" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const KPI_STYLE: Record<string, { icon: LucideIcon; bg: string; fg: string }> = {
  sdrs: { icon: Users, bg: "bg-indigo-50", fg: "text-indigo-500" },
  attainment: { icon: Target, bg: "bg-emerald-50", fg: "text-emerald-500" },
  booked: { icon: CalendarDays, bg: "bg-violet-50", fg: "text-violet-500" },
  held: { icon: Phone, bg: "bg-orange-50", fg: "text-orange-500" },
  qualified: { icon: CheckCircle2, bg: "bg-green-50", fg: "text-green-600" },
  pipeline: { icon: BarChart3, bg: "bg-rose-50", fg: "text-rose-500" },
};

export function KpiRow({ kpis, comparison }: { kpis: Kpi[]; comparison: string }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
      {kpis.map((k) => {
        const style = KPI_STYLE[k.key] || { icon: Gauge, bg: "bg-slate-100", fg: "text-slate-500" };
        const Icon = style.icon;
        return (
          <Link
            key={k.key}
            href={k.href}
            title={k.hint}
            className={`${CARD} group relative p-3.5 transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(16,24,40,0.08)] hover:border-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C94C1E]/30`}
          >
            <div className="flex items-start gap-2.5">
              <span className={`shrink-0 grid place-items-center w-9 h-9 rounded-xl ${style.bg}`}>
                <Icon size={17} className={style.fg} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[22px] leading-tight font-bold text-slate-900 tabular-nums tracking-tight">
                  {k.display}
                </span>
                {/* Wraps rather than truncates: "Goal Attainment" on a six-across row at
                    1440px does not fit on one line, and "Goal Attainm…" is not a label. */}
                <span className="block text-[12.5px] leading-snug text-slate-600 font-medium">
                  {k.label}
                  <ArrowUpRight
                    size={12}
                    className="inline ml-0.5 -mt-0.5 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity"
                  />
                </span>
              </span>
              {/* The trend sits up here, not under the delta: "↑ 226% vs last week" needs
                  the full width of the card, and sharing a row with it wrapped both. */}
              <span className="shrink-0 pt-1">
                <Sparkline points={k.spark} tone={style.fg} />
              </span>
            </div>
            <div className="mt-2.5 whitespace-nowrap overflow-hidden text-ellipsis">
              {k.delta
                ? <DeltaTag delta={k.delta} comparison={comparison} />
                : <span className="text-xs text-slate-400">{k.sub}</span>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

const TONE: Record<AttentionTone, { row: string; tile: string; icon: string; button: string }> = {
  rose: { row: "bg-rose-50/70 border-rose-100", tile: "bg-rose-100", icon: "text-rose-500", button: "text-rose-600 border-rose-200 hover:bg-rose-50" },
  amber: { row: "bg-amber-50/70 border-amber-100", tile: "bg-amber-100", icon: "text-amber-600", button: "text-amber-700 border-amber-200 hover:bg-amber-50" },
  blue: { row: "bg-blue-50/60 border-blue-100", tile: "bg-blue-100", icon: "text-blue-500", button: "text-blue-600 border-blue-200 hover:bg-blue-50" },
  emerald: { row: "bg-emerald-50/60 border-emerald-100", tile: "bg-emerald-100", icon: "text-emerald-600", button: "text-emerald-700 border-emerald-200 hover:bg-emerald-50" },
};

const ATTENTION_ICON: Record<AttentionItem["icon"], LucideIcon> = {
  person: UserRound,
  campaign: Megaphone,
  calendar: CalendarCheck,
  workload: Gauge,
  accounts: Building2,
};

export function AttentionPanel({ items, onAction }: { items: AttentionItem[]; onAction: (href: string) => void }) {
  return (
    <div className={`${CARD} p-5 flex flex-col`}>
      <div className="flex items-center gap-3 mb-4">
        <span className="grid place-items-center w-8 h-8 rounded-full bg-rose-500 text-white shadow-sm shadow-rose-200">
          <AlertTriangle size={16} />
        </span>
        <div>
          <h2 className="text-[17px] font-bold text-slate-900 tracking-tight">Needs Your Attention</h2>
          <p className="text-xs text-slate-400">
            {items.length > 0 ? `${items.length} thing${items.length === 1 ? "" : "s"} to decide on` : "Nothing outstanding"}
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-6 rounded-xl bg-emerald-50/60 border border-emerald-100">
          <BadgeCheck size={28} className="text-emerald-500 mb-2" />
          <p className="text-sm font-semibold text-slate-800">Nothing needs you right now</p>
          <p className="text-xs text-slate-500 mt-1">
            No quality drops, no SDR behind pace, every campaign holding up and every upcoming meeting owned.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((it) => {
            const tone = TONE[it.tone];
            const Icon = ATTENTION_ICON[it.icon];
            return (
              <div key={it.id} className={`flex items-start gap-3 p-3 rounded-xl border ${tone.row}`}>
                <span className={`shrink-0 grid place-items-center w-9 h-9 rounded-lg ${tone.tile}`}>
                  <Icon size={16} className={tone.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-slate-900 leading-snug">{it.title}</p>
                  <p className="text-xs text-slate-500 leading-snug mt-0.5">{it.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onAction(it.action.href)}
                  className={`shrink-0 self-center px-3 py-1.5 text-xs font-semibold bg-white border rounded-lg whitespace-nowrap transition-colors ${tone.button}`}
                >
                  {it.action.label}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const BAR_TONES = [
  "bg-blue-500",
  "bg-sky-400",
  "bg-violet-400",
  "bg-violet-300",
  "bg-rose-300",
  "bg-orange-300",
  "bg-amber-300",
];

export function TeamFunnel({
  stages, comparison, insight, control,
}: {
  stages: FunnelStage[];
  comparison: string;
  insight: { headline: string; detail: string; dir: "up" | "down" } | null;
  control: React.ReactNode;
}) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <div className={`${CARD} p-5 flex flex-col`}>
      <PanelHeading title="Team Funnel" sub="Where the period is being won and lost" action={control} />

      <div className="space-y-3">
        {stages.map((s, i) => {
          const width = Math.max(2, Math.round((s.value / max) * 100));
          return (
            <div key={s.key} className="flex items-center gap-2.5">
              <span className="w-[92px] shrink-0 text-[12.5px] leading-tight text-slate-600">{s.label}</span>
              {/* The count sits on the track rather than in a column of its own: in a
                  third-width panel a fixed number column leaves the bar too short to
                  read as a funnel at all. */}
              <div className="relative flex-1 min-w-0 h-7 rounded-md bg-slate-100/80">
                <div
                  className={`absolute inset-y-0 left-0 rounded-md ${BAR_TONES[i % BAR_TONES.length]}`}
                  style={{ width: `${width}%` }}
                />
                <span className="absolute inset-y-0 right-2 flex items-center text-[12.5px] font-semibold text-slate-800 tabular-nums">
                  {s.value.toLocaleString()}
                  {s.conversion !== null && <span className="font-normal text-slate-500">{" "}({s.conversion}%)</span>}
                </span>
              </div>
              <span className="w-[42px] shrink-0 text-right">
                {s.delta && s.delta.dir !== "flat" ? (
                  <span className={`text-xs font-semibold ${s.delta.dir === "up" ? "text-emerald-600" : "text-rose-500"}`}>
                    {s.delta.dir === "up" ? "↑" : "↓"}{s.delta.value.toLocaleString()}
                  </span>
                ) : (
                  <span className="text-xs text-slate-300">—</span>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {insight && (
        <div className={`mt-5 flex items-start gap-3 p-4 rounded-xl border ${insight.dir === "up" ? "bg-emerald-50/70 border-emerald-100" : "bg-amber-50/70 border-amber-100"}`}>
          <span className={`shrink-0 grid place-items-center w-9 h-9 rounded-lg ${insight.dir === "up" ? "bg-emerald-100" : "bg-amber-100"}`}>
            {insight.dir === "up"
              ? <TrendingUp size={16} className="text-emerald-600" />
              : <BarChart3 size={16} className="text-amber-600" />}
          </span>
          <div className="min-w-0">
            <p className={`text-sm font-semibold ${insight.dir === "up" ? "text-emerald-700" : "text-amber-800"}`}>
              {insight.headline}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">{insight.detail}</p>
          </div>
        </div>
      )}
      <p className="mt-3 text-[11px] text-slate-400">Change shown {comparison}.</p>
    </div>
  );
}

const SCHEDULE_STYLE: Record<ScheduleItem["kind"], { icon: LucideIcon; bg: string; fg: string }> = {
  meeting: { icon: Users, bg: "bg-indigo-50", fg: "text-indigo-500" },
  event: { icon: Video, bg: "bg-violet-50", fg: "text-violet-500" },
  followup: { icon: CalendarCheck, bg: "bg-orange-50", fg: "text-orange-500" },
};

export function SchedulePanel({ items, note }: { items: ScheduleItem[]; note: string }) {
  return (
    <div className={`${CARD} p-5`}>
      <PanelHeading
        title="Today's Schedule"
        sub={items.length > 0 ? note : undefined}
        action={
          <Link href="/master-meetings" className="text-sm font-medium text-blue-600 hover:text-blue-700 shrink-0">
            View Calendar
          </Link>
        }
      />

      {items.length === 0 ? (
        <div className="py-8 text-center">
          <CalendarDays size={24} className="mx-auto text-slate-300 mb-2" />
          <p className="text-sm text-slate-500">{note}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((it) => {
            const style = SCHEDULE_STYLE[it.kind];
            const Icon = style.icon;
            return (
              <div key={it.id} className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[11px] font-semibold text-slate-500 tabular-nums">{it.time}</span>
                <Link
                  href={it.href}
                  className="flex-1 min-w-0 flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/60 transition-colors"
                >
                  <span className={`shrink-0 grid place-items-center w-8 h-8 rounded-lg ${style.bg}`}>
                    <Icon size={15} className={style.fg} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-800 truncate">{it.title}</span>
                    <span className="block text-xs text-slate-500 truncate">{it.sub}</span>
                  </span>
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const SIGNAL_ICON: Record<string, { icon: LucideIcon; fg: string }> = {
  funding: { icon: Coins, fg: "text-amber-500" },
  hiring: { icon: Briefcase, fg: "text-blue-500" },
  expansion: { icon: ArrowUpRight, fg: "text-violet-500" },
};

export function SignalsPanel({ highIntent, rows, window: days }: { highIntent: number; rows: SignalRow[]; window: number }) {
  return (
    <div className={`${CARD} p-5`}>
      <PanelHeading
        title="Live Signals"
        action={
          <Link href="/master-accounts" className="text-sm font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 shrink-0">
            View Signals <ArrowRight size={13} />
          </Link>
        }
      />

      <div className="rounded-xl bg-emerald-50/60 border border-emerald-100 p-4">
        <div className="flex items-center gap-3">
          <span className="grid place-items-center w-10 h-10 rounded-full bg-white border border-emerald-100">
            <Radio size={17} className="text-emerald-500" />
          </span>
          <div>
            <p className="text-base font-bold text-slate-900">
              {highIntent.toLocaleString()} high-intent account{highIntent === 1 ? "" : "s"}
            </p>
            <p className="text-[11px] text-slate-500">Buying signals in the last {days} days</p>
          </div>
        </div>

        {rows.length > 0 && (
          <div className="mt-3.5 space-y-2.5 pl-1">
            {rows.map((r) => {
              const style = SIGNAL_ICON[r.key] || { icon: Radio, fg: "text-slate-400" };
              const Icon = style.icon;
              return (
                <div key={r.key} className="flex items-center gap-3">
                  <Icon size={16} className={style.fg} />
                  <span className="text-sm text-slate-700">
                    <span className="font-semibold text-slate-900">{r.count}</span> {r.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {highIntent === 0 && (
          <p className="mt-3 text-xs text-slate-500">
            No fresh funding, hiring or expansion news on the accounts in your book.
          </p>
        )}
      </div>
    </div>
  );
}

const CAMPAIGN_STATUS: Record<CampaignHealth["status"], { dot: string; pill: string; label: string }> = {
  critical: { dot: "bg-rose-500", pill: "bg-rose-50 text-rose-600 border-rose-200", label: "Needs fixing" },
  warning: { dot: "bg-amber-400", pill: "bg-amber-50 text-amber-700 border-amber-200", label: "Watch" },
  healthy: { dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Healthy" },
};

function Metric({ value, label, tone = "text-slate-800" }: { value: string; label: string; tone?: string }) {
  return (
    <div className="text-right">
      <p className={`text-[13.5px] font-semibold tabular-nums ${tone}`}>{value}</p>
      <p className="text-[10px] uppercase tracking-wider text-slate-400">{label}</p>
    </div>
  );
}

/**
 * Which campaign is letting the team down, and why.
 *
 * "Underperforming" on its own sends the head of sales off to work out what changed, which
 * is the job this screen exists to do — so every row carries the reasons that earned its
 * status, phrased as the thing to go and fix.
 */
export function CampaignPanel({ campaigns, note }: { campaigns: CampaignHealth[]; note: string }) {
  return (
    <div className={`${CARD} p-5`}>
      <PanelHeading
        title="Campaign Performance"
        sub={note}
        action={
          <Link href="/campaigns" className="text-sm font-medium text-blue-600 hover:text-blue-700 shrink-0">
            All campaigns
          </Link>
        }
      />

      {campaigns.length === 0 ? (
        <div className="py-10 text-center">
          <Megaphone size={24} className="mx-auto text-slate-300 mb-2" />
          <p className="text-sm text-slate-500">No campaign data for this period yet.</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {campaigns.map((c) => {
            const status = CAMPAIGN_STATUS[c.status];
            return (
              <Link key={c.id} href={c.href} className="block py-3.5 first:pt-0 group">
                <div className="flex items-start gap-3">
                  <span className={`shrink-0 mt-1.5 w-2 h-2 rounded-full ${status.dot}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[13.5px] font-semibold text-slate-900 group-hover:text-[#C94C1E] transition-colors">
                        {c.name}
                      </p>
                      <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${status.pill}`}>
                        {status.label}
                      </span>
                    </div>
                    {c.owner && <p className="text-xs text-slate-400 mt-0.5">{c.owner}</p>}
                  </div>
                  {/* With nothing sent inside the range the windowed numbers are all
                      zero, which says less than nothing — so the row falls back to the
                      campaign's lifetime figures and says that is what they are. */}
                  <div className="shrink-0 flex items-start gap-5">
                    <Metric
                      value={(c.windowed ? c.sent : c.lifetimeSent).toLocaleString()}
                      label={c.windowed ? "sent" : "sent · all time"}
                    />
                    <Metric
                      value={`${c.windowed ? c.replyRate : c.lifetimeReplyRate}%`}
                      label={c.windowed ? "reply" : "reply · all time"}
                      tone={(c.windowed ? c.replyRate : c.lifetimeReplyRate) >= 5 ? "text-emerald-600" : "text-rose-500"}
                    />
                    <Metric
                      value={`${c.bounceRate}%`}
                      label="bounce · all time"
                      tone={c.bounceRate >= 3 ? "text-rose-500" : "text-slate-800"}
                    />
                  </div>
                </div>

                {c.reasons.length > 0 ? (
                  <div className="mt-2 ml-5 flex flex-wrap gap-1.5">
                    {c.reasons.map((r) => (
                      <span
                        key={r}
                        className={`px-2 py-1 text-[11px] rounded-md border ${c.status === "critical" ? "bg-rose-50/70 text-rose-700 border-rose-100" : "bg-amber-50/70 text-amber-800 border-amber-100"}`}
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 ml-5 text-[11px] text-emerald-600">
                    Holding up — nothing in this campaign is trending the wrong way.
                  </p>
                )}
              </Link>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-[11px] text-slate-400">
        Sends and replies are counted in the selected range unless marked all-time; bounce rates are always lifetime totals.
      </p>
    </div>
  );
}

/** What the AEs sent back — the other half of "meetings booked". */
export function AeFeedbackPanel({ ae }: { ae: AeFeedback }) {
  return (
    <div className={`${CARD} p-5`}>
      <PanelHeading
        title="AE Feedback"
        sub="Meetings handed over that came back negative"
        action={
          <Link href="/master-meetings" className="text-sm font-medium text-blue-600 hover:text-blue-700 shrink-0">
            View all
          </Link>
        }
      />

      <div className="flex items-center gap-4 p-4 rounded-xl bg-rose-50/60 border border-rose-100">
        <span className="shrink-0 grid place-items-center w-11 h-11 rounded-xl bg-white border border-rose-100">
          <MessageSquareX size={19} className="text-rose-500" />
        </span>
        <div className="min-w-0">
          <p className="text-2xl font-bold text-slate-900 tabular-nums leading-tight">{ae.rejected}</p>
          <p className="text-[12.5px] text-slate-600 font-medium">
            rejected by AEs
            {ae.rejected > 0 && <span className="text-slate-400"> · {ae.rate}% of handovers</span>}
          </p>
        </div>
      </div>

      {ae.topReason && (
        <div className="mt-3 flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-100">
          <Quote size={14} className="shrink-0 mt-0.5 text-slate-300" />
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Top reason</p>
            <p className="text-[12.5px] text-slate-700 leading-snug mt-0.5">{ae.topReason}</p>
          </div>
        </div>
      )}

      {ae.items.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {ae.items.map((it) => (
            <Link
              key={it.id}
              href={it.href}
              className="block px-3 py-2 rounded-lg border border-slate-200/70 hover:border-slate-300 hover:bg-slate-50/60 transition-colors"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] font-medium text-slate-800 truncate">{it.company}</p>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">{it.date}</span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {[it.sdr && `booked by ${it.sdr}`, it.ae && `worked by ${it.ae}`].filter(Boolean).join(" · ")}
              </p>
            </Link>
          ))}
        </div>
      )}

      {ae.rejected === 0 && (
        <p className="mt-3 text-xs text-slate-500">
          Nothing the team handed over was turned down in this period.
        </p>
      )}

      <p className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-400">
        {ae.selfDisqualified} closed out before an AE saw them · {ae.noShows} no-show{ae.noShows === 1 ? "" : "s"}
      </p>
    </div>
  );
}
