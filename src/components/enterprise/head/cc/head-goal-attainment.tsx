"use client";

import { Award, BarChart3, CalendarDays, Lightbulb, Rocket, Target, UserRoundX } from "lucide-react";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import { RangePicker } from "@/components/enterprise/command-center/command-center-topbar";
import {
  Avatar, BarChart, Button, Card, ChartLegend, ExportButton, HBars, HealthBadge, Kpi, Page, PageHeader, SelectPill, Table, Td, ViewLink, cx, pctTone,
} from "@/components/enterprise/head/kit";
import type { CommandCenterPayload, MeetingsBookedPayload } from "@/lib/enterprise/command-center";
import { BEHIND_REASONS, CAMPAIGN_TARGETS, GOAL_INSIGHTS, GOAL_SDRS, GOAL_TREND } from "@/lib/enterprise/head-demo-cc";
import { CcEmpty, ErrorBox, KpiSkeleton, deltaProps, downloadCsv, useCcData } from "@/components/enterprise/head/cc/shared";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";

type Row = { name: string; target: number; achieved: number; pct: number; forecast: number; pipeline: string; health: "On Track" | "Watch" | "At Risk" };

function healthFor(p: number): Row["health"] {
  return p >= 100 ? "On Track" : p >= 85 ? "Watch" : "At Risk";
}

