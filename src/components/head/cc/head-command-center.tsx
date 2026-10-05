"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useHeadRange } from "@/components/head/head-shell";
import { Page } from "@/components/head/kit";
import { RangePicker } from "@/components/command-center/command-center-topbar";
import { AttentionPanel, SchedulePanel, SignalsPanel, TeamFunnel } from "@/components/command-center/command-center-panels";
import { greetingFor, quoteForDay, type CommandCenterPayload } from "@/lib/command-center";
import { ApiKpiTile, ErrorBox, KpiSkeleton, useCcData } from "@/components/head/cc/shared";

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
    <Page>
      <div className="flex items-start justify-between gap-8 flex-wrap mb-5">
        <div>
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">
            {greetingFor()}, {firstName}! <span aria-hidden>👋</span>
          </h1>
          <p className="text-[15px] text-slate-500 mt-1.5">Here&apos;s what&apos;s happening with your SDR team {when}.</p>
        </div>
        <p className="max-w-md text-right text-[15px] italic text-slate-500 leading-relaxed pt-1">“{quoteForDay()}”</p>
      </div>

      {error && <ErrorBox error={error} onRetry={() => void reload()} />}
      {!data && !error && <KpiSkeleton n={6} />}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 mb-5">
            {data.kpis.map((k) => (
              <ApiKpiTile key={k.key} k={k} comparison={data.range.comparison} href={KPI_HREF[k.key]} />
            ))}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
            <AttentionPanel items={data.attention} onAction={(href) => router.push(href)} />
            <TeamFunnel
              stages={data.funnel}
              comparison={data.range.comparison}
              insight={data.insight}
              control={<RangePicker preset={preset} range={range} onChange={setRange} compact />}
            />
            <div className="flex flex-col gap-5">
              <div className="flex-1"><SchedulePanel items={data.schedule} note={data.scheduleNote} calendarHref="/meetings" /></div>
              <div className="flex-1">
                <SignalsPanel highIntent={data.signals.highIntent} rows={data.signals.rows} window={data.signals.window} signalsHref="/signals" />
              </div>
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
