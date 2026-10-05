"use client";

import Link from "next/link";
import { ArrowRight, BarChart3, CalendarDays, Check, CircleDot, Crosshair, Lightbulb, Target } from "lucide-react";
import { useHeadRange } from "@/components/head/head-shell";
import { RangePicker } from "@/components/command-center/command-center-topbar";
import {
  Avatar, Button, Card, ExportButton, HBars, Kpi, LineChart, Page, PageHeader, SelectPill, Table, Td, ViewLink, cx,
} from "@/components/head/kit";
import type { CommandCenterPayload, MeetingsBookedPayload } from "@/lib/command-center";
import { AE_BY_SDR, AE_INSIGHTS, AE_REASONS, AE_TREND, RECENT_REJECTED, SDR_X_AE } from "@/lib/head-demo-cc";
import { ErrorBox, KpiSkeleton, deltaProps, downloadCsv, useCcData } from "@/components/head/cc/shared";

const REASON_COLORS = ["#EF4444", "#F87171", "#A78BFA", "#C4B5FD", "#CBD5E1", "#CBD5E1", "#CBD5E1"];

function accTone(p: number): string {
  return p >= 80 ? "text-emerald-600" : p >= 60 ? "text-rose-500" : "text-rose-600";
}

export default function HeadAeAcceptance() {
  const { preset, range, setRange } = useHeadRange();
  const cc = useCcData<CommandCenterPayload>("/api/command-center", preset, range);
  const mb = useCcData<MeetingsBookedPayload>("/api/command-center/meetings-booked", preset, range);
  const data = cc.data;
  const book = mb.data;
  const comparison = data?.range.comparison || "";

  const kQual = data?.kpis.find((k) => k.key === "qualified");
  const kHeld = book?.kpis.find((k) => k.key === "held");
  const held = book?.quality.find((q) => q.key === "held")?.value ?? 0;
  const booked = book?.quality.find((q) => q.key === "booked")?.value ?? 0;
  const qualified = book?.quality.find((q) => q.key === "qualified")?.value ?? 0;
  const heldRate = booked > 0 ? Math.round((held / booked) * 100) : 0;
  const reasons = book && book.reasons.length > 0
    ? book.reasons.map((r, i) => ({ label: r.label, count: r.count, pct: r.share, color: REASON_COLORS[i % REASON_COLORS.length] }))
    : AE_REASONS;
  const top = reasons[0];

  function exportCsv() {
    const out: Array<Array<string | number>> = [["SDR", "Meetings", "Held", "Accepted", "Acceptance %"]];
    for (const r of AE_BY_SDR) out.push([r.name, r.meetings, r.held, r.accepted, `${r.pct}%`]);
    out.push([], ["Reason", "Count", "%"]);
    for (const r of reasons) out.push([r.label, r.count, `${r.pct}%`]);
    downloadCsv(`ae-acceptance-${range.from}-to-${range.to}.csv`, out);
  }

  const error = cc.error || mb.error;
  return (
    <Page>
      <PageHeader
        icon={CalendarDays}
        tone="blue"
        title="Meeting Quality & AE Acceptance"
        subtitle="Understand how many meetings AEs accept, why they reject, and how to improve quality."
        breadcrumb={[{ label: "Command Center", href: "/" }, { label: "AE Acceptance" }]}
        right={<><RangePicker preset={preset} range={range} onChange={setRange} /><ExportButton onClick={exportCsv} /></>}
      />

      {error && <ErrorBox error={error} onRetry={() => { void cc.reload(); void mb.reload(); }} />}
      {(!data || !book) && !error && <KpiSkeleton n={4} />}

      {data && book && (
        <>
          <div className="grid grid-cols-2 @min-[1060px]:grid-cols-4 gap-4 mb-5">
            <Kpi icon={Check} tone="green" value={kQual?.display || "—"} label="AE Acceptance Rate" delta={kQual ? deltaProps(kQual.delta, comparison) : undefined} sub={kQual?.sub} />
            <Kpi icon={BarChart3} tone="purple" value={`${qualified} / ${held}`} label="Meetings Accepted" sub={`${Math.max(0, held - qualified)} rejected`} />
            <Kpi icon={Target} tone="green" value={`${heldRate}%`} label="Meetings Held Rate" delta={kHeld ? deltaProps(kHeld.delta, comparison) : undefined} />
            <Kpi icon={Crosshair} tone="orange" value={`${top?.pct ?? 0}%`} label="Rejections due to" sub={top ? top.label.toLowerCase() : "—"} />
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5 mb-5">
            <Card title={<span className="text-[18px]">AE Acceptance Trend</span>} action={<SelectPill options={["Monthly", "Weekly"]} value="Monthly" width={120} />}>
              <LineChart
                labels={AE_TREND.labels}
                series={[{ name: "AE Acceptance", color: "#3B82F6", values: AE_TREND.values, area: true, labels: true }]}
                max={100}
                unit="%"
                height={290}
              />
            </Card>
            <section className="rounded-2xl border border-rose-200 bg-rose-50/60 p-5">
              <h3 className="text-[16px] font-bold text-slate-900 flex items-center gap-2 mb-3"><Lightbulb size={20} className="text-rose-500" />AI Insights</h3>
              <p className="text-[16px] font-bold text-slate-900 leading-snug mb-4">{AE_INSIGHTS.headline}</p>
              <ul className="space-y-3.5">
                {AE_INSIGHTS.items.map((t) => (
                  <li key={t} className="flex items-start gap-3 text-[14.5px] text-slate-700 leading-snug">
                    <CircleDot size={14} className="mt-1 text-rose-500 shrink-0" />{t}
                  </li>
                ))}
              </ul>
              <Button className="w-full mt-6 !text-rose-600 !border-rose-200" href="/team">View Recommendations</Button>
            </section>
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5 mb-5">
            <Card title={<span className="text-[18px]">Meetings by SDR</span>} action={<ViewLink href="/team">View Team</ViewLink>}>
              <Table head={["SDR", "Meetings", "Held", "Accepted", "Acceptance %"]}>
                {AE_BY_SDR.map((r) => (
                  <tr key={r.name}>
                    <Td><span className="inline-flex items-center gap-2.5"><Avatar name={r.name} size={26} />{r.name}</span></Td>
                    <Td className="text-center">{r.meetings}</Td>
                    <Td className="text-center">{r.held}</Td>
                    <Td className={cx("text-center font-semibold", accTone(r.pct))}>{r.accepted}</Td>
                    <Td className={cx("text-center font-semibold", accTone(r.pct))}>{r.pct}%</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title={<span className="text-[18px]">Reasons for Rejection</span>}>
              <div className="pt-2">
                <HBars
                  labelWidth={190}
                  valueWidth={70}
                  rows={reasons.map((r) => ({ label: r.label, value: r.count, max: Math.max(...reasons.map((x) => x.count)) * 1.7, display: `${r.count} (${r.pct}%)`, color: r.color }))}
                />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
            <Card title={<span className="text-[18px]">SDR × AE Acceptance</span>} action={<ViewLink href="/meetings">View All</ViewLink>}>
              <Table head={["SDR", "AE", "Meetings", "Held", "Accepted", "Acceptance %"]}>
                {SDR_X_AE.map((r) => (
                  <tr key={`${r.sdr}-${r.ae}`}>
                    <Td>{r.sdr}</Td>
                    <Td>{r.ae}</Td>
                    <Td className="text-center">{r.meetings}</Td>
                    <Td className="text-center">{r.held}</Td>
                    <Td className="text-center">{r.accepted}</Td>
                    <Td className={cx("text-center font-semibold", accTone(r.pct))}>{r.pct}%</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title={<span className="text-[18px]">Recent Rejected Meetings</span>} action={<ViewLink href="/meetings">View All</ViewLink>}>
              <ul className="divide-y divide-slate-100">
                {RECENT_REJECTED.map((r) => (
                  <li key={`${r.account}-${r.date}`}>
                    <Link href="/meetings" className="grid grid-cols-[1fr_1fr_0.6fr_1.6fr_auto] items-center gap-3 py-3 text-[13.5px] text-slate-700 hover:bg-slate-50 rounded-lg px-1">
                      <span>{r.account}</span>
                      <span>{r.sdr}</span>
                      <span>{r.date}</span>
                      <span>{r.reason}</span>
                      <ArrowRight size={15} className="text-slate-500" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}