export default function HeadGoalAttainment() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const { preset, range, setRange } = useHeadRange();
  const cc = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const mb = useCcData<MeetingsBookedPayload>("/api/command-center/meetings-booked", preset, range);
  const data = cc.data;
  const book = mb.data;

  const rows: Row[] = (book?.bySdr || []).map((s) => {
    const d = demo ? GOAL_SDRS[s.name] : undefined;
    return {
      name: s.name, target: s.target, achieved: s.booked, pct: s.toTarget,
      forecast: d?.forecast ?? (demo ? Math.round(s.toTarget * 1.07) : s.toTarget),
      pipeline: d ? `₹${d.pipelineL}L` : "—",
      health: d?.health ?? healthFor(s.toTarget),
    };
  });
  const onTarget = rows.filter((r) => r.pct >= 100).length;
  const atRisk = rows.filter((r) => r.health === "At Risk").length;
  const kAttain = data?.kpis.find((k) => k.key === "attainment");
  const kPipe = data?.kpis.find((k) => k.key === "pipeline");
  const kBooked = book?.kpis.find((k) => k.key === "booked");
  const kTarget = book?.kpis.find((k) => k.key === "target");
  const comparison = data?.range.comparison || "";
  const behind = rows.filter((r) => r.target > 0 && r.pct < 100);
  const liveHeadline = rows.length === 0
    ? "No SDR targets to track yet."
    : behind.length === 0 ? "Every SDR with a target is on pace." : `${behind.length} of ${rows.length} SDRs are behind target.`;
  const liveItems = rows.length === 0
    ? ["Add SDRs and set monthly targets in Team Settings to track attainment."]
    : [
      ...(onTarget ? [`${onTarget} SDR${onTarget === 1 ? " has" : "s have"} hit target.`] : []),
      ...(atRisk ? [`${atRisk} SDR${atRisk === 1 ? " is" : "s are"} below 85% of target.`] : []),
      ...rows.filter((r) => !r.target).slice(0, 1).map(() => "Some SDRs have no target set — set one in Team Settings."),
    ];

  function exportCsv() {
    const out: Array<Array<string | number>> = [["SDR", "Target Meetings", "Achieved", "Attainment %", "Forecast", "Pipeline Created", "Health"]];
    for (const r of rows) out.push([r.name, r.target, r.achieved, `${r.pct}%`, `${r.forecast}%`, r.pipeline, r.health]);
    downloadCsv(`goal-attainment-${range.from}-to-${range.to}.csv`, out);
  }

  const error = cc.error || mb.error;
  return (
    <Page>
      <PageHeader
        icon={Rocket}
        tone="blue"
        title="Goal Attainment"
        subtitle="Track team progress against targets and understand what's driving the gap."
        breadcrumb={[{ label: "Command Center", href: "/" }, { label: "Goal Attainment" }]}
        right={<><RangePicker preset={preset} range={range} onChange={setRange} /><ExportButton onClick={exportCsv} /></>}
      />

      {error && <ErrorBox error={error} onRetry={() => { void cc.reload(); void mb.reload(); }} />}
      {(!data || !book) && !error && <KpiSkeleton n={5} />}

      {data && book && (
        <>
          <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-5 gap-4 mb-5">
            <Kpi icon={Target} tone="green" value={kAttain?.display || "—"} label="Team Goal Attainment" delta={kAttain ? deltaProps(kAttain.delta, comparison) : undefined} sub={kAttain?.sub} />
            <Kpi icon={BarChart3} tone="purple" value={kPipe?.display || "—"} label="Pipeline Contribution" delta={kPipe ? deltaProps(kPipe.delta, comparison) : undefined} sub={kPipe?.sub} />
            <Kpi icon={CalendarDays} tone="blue" value={`${kBooked?.display || 0} / ${kTarget?.display || 0}`} label="Meetings Booked" sub={kBooked?.sub} />
            <Kpi icon={Award} tone="green" value={`${onTarget} / ${rows.length}`} label="SDRs on Target" />
            <Kpi icon={UserRoundX} tone="red" value={atRisk} label="SDRs at Risk" />
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5 mb-5">
            <Card
              className="@min-[1060px]:col-span-2"
              title={<span className="text-[18px]">Attainment Trend</span>}
              action={<div className="flex items-center gap-5"><ChartLegend items={[
                { label: "Target", color: "#DBEAFE", kind: "square" },
                { label: "Actual", color: "#3B82F6", kind: "square" },
                { label: "Forecast", color: "#64748B", kind: "dash" },
              ]} /><SelectPill options={["Monthly", "Weekly"]} value="Monthly" width={120} /></div>}
            >
              {!demo ? <CcEmpty title="No trend yet" text="Monthly attainment appears once your team has targets and booked meetings over time." /> : <BarChart
                labels={GOAL_TREND.labels}
                series={[
                  { name: "Target", color: "#DBEAFE", values: GOAL_TREND.target },
                  { name: "Actual", color: "#3B82F6", values: GOAL_TREND.actual },
                ]}
                valueLabels={false}
                line={{ color: "#64748B", values: GOAL_TREND.forecast, max: 125, unit: "%", dashed: true }}
                max={125}
                unit="%"
                height={300}
              />}
            </Card>
            <section className="rounded-2xl border border-blue-100 bg-blue-50/40 p-5">
              <h3 className="text-[16px] font-bold text-slate-900 flex items-center gap-2 mb-3"><Lightbulb size={20} className="text-blue-600" />AI Insights</h3>
              <p className="text-[16px] font-bold text-slate-900 leading-snug mb-4">{demo ? GOAL_INSIGHTS.headline : liveHeadline}</p>
              <ul className="space-y-3">
                {(demo ? [...GOAL_INSIGHTS.items] : liveItems).map((t) => (
                  <li key={t} className="flex items-start gap-3 text-[14px] text-slate-700 leading-snug">
                    <span className="mt-1 w-3.5 h-3.5 rounded-full border-[3px] border-blue-600 shrink-0" />{t}
                  </li>
                ))}
              </ul>
              <Button className="w-full mt-5 !text-blue-600 !border-blue-200" href="/team">View Detailed Analysis</Button>
            </section>
          </div>

          <Card title={<span className="text-[18px]">SDR Goal Attainment</span>} action={<ViewLink href="/team">View Team</ViewLink>} className="mb-5">
            <Table head={["SDR", "Target Meetings", "Achieved", "Attainment %", "Forecast", "Pipeline Created", "Health"]}>
              {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-[13px] text-slate-400">No SDRs with targets in this range.</td></tr>}
              {rows.map((r) => (
                <tr key={r.name}>
                  <Td><span className="inline-flex items-center gap-2.5"><Avatar name={r.name} size={26} />{r.name}</span></Td>
                  <Td className="text-center">{r.target}</Td>
                  <Td className={cx("text-center font-semibold", pctTone(r.pct))}>{r.achieved}</Td>
                  <Td className={cx("text-center font-semibold", pctTone(r.pct))}>{r.pct}%</Td>
                  <Td className={cx("text-center font-semibold", pctTone(r.forecast))}>{r.forecast}%</Td>
                  <Td className="text-center">{r.pipeline}</Td>
                  <Td className="text-center"><HealthBadge status={r.health} /></Td>
                </tr>
              ))}
            </Table>
          </Card>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5">
            <Card title="Why We Are Behind Target">
              {demo
                ? <HBars labelWidth={170} valueWidth={44} rows={BEHIND_REASONS.map((r) => ({ label: r.label, value: r.pct, max: 40, display: `${r.pct}%`, color: r.color }))} />
                : <CcEmpty title="No reasons recorded" text="Reasons appear once AEs give feedback on rejected meetings." />}
            </Card>
            <Card title="Target Progress by Campaign">
              <Table head={["Campaign", "Target", "Achieved", "Attainment %"]}>
                {!demo && <tr><td colSpan={4} className="px-3 py-8 text-center text-[13px] text-slate-400">Campaign targets aren&apos;t set yet.</td></tr>}
                {(demo ? CAMPAIGN_TARGETS : []).map((c) => {
                  const p = Math.round((c.achieved / c.target) * 100);
                  return (
                    <tr key={c.name}>
                      <Td>{c.name}</Td>
                      <Td className="text-center">{c.target}</Td>
                      <Td className="text-center">{c.achieved}</Td>
                      <Td className={cx("text-center font-semibold", p >= 90 ? "text-emerald-600" : "text-rose-600")}>{p}%</Td>
                    </tr>
                  );
                })}
              </Table>
            </Card>
            <Card><div className="h-full min-h-[200px]" /></Card>
          </div>
        </>
      )}
    </Page>
  );
}
