"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Building2, CalendarDays, CalendarRange, CheckCircle2, ChevronRight, Clock,
  Gauge, Megaphone, Minus, RefreshCw, Target, Users, Video,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { cx } from "@/components/enterprise/head/kit";
import { greetingFor, type AttentionItem, type CommandCenterPayload, type Delta, type FunnelStage, type ScheduleItem } from "@/lib/enterprise/command-center";
import { useCcData } from "@/components/enterprise/head/cc/shared";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

const C = {
  amber: "#C94C1E",
  amberSoft: "#F6E3D7",
  ink: "#1A1714",
  inkSoft: "#4A433C",
  muted: "#8A7E70",
  beige: "#F6F1E8",
  beigeDeep: "#EFE6D8",
  line: "#E6DBCB",
};

const KPI_HREF: Record<string, string> = {
  sdrs: "/team",
  attainment: "/command-center/goal-attainment",
  booked: "/command-center/meetings-booked",
  held: "/meetings",
  qualified: "/command-center/ae-acceptance",
  pipeline: "/command-center/goal-attainment",
  replies: "/inbox",
};

function Panel({ title, sub, action, children, className }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("bg-white rounded-xl border flex flex-col min-w-0", className)} style={{ borderColor: C.line }}>
      <header className="flex items-start justify-between gap-3 px-5 py-4 border-b" style={{ borderColor: C.line }}>
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold leading-tight" style={{ color: C.ink }}>{title}</h2>
          {sub && <p className="text-[12.5px] mt-0.5" style={{ color: C.muted }}>{sub}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className="px-5 py-4 flex-1 min-h-0">{children}</div>
    </section>
  );
}

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="inline-flex items-center gap-1 text-[12.5px] font-semibold hover:underline" style={{ color: C.amber }}>{children}<ArrowRight size={13} /></Link>;
}

