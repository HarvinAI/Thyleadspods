"use client";

import Link from "next/link";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import { openSdrWorkspace } from "@/lib/enterprise/open-sdr-workspace";
import CampaignSettingsPanel from "@/components/client/campaign-settings-panel";
import CampaignSetupWizard from "@/components/client/campaign-setup-wizard";
import { loadWizardSeed, type WizardLead, type WizardSeqStep } from "@/lib/campaign-wizard-seed";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, Clock, Download, Mail, MoreHorizontal, Pencil, Reply,
  Send, ShieldCheck, Star, UserPlus, Users, Loader2, Settings as SettingsIcon,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { Badge, BarChart, Button, Card, ChartLegend, Donut, Legend, Page, SearchBox, Table, Tabs, Td, TONE, cx, Kpi } from "@/components/enterprise/head/kit";
import {
  demoCampaignDetail, forecastFrom, DEMO_HEAD_CAMPAIGNS,
  type DailyPoint, type HeadCampaignCard, type HeadCampaignDetail, type StepPoint,
} from "@/lib/enterprise/head-demo-campaigns";

const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (p: number, w: number, d = 1) => (w ? `${((p / w) * 100).toFixed(d)}%` : "0%");
const COLORS = { sent: "#F97316", opened: "#A78BFA", clicked: "#3B82F6", replied: "#22C55E", bounced: "#94A3B8" };

function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function longDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type Raw = Record<string, unknown>;
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const s = (v: unknown) => (v == null ? "" : String(v));

