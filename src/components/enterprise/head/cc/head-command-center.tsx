"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronRight, RefreshCw } from "lucide-react";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { cx } from "@/components/enterprise/head/kit";
import type { AttentionItem, CommandCenterPayload, Delta, FunnelStage, ScheduleItem } from "@/lib/enterprise/command-center";
import { useCcData } from "@/components/enterprise/head/cc/shared";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

const BOX = "bg-white border border-slate-200 rounded-lg min-w-0";

const KPI_HREF: Record<string, string> = {
  sdrs: "/team",
  attainment: "/command-center/goal-attainment",
  booked: "/command-center/meetings-booked",
  held: "/meetings",
  qualified: "/command-center/ae-acceptance",
  pipeline: "/command-center/goal-attainment",
  replies: "/inbox",
};

function Section({ title, meta, action, children, className, flush }: {
  title: string; meta?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={cx(BOX, "flex flex-col", className)}>
      <header className="flex items-center justify-between gap-3 h-12 px-5 border-b border-slate-200">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h2>
          {meta && <span className="text-[12.5px] text-slate-500 truncate">{meta}</span>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cx("flex-1 min-h-0", !flush && "px-5 py-4")}>{children}</div>
    </section>
  );
}

function HeaderLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="text-[12.5px] font-medium text-slate-600 hover:text-slate-900">{children}</Link>;
}

function deltaTone(d: NonNullable<Delta>): "good" | "bad" | "flat" {
  if (d.dir === "flat" || d.value === 0) return "flat";
  return (d.dir === "up") !== !!d.inverse ? "good" : "bad";
}

function DeltaText({ d, suffix }: { d: Delta; suffix?: string }) {
  if (!d) return <span className="text-[12px] text-slate-400">No prior data</span>;
  const tone = deltaTone(d);
  const unit = d.unit === "count" ? "" : d.unit === "points" ? " pts" : "%";
  const Icon = d.dir === "up" ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] whitespace-nowrap min-w-0">
      <span className={cx("inline-flex items-center gap-0.5 font-medium tabular-nums shrink-0",
        tone === "good" ? "text-emerald-600" : tone === "bad" ? "text-rose-600" : "text-slate-500")}>
        {tone !== "flat" && <Icon size={11} strokeWidth={2.5} />}
        {tone === "flat" ? "No change" : `${Math.abs(d.value)}${unit}`}
      </span>
      {suffix && <span className="text-slate-500 truncate">{suffix}</span>}
    </span>
  );
}