function DeltaTag({ d, comparison }: { d: Delta; comparison?: string }) {
  if (!d) return <span className="text-[12px]" style={{ color: C.muted }}>No prior period</span>;
  const good = d.dir === "flat" ? null : (d.dir === "up") !== !!d.inverse;
  const Icon = d.dir === "up" ? ArrowUpRight : d.dir === "down" ? ArrowDownRight : Minus;
  const unit = d.unit === "count" ? "" : d.unit === "points" ? " pts" : "%";
  const style = good === null ? { background: C.beigeDeep, color: C.inkSoft } : good ? { background: C.ink, color: "#fff" } : { background: C.amberSoft, color: C.amber };
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] min-w-0">
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-semibold tabular-nums shrink-0" style={style}><Icon size={12} />{Math.abs(d.value)}{unit}</span>
      {comparison && <span className="truncate" style={{ color: C.muted }}>{comparison}</span>}
    </span>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2 || values.every((v) => v === 0)) return <div className="h-7 mt-3" />;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${26 - (v / max) * 22}`).join(" ");
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="w-full h-7 mt-3" aria-hidden>
      <polyline points={`0,28 ${pts} 100,28`} fill={C.amberSoft} stroke="none" opacity={0.7} />
      <polyline points={pts} fill="none" stroke={C.amber} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function KpiStrip({ kpis, comparison }: { kpis: CommandCenterPayload["kpis"]; comparison: string }) {
  return (
    <section className="bg-white rounded-xl border grid grid-cols-2 @min-[760px]:grid-cols-3 @min-[1200px]:grid-cols-6 overflow-hidden" style={{ borderColor: C.line }}>
      {kpis.map((k) => {
        const href = KPI_HREF[k.key] || k.href;
        const body = (
          <div className="h-full px-5 py-4 transition-colors hover:bg-[#FBF8F3] group">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] truncate" style={{ color: C.muted }}>{k.label}</p>
              {href && <ChevronRight size={14} className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" style={{ color: C.amber }} />}
            </div>
            <p className="mt-2 text-[28px] leading-none font-semibold tracking-tight tabular-nums" style={{ color: C.ink }}>{k.display}</p>
            <p className="mt-1.5 text-[12px] truncate" style={{ color: C.muted }} title={k.hint}>{k.sub || k.hint}</p>
            <div className="mt-2"><DeltaTag d={k.delta} comparison={comparison} /></div>
            <Spark values={k.spark || []} />
          </div>
        );
        return (
          <div key={k.key} className="min-w-0 border-r border-b -mr-px -mb-px" style={{ borderColor: C.line }}>
            {href ? <Link href={href} title={k.hint} className="block h-full">{body}</Link> : body}
          </div>
        );
      })}
    </section>
  );
}

function Funnel({ stages, comparison, insight }: { stages: FunnelStage[]; comparison: string; insight: CommandCenterPayload["insight"] }) {
  const top = Math.max(...stages.map((s) => s.value), 0);
  const empty = top === 0;
  return (
    <Panel title="Team funnel" sub="From accounts worked to qualified meetings in this period">
      {empty && <p className="mb-4 rounded-lg px-4 py-3 text-[12.5px]" style={{ background: C.beige, color: C.inkSoft }}>Nothing has moved through the funnel in this period yet.</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="text-left text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: C.muted }}>
              <th className="pb-2 w-[150px]">Stage</th><th className="pb-2" /><th className="pb-2 w-[80px] text-right">Count</th><th className="pb-2 w-[90px] text-right">Conversion</th><th className="pb-2 w-[110px] text-right">Change</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s, i) => {
              const width = empty ? 0 : Math.max(s.value > 0 ? 3 : 0, (s.value / top) * 100);
              const shade = Math.max(0.35, 1 - i * 0.11);
              return (
                <tr key={s.key} className="border-t" style={{ borderColor: C.line }}>
                  <td className="py-2.5 pr-3 text-[13px] font-medium" style={{ color: C.ink }}>{s.label}</td>
                  <td className="py-2.5 pr-4">
                    <div className="h-2.5 rounded-full overflow-hidden" style={{ background: C.beige }}>
                      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${width}%`, background: C.amber, opacity: shade }} />
                    </div>
                  </td>
                  <td className="py-2.5 text-right text-[15px] font-semibold tabular-nums" style={{ color: C.ink }}>{s.value.toLocaleString()}</td>
                  <td className="py-2.5 text-right text-[12.5px] tabular-nums" style={{ color: C.inkSoft }}>{i > 0 && s.conversion !== null ? `${s.conversion}%` : "—"}</td>
                  <td className="py-2.5 text-right"><DeltaTag d={s.delta} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 rounded-lg px-4 py-3 border-l-[3px]" style={{ background: C.beige, borderColor: C.amber }}>
        <p className="text-[12.5px] leading-snug" style={{ color: C.inkSoft }}>
          {insight ? <><b style={{ color: C.ink }}>{insight.headline}</b> {insight.detail}</> : `Changes are compared ${comparison}.`}
        </p>
      </div>
    </Panel>
  );
}

const ATTENTION_ICON: Record<AttentionItem["icon"], LucideIcon> = { person: Users, campaign: Megaphone, calendar: CalendarDays, workload: Gauge, accounts: Building2 };

