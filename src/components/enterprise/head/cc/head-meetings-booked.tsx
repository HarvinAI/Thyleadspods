"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown, ChevronUp, Lightbulb, Rocket } from "lucide-react";
import { useHeadRange } from "@/components/enterprise/head/head-shell";
import {
  Avatar, Badge, BarChart, Card, ChartLegend, Donut, ExportButton, HBars, Insights, Legend, Page, PageHeader,
  Segmented, Table, Td, ViewLink, cx, pctTone, type Tone,
} from "@/components/enterprise/head/kit";
import type { MeetingsBookedPayload } from "@/lib/enterprise/command-center";
import { CAMPAIGN_CONVERSION, MB_FALLBACK } from "@/lib/enterprise/head-demo-cc";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { ApiKpiTile, ErrorBox, KpiSkeleton, downloadCsv, presetFor, useCcData, type Period } from "@/components/enterprise/head/cc/shared";

const CAMPAIGN_DOTS = ["#3B82F6", "#8B5CF6", "#22C55E", "#F59E0B", "#94A3B8", "#14B8A6"];
const SOURCE_COLORS: Record<string, string> = { inbound: "#3B82F6", outbound: "#8B5CF6", campaigns: "#22C55E", referrals: "#F59E0B", other: "#94A3B8" };
const QUALITY_COLORS = ["#3B82F6", "#8B5CF6", "#22C55E", "#F59E0B"];
const REASON_COLORS = ["#EF4444", "#F87171", "#A78BFA", "#C4B5FD", "#CBD5E1", "#CBD5E1"];

function statusTone(key: string, label: string): Tone {
  const k = `${key} ${label}`.toLowerCase();
  if (/won|opportunit|qualified|intent/.test(k)) return "green";
  if (/nurtur|follow|pending/.test(k)) return "amber";
  if (/lost|not interested|no ?show/.test(k)) return "red";
  return "blue";
}