function stripHtml(html: string): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function fromReal(id: string, detail: Raw, breakup: Raw, audience: Raw | null, demo: boolean): HeadCampaignDetail {
  const c = (detail.campaign || {}) as Raw;
  const derived = (detail.derived || {}) as Raw;
  const totals = (breakup.totals || {}) as Raw;
  const ls = (breakup.leadStats || {}) as Raw;
  const sh = (breakup.senderHealth || {}) as Raw;
  const daily: DailyPoint[] = ((breakup.dailyReach || []) as Raw[]).map((d) => ({
    date: s(d.date), sent: n(d.sent), opened: n(d.opened), clicked: n(d.clicked), replied: n(d.replied), bounced: n(d.bounced),
  }));
  const seqSteps = (Array.isArray(c.sequenceSteps) ? c.sequenceSteps : []) as Raw[];
  const steps: StepPoint[] = ((breakup.sequenceBreakup || []) as Raw[]).map((b) => {
    const step = n(b.step);
    const subj = s(seqSteps.find((x) => n(x.step) === step)?.subject);
    return { step, label: subj ? (subj.length > 18 ? `${subj.slice(0, 18)}…` : subj) : step === 1 ? "Intro email" : "Follow up", sent: n(b.sent), opened: n(b.opened), replied: n(b.replied), bounced: n(b.bounced) };
  });
  const sent = n(totals.sent);
  const leads = n(ls.total) || n(totals.totalLeads);
  const status = s(c.status).toLowerCase();
  const card: HeadCampaignCard = {
    id, number: c.smartleadCampaignId ? s(c.smartleadCampaignId) : id.slice(-6), name: s(c.name) || "Campaign",
    status: status === "active" ? "active" : status === "paused" ? "paused" : status === "completed" || status === "archived" ? "completed" : "draft",
    channel: "email", audience: s(c.description), summary: "", owner: s(c.owner), completionPct: 0, done: sent, planned: sent,
    unit: "emails", opens: n(totals.opened), replies: n(totals.replied), positive: n(totals.positive), bounces: n(totals.bounced),
    unsubscribed: n(totals.unsubscribed), leads, meetings: n(derived.meetingsBooked), startedAt: s(c.createdAt), endsAt: "",
    lastActivityAt: "", projectId: s(c.projectId), demo: false,
  };
  const notStarted = n(ls.notStarted);
  const inProgress = n(ls.inProgress);
  const blocked = n(ls.blocked);
  const qualified = n(ls.interested) || n(totals.positive);
  const notFit = n(ls.stopped) + n(ls.paused);
  const shTotal = n(sh.total);
  const healthy = n(sh.high) + n(sh.mid);
  const audLeads = ((audience?.leads || []) as Raw[]);
  const fallback = demoCampaignDetail("900001")!;
  const angles = (Array.isArray(c.angles) ? (c.angles as unknown[]).map(s).filter(Boolean) : []);
  const ownSeq = seqSteps.map((x) => ({ step: n(x.step), delayDays: n(x.delayDays), subject: s(x.subject), body: stripHtml(s(x.body)) }));
  const platformSeq = ((audience?.sequences || []) as Raw[]).map((x) => {
    const v = ((x.sequence_variants || x.seq_variants || []) as Raw[])[0] || {};
    const delay = (x.seq_delay_details || {}) as Raw;
    return { step: n(x.seq_number), delayDays: n(delay.delay_in_days ?? delay.delayInDays), subject: s(x.subject || v.subject), body: stripHtml(s(x.email_body || v.email_body)) };
  });
  const schedule = (c.schedule || {}) as Raw;
  const settings = (c.settings || {}) as Raw;
  const days = Array.isArray(schedule.daysOfWeek) ? (schedule.daysOfWeek as number[]) : [1, 2, 3, 4, 5];
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const mailboxes = Array.isArray(c.mailboxes) && (c.mailboxes as unknown[]).length
    ? (c.mailboxes as unknown[]).map(s)
    : ((audience?.emailAccounts || []) as Raw[]).map((a) => s(a.from_email || a.fromEmail || a.email)).filter(Boolean);
  return {
    card,
    totals: {
      contacted: n(totals.uniqueSent) || sent, uniqueReplied: n(totals.replied), uniqueRepliedOoo: n(totals.replied), positive: n(totals.positive),
      meetings: n(derived.meetingsBooked), sent, opened: n(totals.opened), clicked: n(totals.clicked), replied: n(totals.replied), bounced: n(totals.bounced), signups: n(derived.signups),
    },
    daily,
    prediction: card.status === "active" ? forecastFrom(daily) : [],
    steps,
    senderHealth: { score: shTotal ? Math.round((healthy / shTotal) * 10) : 0, total: shTotal, banned: n(sh.low), healthy: n(sh.low) === 0, active: shTotal },
    leadStats: { total: leads, contacted: Math.max(0, leads - notStarted), inProgress, bounced: blocked, unsubscribed: n(totals.unsubscribed) },
    leadQuality: [
      { label: "Qualified", value: qualified, color: "#22C55E" },
      { label: "Needs Nurture", value: inProgress, color: "#A78BFA" },
      { label: "Not a Fit", value: notFit, color: "#F97316" },
      { label: "Unreachable", value: blocked, color: "#EC4899" },
      { label: "To Be Contacted", value: notStarted, color: "#CBD5E1" },
    ],
    leads: audLeads.map((l) => ({
      name: `${s(l.firstName)} ${s(l.lastName)}`.trim() || s(l.email), email: s(l.email), company: s(l.company), title: s(l.title),
      status: s(l.status) || "Not started", step: n(l.lastSeqSent), opened: !!l.opened, replied: !!l.replied,
    })),
    angles: angles.length ? angles.map((a, i) => ({ signal: `Angle ${i + 1}`, angle: a, accounts: 0, replyRate: 0 })) : demo ? fallback.angles : [],
    sequences: ownSeq.length ? ownSeq : platformSeq,
    settings: {
      timezone: s(schedule.timezone) || "Asia/Kolkata",
      days: days.map((d) => DAY[d] || "").filter(Boolean).join(", "),
      window: `${s(schedule.startHour) || "09:00"} – ${s(schedule.endHour) || "18:00"}`,
      dailyLimit: n(schedule.maxNewLeadsPerDay) || n(breakup.dailyCapacity),
      mailboxes,
      trackOpens: settings.trackOpens !== false,
      stopOnReply: (s(settings.stopOn) || "reply") === "reply",
    },
  };
}