function Attention({ items, onAction }: { items: AttentionItem[]; onAction: (href: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <Panel title="Needs your attention" sub={items.length ? `${items.length} item${items.length === 1 ? "" : "s"} to review` : "Nothing outstanding"}
      action={items.length ? <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full text-[12px] font-semibold text-white" style={{ background: C.amber }}>{items.length}</span> : undefined}>
      {items.length === 0 ? (
        <div className="min-h-[180px] grid place-items-center text-center px-6 rounded-lg" style={{ background: C.beige }}>
          <div>
            <CheckCircle2 size={24} className="mx-auto" style={{ color: C.ink }} />
            <p className="mt-2 text-[14px] font-semibold" style={{ color: C.ink }}>All clear</p>
            <p className="text-[12.5px] mt-0.5" style={{ color: C.muted }}>No SDR behind pace, no campaign slipping, every meeting has an owner.</p>
          </div>
        </div>
      ) : (
        <ul className="-my-1">
          {shown.map((it) => {
            const Icon = ATTENTION_ICON[it.icon] || Gauge;
            const urgent = it.tone === "rose" || it.tone === "amber";
            return (
              <li key={it.id} className="py-3 border-t first:border-t-0" style={{ borderColor: C.line }}>
                <div className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0" style={urgent ? { background: C.amberSoft, color: C.amber } : { background: C.beige, color: C.ink }}><Icon size={15} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold" style={{ color: C.ink }}>{it.title}</p>
                    <p className="text-[12.5px] mt-0.5 leading-snug" style={{ color: C.muted }}>{it.detail}</p>
                    {it.facts && it.facts.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {it.facts.map((f) => <span key={f} className="px-1.5 py-0.5 rounded text-[11.5px] font-medium" style={{ background: C.beige, color: C.inkSoft }}>{f}</span>)}
                      </div>
                    )}
                    <button type="button" onClick={() => onAction(it.action.href)} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold hover:underline" style={{ color: C.amber }}>
                      {it.action.label}<ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
          {items.length > 4 && (
            <li className="pt-3 border-t" style={{ borderColor: C.line }}>
              <button type="button" onClick={() => setAll((v) => !v)} className="text-[12.5px] font-semibold hover:underline" style={{ color: C.ink }}>
                {all ? "Show fewer" : `Show ${items.length - 4} more`}
              </button>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}

const SCHEDULE_LOOK: Record<ScheduleItem["kind"], { icon: LucideIcon; label: string }> = {
  meeting: { icon: Video, label: "Meeting" },
  event: { icon: CalendarRange, label: "Calendar" },
  followup: { icon: Clock, label: "Follow-up" },
};

function Schedule({ items, note, className }: { items: ScheduleItem[]; note: string; className?: string }) {
  return (
    <Panel className={className} title="Today's schedule" sub="Team meetings and your calendar" action={<TextLink href="/meetings">All meetings</TextLink>}>
      {items.length === 0 ? (
        <p className="py-8 text-center text-[13px]" style={{ color: C.muted }}>{note || "Nothing scheduled for today."}</p>
      ) : (
        <ol className="-my-1">
          {items.map((it) => {
            const look = SCHEDULE_LOOK[it.kind] || SCHEDULE_LOOK.event;
            const Icon = look.icon;
            const row = (
              <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-3 py-2.5 items-center rounded-md hover:bg-[#FBF8F3] -mx-2 px-2">
                <span className="text-[12.5px] font-semibold tabular-nums" style={{ color: it.kind === "meeting" ? C.amber : C.inkSoft }}>{it.time}</span>
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon size={15} className="shrink-0" style={{ color: C.muted }} />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium truncate" style={{ color: C.ink }}>{it.title}</p>
                    <p className="text-[11.5px] truncate" style={{ color: C.muted }}>{it.sub || look.label}</p>
                  </div>
                </div>
              </div>
            );
            return <li key={it.id} className="border-t first:border-t-0" style={{ borderColor: C.line }}>{it.href ? <Link href={it.href}>{row}</Link> : row}</li>;
          })}
        </ol>
      )}
      {items.length > 0 && note && <p className="mt-3 text-[11.5px]" style={{ color: C.muted }}>{note}</p>}
    </Panel>
  );
}

function Signals({ highIntent, rows, window }: CommandCenterPayload["signals"]) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <Panel title="Live signals" sub={`Buying signals on your accounts, last ${window} days`} action={<TextLink href="/signals">View signals</TextLink>}>
      <div className="flex items-baseline gap-2">
        <span className="text-[30px] font-semibold tabular-nums leading-none" style={{ color: C.ink }}>{highIntent}</span>
        <span className="text-[13px]" style={{ color: C.muted }}>high-intent account{highIntent === 1 ? "" : "s"}</span>
      </div>
      {rows.length === 0 || rows.every((r) => r.count === 0) ? (
        <p className="mt-3 text-[12.5px]" style={{ color: C.muted }}>No fresh funding, hiring or expansion news on your accounts yet.</p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {rows.map((r) => (
            <li key={r.key} className="grid grid-cols-[110px_minmax(0,1fr)_32px] items-center gap-3">
              <span className="text-[12.5px] truncate" style={{ color: C.inkSoft }}>{r.label}</span>
              <span className="h-2 rounded-full overflow-hidden" style={{ background: C.beige }}><span className="block h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, background: C.amber }} /></span>
              <span className="text-right text-[12.5px] font-semibold tabular-nums" style={{ color: C.ink }}>{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const REPORTS: Array<{ label: string; sub: string; href: string; icon: LucideIcon }> = [
  { label: "Goal attainment", sub: "Pace vs target by SDR", href: "/command-center/goal-attainment", icon: Target },
  { label: "Meetings booked", sub: "Trend, sources and campaigns", href: "/command-center/meetings-booked", icon: CalendarDays },
  { label: "AE acceptance", sub: "Qualified vs rejected meetings", href: "/command-center/ae-acceptance", icon: CheckCircle2 },
  { label: "Team", sub: "Health, coaching and targets", href: "/team", icon: Users },
  { label: "Data Building", sub: "Target Profiles, builds and recommendations", href: "/data-building", icon: Building2 },
];

function Reports({ className }: { className?: string }) {
  return (
    <Panel className={className} title="Reports" sub="The detail behind these numbers">
      <ul className="-my-1">
        {REPORTS.map((q) => {
          const Icon = q.icon;
          return (
            <li key={q.href} className="border-t first:border-t-0" style={{ borderColor: C.line }}>
              <Link href={q.href} className="flex items-center gap-3 py-2.5 -mx-2 px-2 rounded-md hover:bg-[#FBF8F3]">
                <Icon size={16} className="shrink-0" style={{ color: C.inkSoft }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium" style={{ color: C.ink }}>{q.label}</span>
                  <span className="block text-[11.5px] truncate" style={{ color: C.muted }}>{q.sub}</span>
                </span>
                <ChevronRight size={15} className="shrink-0" style={{ color: C.muted }} />
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function ErrorBox({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4 rounded-xl border bg-white" style={{ borderColor: C.amber }}>
      <p className="text-[13.5px]" style={{ color: C.ink }}>{error}</p>
      <button type="button" onClick={onRetry} className="h-9 px-3.5 rounded-lg text-[12.5px] font-semibold text-white" style={{ background: C.ink }}>Try again</button>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-5" aria-busy>
      <div className="h-[150px] rounded-xl border bg-white animate-pulse" style={{ borderColor: C.line }} />
      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-5">
        <div className="h-[340px] rounded-xl border bg-white animate-pulse" style={{ borderColor: C.line }} />
        <div className="h-[340px] rounded-xl border bg-white animate-pulse" style={{ borderColor: C.line }} />
      </div>
    </div>
  );
}

export default function HeadCommandCenter() {
  const { user } = useAuth();
  const router = useRouter();
  const { preset, range, setRange } = useHeadRange();
  const { data, error, reload } = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const firstName = (user?.name || "").split(/\s+/)[0] || data?.person.firstName || "there";
  const updated = data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-5">
        <div className="pb-5 border-b" style={{ borderColor: C.line }}>
        <div className="flex items-center justify-between gap-4">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: C.amber }}>{data?.company ? `${data.company} · ` : ""}Command Center</p>
          <HeadCorner />
        </div>
        <div className="flex items-end justify-between gap-6 flex-wrap">
          <div className="min-w-0">
            <h1 className="mt-0.5 text-[28px] leading-tight font-semibold tracking-tight" style={{ color: C.ink }}>{greetingFor()}, {firstName}</h1>
            <p className="text-[14px] mt-1" style={{ color: C.muted }}>{today}{data?.range.label ? ` · Showing ${data.range.label}` : ""}</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {data && (
              <button type="button" onClick={() => void reload()} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border bg-white text-[12.5px] font-medium hover:bg-[#FBF8F3]" style={{ borderColor: C.line, color: C.inkSoft }}>
                <RefreshCw size={13} />Updated {updated}
              </button>
            )}
            <RangePicker preset={preset} range={range} onChange={setRange} compact />
          </div>
        </div>
        </div>

        {error && <ErrorBox error={error} onRetry={() => void reload()} />}
        {!data && !error && <Skeleton />}

        {data && (
          <>
            <KpiStrip kpis={data.kpis} comparison={data.range.comparison} />

            <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-5">
              <div className="flex flex-col gap-5 min-w-0">
                <Funnel stages={data.funnel} comparison={data.range.comparison} insight={data.insight} />
                <Schedule items={data.schedule} note={data.scheduleNote} className="flex-1" />
              </div>
              <div className="flex flex-col gap-5 min-w-0">
                <Attention items={data.attention} onAction={(href) => router.push(href)} />
                <Signals highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} />
                <Reports className="flex-1" />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
