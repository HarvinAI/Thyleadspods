"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, Mail, MessageCircle, MoreHorizontal, Send, Smile, Trophy, Users, Reply } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ChartLegend, DemoNote, LineChart, cx } from "@/components/enterprise/head/kit";
import type { SdrCampaignCard, SdrCampaignsPayload, SdrChannel } from "@/lib/enterprise/sdr-demo-campaigns";
import type { CardAction } from "./campaign-list";
import LinkedInStepFlow from "./linkedin-step-flow";
import { StatusDot, fmt, pct, useOutside } from "./campaign-ui";

const COLORS = ["#3B82F6", "#F97316", "#22C55E", "#8B5CF6", "#EC4899"];

type Conf = {
  kpis: Array<{ label: string; icon: LucideIcon; tone: string; fg: string }>;
  series: [string, string, string, string];
  funnel: string[];
  table: string[];
  topTitle: string;
  topEmpty: string;
};

const CONF: Record<SdrChannel, Conf> = {
  linkedin: {
    kpis: [
      { label: "Active campaigns", icon: Users, tone: "bg-blue-50", fg: "text-blue-600" },
      { label: "Invites sent", icon: Send, tone: "bg-rose-50", fg: "text-rose-500" },
      { label: "Connections accepted", icon: Users, tone: "bg-emerald-50", fg: "text-emerald-600" },
      { label: "Message replies", icon: MessageCircle, tone: "bg-blue-50", fg: "text-blue-600" },
      { label: "Interested leads", icon: Trophy, tone: "bg-amber-50", fg: "text-amber-500" },
    ],
    series: ["Invites sent", "Accepted", "Replies", "Interested"],
    funnel: ["Invites sent", "Connections accepted", "Message replies", "Interested leads"],
    table: ["Invites sent", "Accepted", "Replies", "Interested", "Acceptance rate"],
    topTitle: "Top messages",
    topEmpty: "Message-level reply data appears once your LinkedIn sequences collect replies.",
  },
  email: {
    kpis: [
      { label: "Active campaigns", icon: Mail, tone: "bg-orange-50", fg: "text-[#8B2E3A]" },
      { label: "Emails sent", icon: Send, tone: "bg-blue-50", fg: "text-blue-600" },
      { label: "Replies", icon: Reply, tone: "bg-emerald-50", fg: "text-emerald-600" },
      { label: "Positive replies", icon: Smile, tone: "bg-violet-50", fg: "text-violet-600" },
      { label: "Meetings booked", icon: CalendarCheck, tone: "bg-amber-50", fg: "text-amber-500" },
    ],
    series: ["Sent", "Opened", "Replied", "Bounced"],
    funnel: ["Emails sent", "Opened", "Replied", "Positive replies", "Meetings booked"],
    table: ["Sent", "Opened", "Replies", "Positive", "Reply rate"],
    topTitle: "Top templates",
    topEmpty: "Step-level reply data appears once your sequences collect replies.",
  },
};

function KpiCard({ icon: Icon, tone, fg, label, value, sub }: { icon: LucideIcon; tone: string; fg: string; label: string; value: number; sub?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-4 py-4 flex items-start gap-3.5 min-w-0">
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", tone, fg)}><Icon size={22} strokeWidth={1.9} /></span>
      <div className="min-w-0">
        <p className="text-[13px] text-slate-600 leading-tight truncate">{label}</p>
        <p className="text-[26px] font-bold text-slate-900 leading-tight tracking-tight tabular-nums mt-1 truncate">{fmt(value)}</p>
        {sub && <p className="text-[12.5px] text-slate-500 tabular-nums">{sub}</p>}
      </div>
    </div>
  );
}