export default function HeadMeetingsBooked() {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const shared = useHeadRange();
  const [period, setPeriod] = useState<Period>("This Month");
  const preset = presetFor(period);
  const { data, error, reload } = useCcData<MeetingsBookedPayload>("/api/command-center/meetings-booked", preset, shared.range);

  const insights = data?.insights?.length ? data.insights : demo ? MB_FALLBACK.insights : [];
  const sourceTotal = (data?.bySource || []).reduce((a, s) => a + s.count, 0);

  function exportCsv() {
    if (!data) return;
    const rows: Array<Array<string | number>> = [["Meetings Booked", data.range.label], [], ["SDR", "Region", "Target", "Booked", "% to target", "vs last week"]];
    for (const s of data.bySdr) rows.push([s.name, s.region, s.target, s.booked, `${s.toTarget}%`, `${s.vsPrev}%`]);
    rows.push([], ["Campaign", "Booked", "% of total"]);
    for (const c of data.byCampaign) rows.push([c.name, c.booked, `${c.share}%`]);
    rows.push([], ["Source", "Meetings", "% of total"]);
    for (const s of data.bySource) rows.push([s.label, s.count, `${s.share}%`]);
    downloadCsv(`meetings-booked-${data.range.from}-to-${data.range.to}.csv`, rows);
  }

  return (
    <Page>
      <div className="flex items-start justify-between gap-6 flex-wrap">
        <div className="flex-1 min-w-0">
          <PageHeader
            icon={CalendarDays}
            tone="blue"
            title="Meetings booked"
            subtitle="Breakdowns, trends and insights for meetings your SDR team books."
            breadcrumb={[{ label: "Command Center", href: "/" }, { label: "Meetings booked" }]}
          />
        </div>
        <div className="flex flex-col items-end gap-4 pt-1">
          <ExportButton onClick={exportCsv} />
          <Segmented options={["This Week", "This Month", "This Quarter", "Custom"]} value={period} onChange={(v) => setPeriod(v as Period)} />
        </div>
      </div>

      {error && <ErrorBox error={error} onRetry={() => void reload()} />}
      {!data && !error && <KpiSkeleton n={5} />}

      {data && (
        <>
          <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-5 gap-4 mb-5">
            {data.kpis.map((k) => <ApiKpiTile key={k.key} k={k} comparison={data.range.comparison} />)}
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5 mb-5">
            <Card
              className="@min-[1060px]:col-span-2"
              title={<span className="text-[18px]">Meetings booked trend</span>}
              action={<ChartLegend items={[
                { label: "Meetings booked", color: "#3B82F6", kind: "square" },
                { label: "Target", color: "var(--color-blue-100)", kind: "square" },
                { label: "Conversion (contacted to meeting)", color: "var(--color-slate-900)", kind: "line" },
              ]} />}
            >
              <BarChart
                labels={data.trend.map((t) => t.label)}
                series={[
                  { name: "Meetings booked", color: "#3B82F6", values: data.trend.map((t) => t.booked) },
                  { name: "Target", color: "var(--color-blue-100)", values: data.trend.map((t) => Math.round(t.target)) },
                ]}
                line={{ color: "var(--color-slate-900)", values: data.trend.map((t) => t.conversion ?? 0), max: Math.max(8, ...data.trend.map((t) => Math.ceil(t.conversion ?? 0) + 2)), unit: "%" }}
                height={300}
              />
            </Card>
            <Insights
              headline={insights.length ? undefined : <span className="text-[13px] font-normal text-slate-500">No insights yet. They appear once your team starts booking meetings.</span>}
              items={insights.map((it) => ({
                icon: it.tone === "up" ? ChevronUp : it.tone === "down" ? ChevronDown : Lightbulb,
                tone: (it.tone === "up" ? "green" : it.tone === "down" ? "red" : "purple") as Tone,
                title: it.title,
                body: it.detail,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5 mb-5">
            <Card title="Meetings booked by SDR" action={<ViewLink href="/team">View team</ViewLink>}>
              <Table head={["SDR", "Target", "Booked", "% to target", "vs. last week"]}>
                {data.bySdr.map((s) => (
                  <tr key={s.id}>
                    <Td><span className="inline-flex items-center gap-2"><Avatar name={s.name} size={24} />{s.name}</span></Td>
                    <Td>{s.target}</Td>
                    <Td className={cx("font-semibold", pctTone(s.toTarget))}>{s.booked}</Td>
                    <Td className={cx("font-semibold", pctTone(s.toTarget))}>{s.toTarget}%</Td>
                    <Td className={cx("font-semibold", s.vsPrev >= 0 ? "text-emerald-600" : "text-rose-600")}>{s.vsPrev >= 0 ? "+" : ""}{s.vsPrev}%</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Meetings booked by campaign" action={<ViewLink href="/campaigns">View campaigns</ViewLink>}>
              <Table head={["Campaign", "Booked", "% of total", "Conversion"]}>
                {data.byCampaign.map((c, i) => (
                  <tr key={c.name}>
                    <Td><span className="inline-flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: CAMPAIGN_DOTS[i % CAMPAIGN_DOTS.length] }} />{c.name}</span></Td>
                    <Td>{c.booked}</Td>
                    <Td>{c.share}%</Td>
                    <Td>{demo && CAMPAIGN_CONVERSION[c.name] !== undefined ? `${CAMPAIGN_CONVERSION[c.name]}%` : "—"}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Meetings by source" action={<ViewLink href="/accounts">View lead flow</ViewLink>}>
              <div className="flex items-center gap-6 py-2">
                <Donut
                  segments={data.bySource.map((s) => ({ value: s.count, color: SOURCE_COLORS[s.key] || "#94A3B8" }))}
                  center={sourceTotal}
                  sub={<span>Meetings<br />booked</span>}
                  size={180}
                />
                <div className="flex-1">
                  <Legend items={data.bySource.map((s) => ({ label: s.label, color: SOURCE_COLORS[s.key] || "#94A3B8", value: `${s.share}% (${s.count})` }))} />
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5">
            <Card title="Top-performing accounts" action={<ViewLink href="/accounts">View accounts</ViewLink>}>
              <Table head={["Account", "Campaign", "Meetings booked", "Status"]}>
                {data.topAccounts.map((a) => (
                  <tr key={a.company}>
                    <Td>{a.company}</Td>
                    <Td>{a.campaign}</Td>
                    <Td className="text-center">{a.booked}</Td>
                    <Td><Badge tone={statusTone(a.statusKey, a.status)}>{a.status}</Badge></Td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Meeting quality after booking" action={<ViewLink href="/meetings">View handoffs</ViewLink>}>
              <div className="pt-2">
                <HBars
                  labelWidth={120}
                  valueWidth={80}
                  rows={data.quality.map((q, i) => ({
                    label: q.label, value: q.value, max: data.quality[0]?.value || 1, display: `${q.value} (${q.share}%)`, color: QUALITY_COLORS[i % QUALITY_COLORS.length],
                  }))}
                />
              </div>
            </Card>
            <Card title="Top no-show and rejection reasons" action={<ViewLink href="/command-center/ae-acceptance">View AE feedback</ViewLink>}>
              {data.reasons.length === 0 ? (
                <p className="text-[13px] text-slate-500 py-6 text-center inline-flex items-center gap-2 w-full justify-center"><Rocket size={15} /> No no-shows or rejections in this range.</p>
              ) : (
                <HBars
                  labelWidth={170}
                  valueWidth={70}
                  rows={data.reasons.map((r, i) => ({
                    label: r.label, value: r.count, max: Math.max(...data.reasons.map((x) => x.count)) * 1.8, display: `${r.count} (${r.share}%)`, color: REASON_COLORS[i % REASON_COLORS.length],
                  }))}
                />
              )}
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}