function ReachChart({ daily, prediction }: { daily: DailyPoint[]; prediction: Array<{ date: string; sent: number }> }) {
  const [hover, setHover] = useState<number | null>(null);
  const dates = useMemo(() => {
    const set = new Set<string>([...daily.map((d) => d.date), ...prediction.map((p) => p.date)]);
    return Array.from(set).sort();
  }, [daily, prediction]);
  const byDate = new Map(daily.map((d) => [d.date, d]));
  const predBy = new Map(prediction.map((p) => [p.date, p.sent]));
  const W = 860, H = 260, L = 40, R = 10, T = 14, B = 30;
  const maxV = Math.max(100, ...daily.map((d) => d.sent), ...prediction.map((p) => p.sent));
  const top = Math.ceil((maxV * 1.15) / 200) * 200;
  const band = (W - L - R) / Math.max(1, dates.length);
  const bw = Math.max(1.5, Math.min(7, (band * 0.8) / 5));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const cxOf = (i: number) => L + band * i + band / 2;
  const labelEvery = Math.max(1, Math.round(dates.length / 10));
  const keys = ["sent", "opened", "clicked", "replied", "bounced"] as const;
  const predPts = dates.map((d, i) => (predBy.has(d) ? `${cxOf(i)},${y(predBy.get(d) || 0)}` : null)).filter(Boolean) as string[];
  const hd = hover != null ? byDate.get(dates[hover]) : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" onMouseLeave={() => setHover(null)}>
        {Array.from({ length: 5 }).map((_, i) => {
          const v = (top * i) / 4;
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#EEF2F7" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#94A3B8">{Math.round(v)}</text>
            </g>
          );
        })}
        {dates.map((d, i) => {
          const p = byDate.get(d);
          return (
            <g key={d}>
              {p && keys.map((k, j) => {
                const v = p[k];
                const x0 = cxOf(i) - (bw * 5) / 2 + j * bw;
                return <rect key={k} x={x0} y={y(v)} width={Math.max(1, bw - 0.6)} height={Math.max(0, y(0) - y(v))} rx="1" fill={COLORS[k]} opacity={hover == null || hover === i ? 1 : 0.55} />;
              })}
              {i % labelEvery === 0 && <text x={cxOf(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="#64748B">{shortDate(d)}</text>}
              <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
        {predPts.length > 1 && <polyline points={predPts.join(" ")} fill="none" stroke="#F97316" strokeWidth="2" strokeDasharray="4 4" />}
        {hover != null && <line x1={cxOf(hover)} x2={cxOf(hover)} y1={T} y2={H - B} stroke="#64748B" strokeDasharray="3 3" />}
      </svg>
      {hover != null && (hd || predBy.has(dates[hover])) && (
        <div className="absolute pointer-events-none bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-[12px]"
          style={{ left: `${Math.min(80, (cxOf(hover) / W) * 100 + 2)}%`, top: 8 }}>
          <p className="font-semibold text-slate-800 mb-1">{longDate(dates[hover])}</p>
          {hd ? keys.map((k) => (
            <p key={k} className="flex items-center gap-2 text-slate-600">
              <span className="w-2 h-2 rounded-full" style={{ background: COLORS[k] }} />
              <span className="capitalize w-16">{k}</span><span className="font-semibold text-slate-800 tabular-nums">{fmt(hd[k])}</span>
            </p>
          )) : <p className="text-slate-600">Predicted sends <span className="font-semibold text-slate-800">{fmt(predBy.get(dates[hover]) || 0)}</span></p>}
        </div>
      )}
    </div>
  );
}

function Tile({ icon, tone, value, label, sub }: { icon: typeof Send; tone: keyof typeof TONE; value: string; label: string; sub?: string }) {
  return <Kpi icon={icon} tone={tone} value={value} label={label} sub={sub} />;
}

function Performance({ d }: { d: HeadCampaignDetail }) {
  const t = d.totals;
  const reach = [
    { key: "Sent", v: t.sent, c: COLORS.sent, p: "100%" },
    { key: "Opened", v: t.opened, c: COLORS.opened, p: pct(t.opened, t.sent) },
    { key: "Clicked", v: t.clicked, c: COLORS.clicked, p: pct(t.clicked, t.sent) },
    { key: "Replied", v: t.replied, c: COLORS.replied, p: pct(t.replied, t.sent) },
    { key: "Bounced", v: t.bounced, c: COLORS.bounced, p: pct(t.bounced, t.sent) },
  ];
  const reachSum = reach.reduce((a, r) => a + r.v, 0) || 1;
  const lq = d.leadQuality;
  const lqTotal = lq.reduce((a, x) => a + x.value, 0) || 1;
  const qualified = lq[0]?.value || 0;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1060px]:grid-cols-5 gap-4">
        <Tile icon={Send} tone="orange" value={fmt(t.contacted)} label="Total Leads Contacted" />
        <Tile icon={Mail} tone="green" value={fmt(t.uniqueReplied)} label="Unique Replied" sub={pct(t.uniqueReplied, t.contacted, 2)} />
        <Tile icon={Reply} tone="blue" value={fmt(t.uniqueRepliedOoo)} label="Unique Replied w/ OOO" sub={pct(t.uniqueRepliedOoo, t.contacted, 2)} />
        <Tile icon={Star} tone="orange" value={fmt(t.positive)} label="Unique Positive Replies" sub={pct(t.positive, t.contacted, 0)} />
        <Tile icon={CalendarDays} tone="orange" value={fmt(t.meetings)} label="Meetings Booked" sub={pct(t.meetings, t.contacted)} />
      </div>

      <div className="grid grid-cols-1 @min-[1250px]:grid-cols-3 gap-5">
        <Card className="@min-[1250px]:col-span-2" title="Campaign Reach and Sequencing Distribution" subtitle="Daily activity across the campaign's sending window"
          action={<ChartLegend items={[
            { label: "Sent", color: COLORS.sent, kind: "square" }, { label: "Opened", color: COLORS.opened, kind: "square" },
            { label: "Clicked", color: COLORS.clicked, kind: "square" }, { label: "Replied", color: COLORS.replied, kind: "square" },
            { label: "Bounced", color: COLORS.bounced, kind: "square" }, { label: "Send Prediction", color: COLORS.sent, kind: "dash" },
          ]} />}>
          {d.daily.length === 0 && d.prediction.length === 0
            ? <p className="py-16 text-center text-[13px] text-slate-500">Daily activity appears here once the campaign starts sending.</p>
            : <ReachChart daily={d.daily} prediction={d.prediction} />}
        </Card>
        <Card title="Sequence Breakup" subtitle="Performance across sequence steps"
          action={<ChartLegend items={[
            { label: "Sent", color: COLORS.sent, kind: "square" }, { label: "Opened", color: COLORS.opened, kind: "square" },
            { label: "Replied", color: COLORS.replied, kind: "square" }, { label: "Bounced", color: COLORS.bounced, kind: "square" },
          ]} />}>
          {d.steps.length === 0
            ? <p className="py-16 text-center text-[13px] text-slate-500">Step-level numbers appear after the first sends.</p>
            : <BarChart
              labels={d.steps.map((x) => `Step ${x.step}`)}
              sublabels={d.steps.map((x) => x.label)}
              valueLabels={false}
              height={280}
              series={[
                { name: "Sent", color: COLORS.sent, values: d.steps.map((x) => x.sent) },
                { name: "Opened", color: COLORS.opened, values: d.steps.map((x) => x.opened) },
                { name: "Replied", color: COLORS.replied, values: d.steps.map((x) => x.replied) },
                { name: "Bounced", color: COLORS.bounced, values: d.steps.map((x) => x.bounced) },
              ]}
            />}
        </Card>
      </div>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1250px]:grid-cols-[1.35fr_1fr_1fr] gap-5">
        <Card className="@min-[820px]:col-span-2 @min-[1250px]:col-span-1" title="Email Reach Breakup" subtitle="Overall distribution across email outcomes">
          <div className="flex h-4 rounded-full overflow-hidden mt-2">
            {reach.map((r) => <span key={r.key} style={{ width: `${(r.v / reachSum) * 100}%`, background: r.c }} />)}
          </div>
          <div className="grid grid-cols-3 @min-[560px]:grid-cols-5 gap-3 mt-5">
            {reach.map((r) => (
              <div key={r.key} className="flex items-start gap-2">
                <span className="w-3 h-3 rounded-sm mt-1 shrink-0" style={{ background: r.c }} />
                <div>
                  <p className="text-[15px] font-bold text-slate-900">{fmt(r.v)}</p>
                  <p className="text-[12px] text-slate-500">{r.key}</p>
                  <p className="text-[12.5px] font-semibold text-slate-700">{r.p}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card title={<span className="text-[13.5px]">Reach &amp; outcomes</span>}>
          <ul className="space-y-2.5 text-[12.5px]">
            {[
              ["Open Rate", pct(t.opened, t.sent)], ["Reply Rate", pct(t.replied, t.sent)], ["Positive Reply Rate", pct(t.positive, t.sent)],
              ["Bounce Rate", pct(t.bounced, t.sent)], ["Signups", fmt(t.signups)],
            ].map(([k, v]) => (
              <li key={k} className="flex items-center justify-between border-b border-slate-100 pb-2 last:border-0">
                <span className="text-slate-600">{k}</span><span className="font-semibold text-slate-800">{v}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Sender Email Health Breakdown" icon={<ShieldCheck size={18} className="text-emerald-600" />}>
          <p className="text-[13px] text-slate-500"><span className="text-[24px] font-bold text-slate-900 mr-1">{d.senderHealth.score}</span>/10 sending efficiency</p>
          <ul className="mt-3 space-y-2 text-[12.5px] text-slate-700">
            <li className="flex items-center gap-2"><CheckCircle2 size={14} className={d.senderHealth.banned ? "text-amber-500" : "text-emerald-500"} />{d.senderHealth.banned ? `${d.senderHealth.banned} mailbox${d.senderHealth.banned === 1 ? "" : "es"} with low reputation` : "No blocked / banned mailboxes"}</li>
            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-500" />All mailboxes SMTP + IMAP healthy</li>
            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-500" />{d.senderHealth.active || d.settings.mailboxes.length} sender mailbox{(d.senderHealth.active || d.settings.mailboxes.length) === 1 ? "" : "es"} active</li>
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 @min-[1250px]:grid-cols-[1.35fr_1fr] gap-5">
        <Card title="Lead Stats" subtitle="Current status of all leads in this campaign">
          <div className="grid grid-cols-2 @min-[620px]:grid-cols-3 @min-[1000px]:grid-cols-5 gap-3">
            {[
              { icon: Users, tone: "blue" as const, v: d.leadStats.total, l: "Total Leads" },
              { icon: Send, tone: "blue" as const, v: d.leadStats.contacted, l: "Contacted" },
              { icon: Clock, tone: "blue" as const, v: d.leadStats.inProgress, l: "In Progress" },
              { icon: AlertTriangle, tone: "red" as const, v: d.leadStats.bounced, l: "Bounced" },
              { icon: UserPlus, tone: "blue" as const, v: d.leadStats.unsubscribed, l: "Unsubscribed" },
            ].map((x) => (
              <div key={x.l} className="rounded-xl border border-slate-200 px-3 py-3 flex items-center gap-2.5 min-w-0">
                <span className={cx("w-8 h-8 rounded-lg grid place-items-center shrink-0", TONE[x.tone].bg, TONE[x.tone].fg)}><x.icon size={15} /></span>
                <div className="min-w-0"><p className="text-[17px] font-bold text-slate-900 leading-none">{fmt(x.v)}</p><p className="text-[11.5px] text-slate-500 mt-1 leading-tight">{x.l}</p></div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Lead Quality">
          <div className="flex items-center gap-8 flex-wrap">
            <Donut segments={lq.map((x) => ({ value: x.value, color: x.color }))} center={fmt(qualified)}
              sub={<span>({pct(qualified, lqTotal)})<br />Leads Qualified</span>} size={170} thickness={20} />
            <div className="flex-1 min-w-[180px]">
              <Legend items={lq.map((x) => ({ label: x.label, color: x.color, value: `${fmt(x.value)} (${pct(x.value, lqTotal)})` }))} />
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function LeadList({ d }: { d: HeadCampaignDetail }) {
  const [q, setQ] = useState("");
  const rows = d.leads.filter((l) => `${l.name} ${l.email} ${l.company} ${l.title}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Card title={`Lead List (${fmt(d.leadStats.total)})`} subtitle={d.leads.length < d.leadStats.total ? `Showing a sample of ${fmt(d.leads.length)} leads` : undefined}
      action={<SearchBox className="w-72" placeholder="Search leads..." value={q} onChange={setQ} />}>
      {rows.length === 0 ? <p className="py-10 text-center text-[13px] text-slate-500">No leads to show yet.</p> : (
        <Table head={["Lead", "Company", "Title", "Status", "Step", "Opened", "Replied"]}>
          {rows.map((l) => (
            <tr key={l.email} className="hover:bg-slate-50/60">
              <Td><span className="font-medium text-slate-900">{l.name}</span><span className="block text-[11.5px] text-slate-500">{l.email}</span></Td>
              <Td>{l.company || "—"}</Td>
              <Td>{l.title || "—"}</Td>
              <Td><Badge tone={/repl/i.test(l.status) ? "green" : /complet/i.test(l.status) ? "sky" : /not/i.test(l.status) ? "slate" : "blue"}>{l.status.replace(/_/g, " ")}</Badge></Td>
              <Td>{l.step || "—"}</Td>
              <Td>{l.opened ? "Yes" : "—"}</Td>
              <Td>{l.replied ? "Yes" : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function Angles({ d }: { d: HeadCampaignDetail }) {
  if (d.angles.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
        <p className="text-[15px] font-semibold text-slate-800">No messaging angles yet</p>
        <p className="mt-1 text-[13px] text-slate-500">Angles appear here once they are added to this campaign&apos;s setup.</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 @min-[620px]:grid-cols-2 gap-5">
      {d.angles.map((a) => (
        <Card key={a.signal + a.angle} title={a.signal}>
          <p className="text-[13.5px] text-slate-700 leading-relaxed">{a.angle}</p>
          {(a.accounts > 0 || a.replyRate > 0) && (
            <div className="flex items-center gap-4 mt-3 text-[12.5px] text-slate-500">
              <span><b className="text-slate-800">{fmt(a.accounts)}</b> accounts</span>
              <span><b className="text-slate-800">{a.replyRate}%</b> reply rate</span>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function Sequences({ d }: { d: HeadCampaignDetail }) {
  if (d.sequences.length === 0) return <Card><p className="py-10 text-center text-[13px] text-slate-500">This campaign has no sequence steps yet.</p></Card>;
  return (
    <div className="space-y-4">
      {d.sequences.map((q) => (
        <Card key={q.step} title={`Step ${q.step}`} subtitle={q.step === 1 ? "Sent first" : `Wait ${q.delayDays} day${q.delayDays === 1 ? "" : "s"}`}>
          <p className="text-[13.5px] font-semibold text-slate-800">{q.subject || "(same thread)"}</p>
          <p className="text-[13px] text-slate-600 whitespace-pre-line mt-2 leading-relaxed">{q.body}</p>
        </Card>
      ))}
    </div>
  );
}

function SettingsTab({ d }: { d: HeadCampaignDetail }) {
  const st = d.settings;
  const rows: Array<[string, string]> = [
    ["Timezone", st.timezone], ["Sending days", st.days], ["Sending window", st.window],
    ["Daily new-lead limit", st.dailyLimit ? fmt(st.dailyLimit) : "—"], ["Track opens", st.trackOpens ? "On" : "Off"],
    ["Stop sequence on reply", st.stopOnReply ? "On" : "Off"],
  ];
  return (
    <div className="grid grid-cols-1 @min-[1060px]:grid-cols-2 gap-5">
      <Card title="Schedule & delivery">
        <ul className="divide-y divide-slate-100">
          {rows.map(([k, v]) => <li key={k} className="flex items-center justify-between py-2.5 text-[13.5px]"><span className="text-slate-500">{k}</span><span className="font-medium text-slate-800">{v}</span></li>)}
        </ul>
      </Card>
      <Card title="Sender mailboxes">
        {st.mailboxes.length === 0 ? <p className="text-[13px] text-slate-500">No mailboxes attached.</p> : (
          <ul className="space-y-2">{st.mailboxes.map((m) => <li key={m} className="flex items-center gap-2 text-[13.5px] text-slate-700"><Mail size={14} className="text-slate-400" />{m}</li>)}</ul>
        )}
      </Card>
    </div>
  );
}

function exportCsv(d: HeadCampaignDetail) {
  const lines = [
    ["Campaign", d.card.name], ["Campaign ID", d.card.number], ["Owner", d.card.owner],
    ["Leads contacted", String(d.totals.contacted)], ["Opened", String(d.totals.opened)], ["Replied", String(d.totals.replied)],
    ["Positive", String(d.totals.positive)], ["Bounced", String(d.totals.bounced)], ["Meetings", String(d.totals.meetings)], [],
    ["Date", "Sent", "Opened", "Clicked", "Replied", "Bounced"],
    ...d.daily.map((x) => [x.date, String(x.sent), String(x.opened), String(x.clicked), String(x.replied), String(x.bounced)]),
  ];
  const csv = lines.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${d.card.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-report.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function HeadCampaignDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const [d, setD] = useState<HeadCampaignDetail | null>(() => (isDemoCompanyUser(user) ? demoCampaignDetail(id) : null));
  const [error, setError] = useState("");
  const [tab, setTab] = useState("performance");
  const [menu, setMenu] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wizard, setWizard] = useState<{ smartleadCampaignId: number; initialSequences?: WizardSeqStep[]; initialLeads?: WizardLead[]; initialStatus?: string } | null>(null);
  const [opening, setOpening] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [note, setNote] = useState("");
  const router = useRouter();
  const inSdrView = isSdrUser(user);
  const demoCompany = isDemoCompanyUser(user);
  const isDemo = demoCompany && DEMO_HEAD_CAMPAIGNS.some((c) => c.id === id);
  const say = (t: string) => { setNote(t); window.setTimeout(() => setNote(""), 3500); };

  useEffect(() => {
    if (isDemo || !user?.email) return;
    let cancelled = false;
    const enc = encodeURIComponent(id);
    const who = `actor=${encodeURIComponent(user.email)}`;
    Promise.all([
      fetch(`/api/client-campaigns/${enc}?${who}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("Campaign not found")))),
      fetch(`/api/client-campaigns/${enc}/sequence-breakup?${who}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
      fetch(`/api/client-campaigns/${enc}/audience?${who}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ])
      .then(([detail, breakup, audience]) => { if (!cancelled) setD(fromReal(id, detail, breakup, audience, demoCompany)); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load this campaign"); });
    return () => { cancelled = true; };
  }, [id, isDemo, user?.email, reloadKey, demoCompany]);

  async function editInWizard() {
    if (!d) return;
    const card = d.card;
    if (isDemo) { say("This is a sample campaign, so it can't be edited."); return; }
    setOpening(true);
    try {
      let slId = /^\d+$/.test(card.number) ? Number(card.number) : 0;
      if (!slId) {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(id)}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user?.email || "", pushToSmartlead: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.campaign?.smartleadCampaignId) { say(data.error || "Couldn't open the campaign builder."); return; }
        slId = Number(data.campaign.smartleadCampaignId);
      }
      const seed = await loadWizardSeed({ localId: id, smartleadId: slId, actor: user?.email || "" });
      setWizard({ smartleadCampaignId: slId, ...seed, initialStatus: card.status === "draft" ? undefined : card.status });
    } finally {
      setOpening(false);
    }
  }

  if (error) {
    return (
      <Page>
        <Link href="/campaigns" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-6"><ArrowLeft size={16} />Back to Campaigns</Link>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-[14px] text-rose-700">{error}</div>
      </Page>
    );
  }
  if (!d) {
    return (
      <Page>
        <div className="skln h-8 w-72 rounded mb-4" />
        <div className="grid grid-cols-5 gap-4">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skln h-24 rounded-2xl" />)}</div>
      </Page>
    );
  }

  const c = d.card;
  const range = [longDate(c.startedAt), longDate(c.endsAt)].filter(Boolean).join(" – ");
  return (
    <Page>
      <Link href="/campaigns" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-3"><ArrowLeft size={16} />Back to Campaigns</Link>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[28px] font-bold text-slate-900 tracking-tight">{c.name}</h1>
            <Badge tone={c.status === "active" ? "green" : c.status === "paused" ? "orange" : c.status === "completed" ? "sky" : "slate"}>{c.status.toUpperCase()}</Badge>
          </div>
          <p className="text-[14px] text-slate-500 mt-1">
            Campaign ID: #{c.number}{c.owner ? <><span className="mx-3 text-slate-300">|</span>Owner: {c.owner}</> : null}{range ? <><span className="mx-3 text-slate-300">|</span>{range}</> : null}
          </p>
        </div>
        <div className="flex items-center gap-2 relative">
          <Button icon={Download} onClick={() => exportCsv(d)}>Export Report</Button>
          {/^\d+$/.test(c.number) && !isDemo && (
            <button type="button" onClick={() => setSettingsOpen(true)} title="Sequence, schedule, mailboxes, leads, status"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18]">
              <SettingsIcon size={15} />Settings
            </button>
          )}
          <Button icon={opening ? Loader2 : Pencil} onClick={() => { void editInWizard(); }}>{opening ? "Opening…" : "Edit Campaign"}</Button>
          <button type="button" onClick={() => setMenu((m) => !m)} className="w-10 h-10 rounded-xl border border-slate-200 bg-white grid place-items-center text-slate-600 hover:bg-slate-50"><MoreHorizontal size={17} /></button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-11 z-40 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
                {c.projectId && !inSdrView && (
                  <button type="button" onClick={() => { setMenu(false); void openSdrWorkspace({ actor: user?.email || "", projectId: c.projectId, path: `/campaigns/${encodeURIComponent(id)}`, navigate: (h) => router.push(h) }).then((err) => { if (err) say(err); }); }}
                    className="block w-full text-left px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">Open in SDR workspace</button>
                )}
                <Link href="/inbox" className="block px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">View replies in Inbox</Link>
                <button type="button" onClick={() => { setMenu(false); exportCsv(d); }} className="block w-full text-left px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">Download daily report</button>
              </div>
            </>
          )}
        </div>
      </div>

      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "performance", label: "Performance" },
          { key: "leads", label: `Lead List (${fmt(d.leadStats.total)})` },
          { key: "signals", label: "Signals & Angles" },
          { key: "templates", label: "Templates" },
          { key: "settings", label: "Settings" },
        ]}
      />

      {tab === "performance" && <Performance d={d} />}
      {tab === "leads" && <LeadList d={d} />}
      {tab === "signals" && <Angles d={d} />}
      {tab === "templates" && <Sequences d={d} />}
      {tab === "settings" && <SettingsTab d={d} />}
      {settingsOpen && /^\d+$/.test(c.number) && (
        <CampaignSettingsPanel smartleadCampaignId={Number(c.number)} campaignName={c.name} projectId={c.projectId} actorEmail={user?.email || ""}
          onClose={() => setSettingsOpen(false)} onChanged={() => setReloadKey((k) => k + 1)} />
      )}
      {wizard && (
        <CampaignSetupWizard
          smartleadCampaignId={wizard.smartleadCampaignId}
          campaignName={c.name}
          clientName={c.owner || ""}
          localCampaignId={id}
          initialSequences={wizard.initialSequences}
          initialLeads={wizard.initialLeads}
          initialStatus={wizard.initialStatus}
          projectId={c.projectId}
          actorEmail={user?.email || ""}
          enterprise
          onClose={() => setWizard(null)}
          onDone={() => setReloadKey((k) => k + 1)}
        />
      )}
      {note && <div className="fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl shadow-lg bg-slate-900 text-white text-[13px]">{note}</div>}
    </Page>
  );
}