function Trend({ values }: { values: number[] }) {
  if (values.length < 2 || values.every((v) => v === 0)) return <div className="h-6" />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${22 - ((v - min) / span) * 18}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="w-full h-6 text-slate-400" aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.25} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Metrics({ kpis, comparison }: { kpis: CommandCenterPayload["kpis"]; comparison: string }) {
  return (
    <section className={cx(BOX, "grid grid-cols-2 @min-[760px]:grid-cols-3 @min-[1200px]:grid-cols-6 overflow-hidden")}>
      {kpis.map((k) => {
        const href = KPI_HREF[k.key] || k.href;
        const body = (
          <div className="h-full px-5 pt-4 pb-3 flex flex-col gap-2">
            <p className="text-[12.5px] text-slate-500 truncate" title={k.hint}>{k.label}</p>
            <p className="text-[26px] leading-none font-semibold text-slate-900 tabular-nums tracking-tight">{k.display}</p>
            <div className="min-h-[18px] flex items-center min-w-0">
              <DeltaText d={k.delta} suffix={comparison} />
            </div>
            <p className="text-[11.5px] text-slate-400 truncate min-h-[16px]" title={k.hint}>{k.sub}</p>
            <div className="mt-auto"><Trend values={k.spark || []} /></div>
          </div>
        );
        return (
          <div key={k.key} className="min-w-0 border-r border-b border-slate-200 -mr-px -mb-px">
            {href ? <Link href={href} title={k.hint} className="block h-full hover:bg-slate-50 transition-colors">{body}</Link> : body}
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
    <Section title="Pipeline funnel" meta="Accounts worked to qualified meetings" flush>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-slate-500">
              <th className="font-medium px-5 h-9 w-[180px]">Stage</th>
              <th className="font-medium px-3 h-9">Volume</th>
              <th className="font-medium px-3 h-9 w-[90px] text-right">Count</th>
              <th className="font-medium px-3 h-9 w-[120px] text-right">Step conversion</th>
              <th className="font-medium px-5 h-9 w-[130px] text-right">vs previous</th>
            </tr>
          </thead>
          <tbody>
            {stages.map((s, i) => {
              const width = empty ? 0 : Math.max(s.value > 0 ? 1.5 : 0, (s.value / top) * 100);
              return (
                <tr key={s.key} className="border-t border-slate-100">
                  <td className="px-5 h-11 text-slate-800">{s.label}</td>
                  <td className="px-3 h-11">
                    <div className="h-1.5 rounded-sm bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-sm bg-[#C94C1E] transition-[width] duration-500" style={{ width: `${width}%` }} />
                    </div>
                  </td>
                  <td className="px-3 h-11 text-right font-semibold text-slate-900 tabular-nums">{s.value.toLocaleString()}</td>
                  <td className="px-3 h-11 text-right text-slate-600 tabular-nums">{i > 0 && s.conversion !== null ? `${s.conversion}%` : <span className="text-slate-300">—</span>}</td>
                  <td className="px-5 h-11 text-right"><DeltaText d={s.delta} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3 border-t border-slate-200 text-[12.5px] text-slate-600 leading-relaxed">
        {empty
          ? "Nothing has moved through the funnel in this period yet."
          : insight
            ? <><span className="font-medium text-slate-900">{insight.headline}.</span> {insight.detail}</>
            : `Changes are compared ${comparison}.`}
      </div>
    </Section>
  );
}

const SEVERITY_DOT: Record<AttentionItem["tone"], string> = {
  rose: "bg-rose-500",
  amber: "bg-amber-500",
  blue: "bg-sky-500",
  emerald: "bg-emerald-500",
};

function Attention({ items, onAction }: { items: AttentionItem[]; onAction: (href: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <Section title="Needs attention" meta={items.length ? `${items.length} open` : undefined} flush>
      {items.length === 0 ? (
        <p className="px-5 py-8 text-[13px] text-slate-500">Nothing needs your attention. Every SDR is on pace and every meeting has an owner.</p>
      ) : (
        <ul>
          {shown.map((it) => (
            <li key={it.id} className="border-t border-slate-100 first:border-t-0">
              <button type="button" onClick={() => onAction(it.action.href)} className="w-full text-left flex items-start gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors group">
                <span className={cx("mt-[7px] w-1.5 h-1.5 rounded-full shrink-0", SEVERITY_DOT[it.tone] || "bg-slate-400")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-slate-900">{it.title}</span>
                  <span className="block mt-0.5 text-[12.5px] text-slate-500 leading-snug">{it.detail}</span>
                  {it.facts && it.facts.length > 0 && (
                    <span className="block mt-1 text-[12px] text-slate-500 tabular-nums">{it.facts.join("  ·  ")}</span>
                  )}
                  <span className="block mt-1.5 text-[12.5px] font-medium text-[#C94C1E] group-hover:underline">{it.action.label}</span>
                </span>
              </button>
            </li>
          ))}
          {items.length > 4 && (
            <li className="border-t border-slate-100">
              <button type="button" onClick={() => setAll((v) => !v)} className="w-full h-10 px-5 text-left text-[12.5px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50">
                {all ? "Show fewer" : `Show ${items.length - 4} more`}
              </button>
            </li>
          )}
        </ul>
      )}
    </Section>
  );
}

const SCHEDULE_KIND: Record<ScheduleItem["kind"], string> = { meeting: "Meeting", event: "Calendar", followup: "Follow-up" };

function Schedule({ items, note }: { items: ScheduleItem[]; note: string }) {
  return (
    <Section title="Today" meta={items.length ? `${items.length} scheduled` : undefined} action={<HeaderLink href="/meetings">All meetings</HeaderLink>} flush>
      {items.length === 0 ? (
        <p className="px-5 py-8 text-[13px] text-slate-500">{note || "Nothing scheduled for today."}</p>
      ) : (
        <table className="w-full text-[13px] table-fixed">
          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-t border-slate-100 first:border-t-0">
                <td className="pl-5 pr-3 py-3 w-[100px] align-top text-slate-900 font-medium tabular-nums whitespace-nowrap">{it.time}</td>
                <td className="px-3 py-3">
                  <div className="text-slate-900 truncate">{it.href ? <Link href={it.href} className="hover:underline">{it.title}</Link> : it.title}</div>
                  {it.sub && <div className="text-[12px] text-slate-500 truncate">{it.sub}</div>}
                </td>
                <td className="pl-3 pr-5 py-3 w-[100px] align-top text-right text-[12px] text-slate-500 whitespace-nowrap">{SCHEDULE_KIND[it.kind] || "Calendar"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

function sentence(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function Signals({ highIntent, rows, window }: CommandCenterPayload["signals"]) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  const none = rows.length === 0 || rows.every((r) => r.count === 0);
  return (
    <Section title="Account signals" meta={`Last ${window} days`} action={<HeaderLink href="/signals">View all</HeaderLink>}>
      <div className="flex items-baseline gap-2">
        <span className="text-[26px] font-semibold text-slate-900 tabular-nums leading-none tracking-tight">{highIntent}</span>
        <span className="text-[12.5px] text-slate-500">high-intent account{highIntent === 1 ? "" : "s"}</span>
      </div>
      {none ? (
        <p className="mt-3 text-[12.5px] text-slate-500">No new funding, hiring or expansion news on your accounts yet.</p>
      ) : (
        <table className="mt-4 w-full text-[12.5px]">
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-1.5 pr-3 w-[130px] text-slate-600 whitespace-nowrap">{sentence(r.label)}</td>
                <td className="py-1.5">
                  <div className="h-1.5 rounded-sm bg-slate-100 overflow-hidden"><div className="h-full rounded-sm bg-slate-500" style={{ width: `${(r.count / max) * 100}%` }} /></div>
                </td>
                <td className="py-1.5 pl-3 w-[40px] text-right font-medium text-slate-900 tabular-nums">{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

const REPORTS: Array<{ label: string; sub: string; href: string }> = [
  { label: "Goal attainment", sub: "Pace against target by SDR", href: "/command-center/goal-attainment" },
  { label: "Meetings booked", sub: "Trend, sources and campaigns", href: "/command-center/meetings-booked" },
  { label: "AE acceptance", sub: "Qualified and rejected meetings", href: "/command-center/ae-acceptance" },
  { label: "Team", sub: "Health, coaching and targets", href: "/team" },
];

function Reports() {
  return (
    <Section title="Reports" flush>
      <ul>
        {REPORTS.map((r) => (
          <li key={r.href} className="border-t border-slate-100 first:border-t-0">
            <Link href={r.href} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50 transition-colors">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-slate-900">{r.label}</span>
                <span className="block text-[12px] text-slate-500 truncate">{r.sub}</span>
              </span>
              <ChevronRight size={15} className="shrink-0 text-slate-400" />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ErrorBox({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className={cx(BOX, "flex items-center justify-between gap-4 px-5 py-3.5")}>
      <p className="text-[13px] text-slate-700">{error}</p>
      <button type="button" onClick={onRetry} className="h-8 px-3 rounded-md border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">Try again</button>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy>
      <div className={cx(BOX, "h-[148px] skln")} />
      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4">
        <div className={cx(BOX, "h-[380px] skln")} />
        <div className={cx(BOX, "h-[380px] skln")} />
      </div>
    </div>
  );
}

export default function HeadCommandCenter() {
  const router = useRouter();
  const { preset, range, setRange } = useHeadRange();
  const { data, error, reload } = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const updated = data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap pb-2">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-tight font-semibold text-slate-900 tracking-tight">Command Center</h1>
            <p className="text-[13px] text-slate-500 mt-1">
              {data?.company ? `${data.company} · ` : ""}{data?.range.label || "Loading period"}{data?.range.comparison ? ` · ${data.range.comparison}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {data && (
              <button type="button" onClick={() => void reload()} title="Refresh" className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12.5px] text-slate-500 hover:text-slate-900 hover:bg-slate-100">
                <RefreshCw size={13} />Updated {updated}
              </button>
            )}
            <RangePicker preset={preset} range={range} onChange={setRange} compact />
            <HeadCorner />
          </div>
        </div>

        {error && <ErrorBox error={error} onRetry={() => void reload()} />}
        {!data && !error && <Skeleton />}

        {data && (
          <>
            <Metrics kpis={data.kpis} comparison={data.range.comparison} />
            <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4 items-start">
              <div className="flex flex-col gap-4 min-w-0">
                <Funnel stages={data.funnel} comparison={data.range.comparison} insight={data.insight} />
                <Schedule items={data.schedule} note={data.scheduleNote} />
              </div>
              <div className="flex flex-col gap-4 min-w-0">
                <Attention items={data.attention} onAction={(href) => router.push(href)} />
                <Signals highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} />
                <Reports />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