function Funnel({ stages }: { stages: Array<{ label: string; value: number; color: string }> }) {
  const [mode, setMode] = useState<"count" | "conv">("count");
  const top = stages[0]?.value || 0;
  const n = stages.length;
  const H = 48;
  const W = 140;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-end gap-3 mb-4">
        <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
          {(["count", "conv"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)}
              className={cx("h-8 px-3 rounded-md text-[12.5px] font-semibold", mode === m ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:text-slate-900")}>
              {m === "count" ? "Count" : "Conversion %"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-stretch gap-4">
        <svg viewBox={`0 0 ${W} ${H * n}`} width={W * 0.85} className="shrink-0 hidden @min-[620px]:block" style={{ height: H * n * 0.85 }}>
          {stages.map((s, i) => {
            const inset = (w: number) => (W - w) / 2;
            const wTop = W - i * (W * 0.62 / n);
            const wBot = W - (i + 1) * (W * 0.62 / n);
            const y = i * H;
            return (
              <path key={s.label} d={`M${inset(wTop)},${y + 3} L${inset(wTop) + wTop},${y + 3} L${inset(wBot) + wBot},${y + H - 3} L${inset(wBot)},${y + H - 3} Z`}
                fill={s.color} opacity={0.75} />
            );
          })}
        </svg>
        <div className="flex-1 min-w-0 flex flex-col justify-around">
          {stages.map((s, i) => {
            const prev = i === 0 ? s.value : stages[i - 1].value;
            return (
              <div key={s.label} className="flex items-center gap-3 py-2 border-b border-slate-100 last:border-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0 @min-[620px]:hidden" style={{ background: s.color }} />
                <span className="flex-1 min-w-0 text-[13px] text-slate-700 truncate">{s.label}</span>
                {mode === "count" ? (
                  <>
                    <span className="w-16 text-right text-[14px] font-bold text-slate-900 tabular-nums">{fmt(s.value)}</span>
                    <span className="w-14 text-right text-[13px] text-slate-600 tabular-nums">{i === 0 ? "100%" : pct(s.value, top)}</span>
                  </>
                ) : (
                  <>
                    <span className="w-16 text-right text-[14px] font-bold text-slate-900 tabular-nums">{i === 0 ? "100%" : pct(s.value, prev)}</span>
                    <span className="w-14 text-right text-[11.5px] text-slate-500">{i === 0 ? "start" : "of prior"}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function RowMenu({ c, onAction }: { c: SdrCampaignCard; onAction: (c: SdrCampaignCard, a: CardAction | "open") => void }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const close = useCallback(() => setPos(null), []);
  const ref = useOutside<HTMLDivElement>(!!pos, close);
  useEffect(() => {
    if (!pos) return;
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [pos, close]);
  const item = "block w-full text-left px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50";
  return (
    <div ref={ref} className="inline-block">
      <button type="button" aria-label="Campaign actions"
        onClick={(e) => {
          if (pos) { close(); return; }
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 4, left: Math.max(8, r.right - 192) });
        }}
        className="w-8 h-8 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-100"><MoreHorizontal size={18} /></button>
      {pos && (
        <div className="fixed z-[60] w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left" style={{ top: pos.top, left: pos.left }}>
          {c.channel === "email"
            ? <Link href={`/campaigns/${encodeURIComponent(c.id)}`} className={item}>Open campaign</Link>
            : <button type="button" onClick={() => { close(); onAction(c, "open"); }} className={item}>Open campaign</button>}
          {c.status === "active" && <button type="button" onClick={() => { close(); onAction(c, "pause"); }} className={item}>Pause campaign</button>}
          {c.status === "paused" && <button type="button" onClick={() => { close(); onAction(c, "resume"); }} className={item}>Resume campaign</button>}
        </div>
      )}
    </div>
  );
}

export type DashTab = "trend" | "funnel" | "campaigns" | "top" | "steps";

export function asDashTab(v: string | null): DashTab {
  return v === "funnel" || v === "campaigns" || v === "top" || v === "steps" ? v : "trend";
}

function RateCell({ num, den }: { num: number; den: number }) {
  const ratio = den ? Math.min(1, num / den) : 0;
  return (
    <div className="flex items-center gap-2.5 min-w-[150px]">
      <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full bg-[#8B2E3A]" style={{ width: `${ratio * 100}%` }} />
      </div>
      <span className="w-12 text-right tabular-nums text-slate-700">{pct(num, den)}</span>
    </div>
  );
}

export default function CampaignDashboard({ channel, data, demo, tab, onTab, onAction }: {
  channel: SdrChannel;
  data: SdrCampaignsPayload;
  demo: boolean;
  tab: DashTab;
  onTab: (t: DashTab) => void;
  onAction: (c: SdrCampaignCard, a: CardAction | "open") => void;
}) {
  const conf = CONF[channel];
  const r = data.range;
  const tabs: Array<{ key: DashTab; label: string }> = [
    { key: "trend", label: "Performance trend" },
    { key: "funnel", label: "Funnel" },
    { key: "campaigns", label: "Campaign performance" },
    { key: "top", label: conf.topTitle },
    { key: "steps", label: "Step analytics" },
  ];
  const steps = data.steps || [];
  const active = data.campaigns.filter((c) => c.status === "active").length;

  const kpiValues = channel === "linkedin"
    ? [
      { value: active }, { value: r.sent },
      { value: r.s2, sub: pct(r.s2, r.sent) }, { value: r.s3, sub: pct(r.s3, r.sent) }, { value: r.s4, sub: pct(r.s4, r.sent) },
    ]
    : [
      { value: active }, { value: r.sent },
      { value: r.s3, sub: pct(r.s3, r.sent) }, { value: r.s4, sub: pct(r.s4, r.sent) }, { value: r.s5, sub: pct(r.s5, r.sent) },
    ];

  const stages = channel === "linkedin"
    ? [r.sent, r.s2, r.s3, r.s4]
    : [r.sent, r.s2, r.s3, r.s4, r.s5];

  const labels = r.series.map((p) => new Date(`${p.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }));

  const rows = useMemo(() => {
    const list = data.campaigns
      .filter((c) => c.status !== "draft")
      .map((c) => ({ c, s: data.rangeByCampaign[c.id] || { sent: 0, s2: 0, s3: 0, s4: 0, s5: 0 } }))
      .filter((x) => x.s.sent > 0 || x.c.status === "active")
      .sort((a, b) => b.s.sent - a.s.sent);
    return list;
  }, [data]);

  const cells = (x: { c: SdrCampaignCard; s: { sent: number; s2: number; s3: number; s4: number } }) => channel === "linkedin"
    ? [fmt(x.s.sent), fmt(x.s.s2), fmt(x.s.s3), fmt(x.s.s4), pct(x.s.s2, x.s.sent)]
    : [fmt(x.s.sent), fmt(x.s.s2), fmt(x.s.s3), fmt(x.s.s4), pct(x.s.s3, x.s.sent)];

  const table = (list: typeof rows) => (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12.5px] text-slate-500 bg-slate-50/70 border-y border-slate-100">
            <th className="px-5 py-2.5 font-semibold">Campaign</th>
            <th className="px-3 py-2.5 font-semibold">Status</th>
            {conf.table.map((h) => <th key={h} className="px-3 py-2.5 font-semibold whitespace-nowrap">{h}</th>)}
            <th className="px-3 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {list.map((x) => (
            <tr key={x.c.id} className="hover:bg-slate-50/50">
              <td className="px-5 py-3 font-semibold text-slate-900 min-w-[180px] max-w-[260px]">
                {x.c.channel === "email"
                  ? <Link href={`/campaigns/${encodeURIComponent(x.c.id)}`} className="hover:text-[#8B2E3A] line-clamp-2">{x.c.name.replace(/^LinkedIn\s+[—-]\s+/i, "")}</Link>
                  : <button type="button" onClick={() => onAction(x.c, "open")} className="text-left hover:text-[#8B2E3A] line-clamp-2">{x.c.name.replace(/^LinkedIn\s+[—-]\s+/i, "")}</button>}
              </td>
              <td className="px-3 py-3"><StatusDot status={x.c.status} /></td>
              {cells(x).map((v, i) => <td key={i} className="px-3 py-3 text-slate-700 tabular-nums whitespace-nowrap">{v}</td>)}
              <td className="px-3 py-3 text-right"><RowMenu c={x.c} onAction={onAction} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const topTable = (list: typeof data.top) => (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12.5px] text-slate-500 bg-slate-50/70 border-y border-slate-100">
            <th className="px-5 py-2.5 font-semibold">{channel === "linkedin" ? "Message preview" : "Template or subject"}</th>
            <th className="px-3 py-2.5 font-semibold">Campaign</th>
            <th className="px-3 py-2.5 font-semibold">Replies</th>
            <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Reply rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {list.map((t, i) => (
            <tr key={`${t.campaignId}-${i}`}>
              <td className="px-5 py-3 text-slate-700 min-w-[200px] max-w-[300px]"><span className="line-clamp-2">“{t.preview}”</span></td>
              <td className="px-3 py-3 text-slate-700 min-w-[130px] max-w-[200px]"><span className="line-clamp-2">{t.campaign.replace(/^LinkedIn\s+[—-]\s+/i, "")}</span></td>
              <td className="px-3 py-3 text-slate-700 tabular-nums">{fmt(t.replies)}</td>
              <td className="px-3 py-3 text-slate-700 tabular-nums">{t.rate.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const dash = <span className="text-slate-300">—</span>;
  const stepTable = (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12.5px] text-slate-500 bg-slate-50/70 border-y border-slate-100">
            <th className="px-5 py-2.5 font-semibold">Step</th>
            <th className="px-3 py-2.5 font-semibold">Sent</th>
            {channel === "linkedin" ? (
              <>
                <th className="px-3 py-2.5 font-semibold">Accepted</th>
                <th className="px-3 py-2.5 font-semibold">Replies</th>
                <th className="px-5 py-2.5 font-semibold whitespace-nowrap">Acceptance or reply rate</th>
              </>
            ) : (
              <>
                <th className="px-3 py-2.5 font-semibold">Opened</th>
                <th className="px-3 py-2.5 font-semibold">Replies</th>
                <th className="px-3 py-2.5 font-semibold">Bounced</th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Open rate</th>
                <th className="px-5 py-2.5 font-semibold whitespace-nowrap">Reply rate</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {steps.map((s) => (
            <tr key={s.key} className="hover:bg-slate-50/50">
              <td className="px-5 py-3 font-semibold text-slate-900 whitespace-nowrap">{s.label}</td>
              <td className="px-3 py-3 text-slate-700 tabular-nums">{fmt(s.sent)}</td>
              {channel === "linkedin" ? (
                <>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{s.key === "connection" ? fmt(s.accepted) : dash}</td>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{s.key === "connection" ? dash : fmt(s.replied)}</td>
                  <td className="px-5 py-3"><RateCell num={s.key === "connection" ? s.accepted : s.replied} den={s.sent} /></td>
                </>
              ) : (
                <>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{fmt(s.opened)}</td>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{fmt(s.replied)}</td>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{fmt(s.bounced)}</td>
                  <td className="px-3 py-3 text-slate-700 tabular-nums">{pct(s.opened, s.sent)}</td>
                  <td className="px-5 py-3"><RateCell num={s.replied} den={s.sent} /></td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="grid grid-cols-2 @min-[820px]:grid-cols-3 @min-[1100px]:grid-cols-5 gap-4 mb-5">
        {conf.kpis.map((k, i) => <KpiCard key={k.label} {...k} value={kpiValues[i].value} sub={kpiValues[i].sub} />)}
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div role="tablist" className="border-b border-slate-200 px-3 flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const on = tab === t.key;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => onTab(t.key)}
                className={cx("px-3.5 py-3 text-[13.5px] font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors",
                  on ? "border-[var(--select-border)] text-[var(--select)]" : "border-transparent text-slate-500 hover:text-slate-800")}>
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === "trend" ? (
          <div className="p-5">
            <div className="flex items-center justify-end gap-3 flex-wrap mb-3">
              <ChartLegend items={conf.series.map((s, i) => ({ label: s, color: COLORS[i] }))} />
            </div>
            {r.sent === 0 && r.s2 === 0 && r.s3 === 0
              ? <p className="py-20 text-center text-[13px] text-slate-500">No activity in the last {r.days} days.</p>
              : <LineChart labels={labels} showDots={false} height={300}
                series={conf.series.map((s, i) => ({ name: s, color: COLORS[i], values: r.series.map((p) => [p.a, p.b, p.c, p.d][i]) }))} />}
          </div>
        ) : tab === "funnel" ? (
          <div className="p-5">
            <Funnel stages={conf.funnel.map((l, i) => ({ label: l, value: stages[i] || 0, color: COLORS[i] }))} />
          </div>
        ) : tab === "campaigns" ? (
          <div className="pt-3 pb-2">
            {rows.length === 0 ? <p className="px-5 py-10 text-center text-[13px] text-slate-500">No campaign activity in this period.</p> : table(rows)}
          </div>
        ) : tab === "top" ? (
          <div className="pt-3 pb-2">
            {data.top.length === 0 ? <p className="px-5 py-10 text-center text-[13px] text-slate-500">{conf.topEmpty}</p> : topTable(data.top)}
          </div>
        ) : (
          <div className="pb-2">
            {channel === "linkedin" && data.flow && (
              <div className="p-5 border-b border-slate-100">
                {data.flow.leads === 0 && data.flow.crSent === 0
                  ? <p className="py-10 text-center text-[13px] text-slate-500">The sequence flow appears once leads enter your LinkedIn campaigns.</p>
                  : <LinkedInStepFlow flow={data.flow} />}
              </div>
            )}
            <p className="px-5 pt-4 pb-3 text-[12.5px] text-slate-500">
              {channel === "linkedin"
                ? `By step type across your LinkedIn campaigns, last ${r.days} days. Connection requests are measured by acceptance, messages and InMails by replies.`
                : "By sequence step across your email campaigns, all time."}
            </p>
            {steps.length === 0
              ? <p className="px-5 py-10 text-center text-[13px] text-slate-500">{channel === "linkedin" ? `No LinkedIn steps sent in the last ${r.days} days.` : "Step-level data appears once your sequences start sending."}</p>
              : stepTable}
          </div>
        )}
      </section>
      {demo && <DemoNote>Sample data. Your dashboard populates once your campaigns start sending.</DemoNote>}
    </>
  );
}
