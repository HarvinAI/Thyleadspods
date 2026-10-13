"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import { AttentionPanel, SchedulePanel, SignalsPanel, TeamFunnel } from "@/components/enterprise/command-center/command-center-panels";
import { greetingFor, quoteForDay, type CommandCenterPayload } from "@/lib/enterprise/command-center";
import { ApiKpiTile, ErrorBox, KpiSkeleton, useCcData } from "@/components/enterprise/head/cc/shared";

const KPI_HREF: Record<string, string> = {
  sdrs: "/team",
  attainment: "/command-center/goal-attainment",
  booked: "/command-center/meetings-booked",
  held: "/meetings",
  qualified: "/command-center/ae-acceptance",
  pipeline: "/command-center/goal-attainment",
};

export default function HeadCommandCenter() {
  const { user } = useAuth();
  const router = useRouter();
  const { preset, range, setRange } = useHeadRange();
  const { data, error, reload } = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const firstName = data?.person.firstName || (user?.name || "").split(/\s+/)[0] || "there";
  const when = preset === "this-week" ? "this week" : preset === "this-month" ? "this month" : `from ${data?.range.label || ""}`;

  return (
    <div className="px-8 pt-5 pb-5 max-w-[1680px] flex flex-col gap-4 xl:h-full xl:min-h-[640px]">
      <div className="flex items-start justify-between gap-8 flex-wrap shrink-0">
        <div>
          <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight">
            {greetingFor()}, {firstName}! <span aria-hidden>👋</span>
          </h1>
          <p className="text-[14.5px] text-slate-500 mt-1">Here&apos;s what&apos;s happening with your SDR team {when}.</p>
        </div>
        <p className="max-w-md text-right text-[15px] italic text-slate-500 leading-relaxed pt-1">“{quoteForDay()}”</p>
      </div>

      {error && <ErrorBox error={error} onRetry={() => void reload()} />}
      {!data && !error && <KpiSkeleton n={6} />}

      {data && (
        <>
          <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-6 gap-4 shrink-0">
            {data.kpis.map((k) => (
              <ApiKpiTile key={k.key} k={k} comparison={data.range.comparison} href={KPI_HREF[k.key]} />
            ))}
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[1.45fr_1.45fr_1fr] gap-5 xl:flex-1 xl:min-h-0">
            <AttentionPanel items={data.attention} onAction={(href) => router.push(href)} />
            <TeamFunnel
              stages={data.funnel}
              comparison={data.range.comparison}
              insight={data.insight}
              control={<RangePicker preset={preset} range={range} onChange={setRange} compact />}
            />
            <div className="flex flex-col gap-5 xl:min-h-0">
              <div className="xl:flex-1 xl:min-h-0"><SchedulePanel items={data.schedule} note={data.scheduleNote} calendarHref="/meetings" /></div>
              <div className="shrink-0">
                <SignalsPanel highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} signalsHref="/signals" />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
