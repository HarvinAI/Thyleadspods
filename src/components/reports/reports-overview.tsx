"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, MessageSquare, ThumbsUp, Calendar, DollarSign, RefreshCw, Download, Loader2, Users as UsersIcon, Activity, Megaphone, FileText, Building2, AlertTriangle, Lightbulb, TrendingUp, Target } from "lucide-react";

type RangePreset = "7d" | "14d" | "30d" | "90d";

type Kpis = {
  emailsSent: number;
  openRate: number;
  replyRate: number;
  positiveReplyRate: number;
  meetingsBooked: number;
  pipelineGenerated: number;
};

type TrendSeries = {
  labels: string[];
  isoDates: string[];
  sent: number[];
  opens: number[];
  replies: number[];
  meetings: number[];
};

type DonutSlice = { label: string; value: number; color: string };

type AtAGlance = {
  activeCampaigns: number;
  totalAccounts: number;
  totalLeads: number;
  emailsInPipeline: number;
  bounced: number;
  unsubscribed: number;
};

type TopCampaign = {
  id: string | null;
  name: string;
  projectId: string;
  sent: number;
  replies: number;
  replyRate: number;
  positive: number;
  positiveRate: number;
  angles: string[];
};

type TopAngle = { angle: string; sent: number; replies: number; positive: number; replyRate: number; positiveRate: number };

type CampaignFull = {
  id: string | null;
  smartleadId: string;
  name: string;
  projectId: string;
  status: string;
  sent: number;
  opens: number;
  replies: number;
  positive: number;
  bounces: number;
  unsubs: number;
  openRate: number;
  replyRate: number;
  positiveRate: number;
  angles: string[];
};

type AccountsBreakdown = {
  total: number;
  byBand: { high: number; good: number; needs: number; low: number; none: number };
  byIndustry: Array<{ label: string; value: number }>;
  byLocation: Array<{ label: string; value: number }>;
  top: Array<{ domain: string; company: string; industry: string; location: string; finalScore: number | null; projectId: string }>;
};

type LeadsFunnel = { totalLeads: number; sent: number; opened: number; replied: number; positive: number; meetings: number };
type Persona = { key: string; label: string; count: number; sampleTitles: string[] };
type MeetingRow = { projectId: string; company: string; status: string; date: string };
type MeetingsConversion = { booked: number; completed: number; signupInitiated: number; signupCompleted: number; firstTransaction: number };
type StoryStep = { step: number; campaigns: number; sentEstimate: number; subjects: Array<{ subject: string; campaign: string }> };
type WeeklyTrend = { labels: string[]; sent: number[]; opens: number[]; replies: number[]; meetings: number[] };
type MemberRow = { rep: string; meetings: number; completed: number; scheduled: number; pipeline: number; signupCompleted: number; firstTransaction: number; noShow: number; notInterested: number; completionRate: number; conversionRate: number };
type ReplyTiming = { byHour: number[]; byDayOfWeek: number[]; avgLatencyHours: number; totalReplies: number; bestHour: number; bestDay: number; sources: { smartleadReplies: number; meetings: number } };
type TimingBucket = { label: string; total: number; byHour: number[]; byDayOfWeek: number[]; bestHour: number; bestDay: number };
type WinningPlay = {
  projectId: string;
  clientName: string;
  persona: string;
  responses: number;
  bestHour: number;
  bestDay: number;
  recommendedSubject: string | null;
  recommendedSubjectCampaign: string | null;
  recommendedSubjectReplyRate: number | null;
  confidence: "high" | "medium" | "low";
};
type TopSubject = { subject: string; sent: number; opened: number; replied: number; openRate: number; replyRate: number; campaigns: string[] };

type ReportPayload = {
  projectId: string | null;
  projectName: string;
  range: RangePreset;
  days: number;
  from: string;
  to: string;
  kpis: Kpis;
  trend: TrendSeries;
  weeklyTrend: WeeklyTrend;
  repliesByOutcome: DonutSlice[];
  meetingsByOutcome: DonutSlice[];
  atAGlance: AtAGlance;
  topCampaigns: TopCampaign[];
  topAngles: TopAngle[];
  campaignsFull: CampaignFull[];
  accountsBreakdown: AccountsBreakdown;
  leadsFunnel: LeadsFunnel;
  leadsByCompany: Array<{ label: string; value: number }>;
  personas: Persona[];
  meetingsList: MeetingRow[];
  meetingsConversion: MeetingsConversion;
  stories: StoryStep[];
  members: MemberRow[];
  replyTiming: ReplyTiming;
  topSubjects: TopSubject[];
  smartleadConfigured: boolean;
  campaignsTracked: number;
  campaignsTotal?: number;
  truncated?: boolean;
  clientNameFilter?: string | null;
  availableClients?: string[];
  timingByIndustry?: TimingBucket[];
  timingByPersona?: TimingBucket[];
  winningPlays?: WinningPlay[];
};

type Tab = "summary" | "campaigns" | "accounts" | "leads" | "personas" | "angles" | "stories" | "meetings" | "trends";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "summary", label: "Summary" },
  { key: "campaigns", label: "Campaigns" },
  { key: "accounts", label: "Accounts" },
  { key: "leads", label: "Leads" },
  { key: "personas", label: "Personas" },
  { key: "angles", label: "Angles" },
  { key: "stories", label: "Stories" },
  { key: "meetings", label: "Meetings" },
  { key: "trends", label: "Trends" },
];

const RANGE_OPTIONS: Array<{ value: RangePreset; label: string }> = [
  { value: "7d", label: "Last 7 days" },
  { value: "14d", label: "Last 14 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
];

function fmtInt(n: number): string {
  return n.toLocaleString();
}

function fmtPct(n: number): string {
  return `${n.toFixed(n < 10 ? 1 : 1)}%`;
}

function relativeTime(ts: number | null): string {
  if (!ts) return "just now";
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

function ClientAvatar({ name, logoUrl, websiteUrl, size = 44 }: { name: string; logoUrl?: string; websiteUrl?: string; size?: number }) {
  const domain = (websiteUrl || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim();
  const sources = [
    ...(logoUrl ? [logoUrl] : []),
    ...(domain ? [`https://logo.clearbit.com/${domain}`, `https://www.google.com/s2/favicons?domain=${domain}&sz=128`] : []),
  ];
  const [idx, setIdx] = useState(0);
  const [failed, setFailed] = useState(false);
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  if (sources.length === 0 || failed) {
    return (
      <span className="rounded-2xl bg-gradient-to-br from-[#FEF3EE] to-[#FDDECB] text-[#C94C1E] flex items-center justify-center font-bold shrink-0 shadow-sm" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} title={name}>{initial}</span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={sources[idx]} alt={name} width={size} height={size} title={name} className="rounded-2xl object-contain bg-white border border-slate-200 shrink-0 shadow-sm" onError={() => { if (idx < sources.length - 1) setIdx(idx + 1); else setFailed(true); }} />;
}

export default function ReportsOverview({ projectId, title, subtitle, actorEmail, embedded = false, clientName, logoUrl, websiteUrl }: { projectId?: string; title?: string; subtitle?: string; actorEmail?: string; embedded?: boolean; clientName?: string; logoUrl?: string; websiteUrl?: string }) {
  const router = useRouter();
  const [range, setRange] = useState<RangePreset>("30d");
  const [tab, setTab] = useState<Tab>("summary");
  const [data, setData] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [computedAt, setComputedAt] = useState<number | null>(null);
  const [clientFilter, setClientFilter] = useState<string>("");
  const cacheRef = useRef<Map<string, ReportPayload>>(new Map());
  const retryRef = useRef(0);

  const cacheKey = `${range}|${clientFilter}`;

  const load = useCallback(async (opts?: { background?: boolean }) => {
    const bg = opts?.background ?? false;
    if (bg) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (projectId) params.set("projectId", projectId);
      params.set("range", range);
      if (actorEmail) params.set("actor", actorEmail);
      if (!projectId && clientFilter) params.set("clientName", clientFilter);
      const res = await fetch(`/api/reports/overview?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load report");
      cacheRef.current.set(`${range}|${clientFilter}`, json);
      setData(json);
      setStale(!!json._stale);
      setComputedAt(typeof json._computedAt === "number" ? json._computedAt : Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [projectId, range, clientFilter, actorEmail]);

  // Show a cached snapshot for this range instantly (no blank screen), then
  // refresh it in the background. Only the very first, uncached view spins.
  useEffect(() => {
    const cached = cacheRef.current.get(cacheKey);
    if (cached) { setData(cached); setLoading(false); void load({ background: true }); }
    else { setData(null); void load({ background: false }); }
    retryRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, range, clientFilter]);

  // The server serves a slightly stale snapshot while it recomputes in the
  // background; pull the fresh numbers in a moment (bounded retries).
  useEffect(() => {
    if (!stale || retryRef.current >= 4) return;
    const t = setTimeout(() => { retryRef.current += 1; void load({ background: true }); }, 4000);
    return () => clearTimeout(t);
  }, [stale, load]);

  function exportReport() {
    if (!data) return;
    const rows: string[][] = [];
    rows.push(["Metric", "Value"]);
    rows.push(["Range", `${data.from} → ${data.to}`]);
    rows.push(["Emails Sent", String(data.kpis.emailsSent)]);
    rows.push(["Reply Rate (%)", String(data.kpis.replyRate)]);
    rows.push(["Positive Reply Rate (%)", String(data.kpis.positiveReplyRate)]);
    rows.push(["Meetings Booked", String(data.kpis.meetingsBooked)]);
    rows.push(["Pipeline (in-progress)", String(data.kpis.pipelineGenerated)]);
    rows.push([]);
    rows.push(["Top Campaigns", "Sent", "Reply Rate %", "Positive %"]);
    for (const c of data.topCampaigns) rows.push([c.name, String(c.sent), String(c.replyRate), String(c.positiveRate)]);
    const csv = rows.map((r) => r.map((cell) => { const s = String(cell ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `report_${data.projectName.replace(/\s+/g, "_")}_${data.from}_to_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const headerTitle = title || (projectId ? `${data?.projectName || "Client"} Report` : "Master Report");
  const headerSub = subtitle || "Performance and insights across your outbound campaigns";

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3 min-w-0">
            {projectId ? (
              <ClientAvatar name={clientName || data?.projectName || "Client"} logoUrl={logoUrl} websiteUrl={websiteUrl} />
            ) : (
              <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FEF3EE] to-[#FDDECB] text-[#C94C1E] flex items-center justify-center shrink-0 shadow-sm"><TrendingUp size={20} /></span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">{headerTitle}</h1>
                {data && <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-[#FEF3EE] text-[#C94C1E]">{data.campaignsTracked} campaign{data.campaignsTracked === 1 ? "" : "s"}</span>}
              </div>
              <p className="text-[12px] text-slate-500 mt-0.5">{headerSub}{data && <span className="text-slate-400"> · {data.from} → {data.to}</span>}</p>
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                {refreshing ? (
                  <span className="inline-flex items-center gap-1.5 text-slate-400"><Loader2 size={11} className="animate-spin" /> Updating…</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-400"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Updated {relativeTime(computedAt)}</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {!projectId && data?.availableClients && data.availableClients.length > 0 && (
              <select
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                className="px-2.5 py-1.5 text-[11.5px] font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]"
                title="Scope this report to a specific client"
              >
                <option value="">All clients</option>
                {data.availableClients.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            )}
            <button onClick={exportReport} disabled={!data} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
              <Download size={12} /> Export
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 flex-wrap border-t border-slate-100 pt-3.5">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Period</span>
            <div className="inline-flex items-center bg-slate-100 rounded-lg p-0.5">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setRange(opt.value)}
                  className={`px-3 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${
                    range === opt.value ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {opt.label.replace("Last ", "")}
                </button>
              ))}
            </div>
          </div>
          <button onClick={() => load({ background: true })} disabled={loading || refreshing} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg disabled:opacity-50" title="Refresh now">
            <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <nav className="flex items-center gap-1 overflow-x-auto bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors whitespace-nowrap ${
                active ? "bg-[#C94C1E] text-white shadow-sm" : "text-slate-500 hover:text-slate-800 hover:bg-slate-100"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {loading && !data ? (
        <ReportsGatheringLoader />
      ) : error && !data ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      ) : !data ? null : tab === "summary" ? (
        <SummaryTab data={data} onOpenCampaign={(projectId, localId) => {
          if (embedded) return;
          if (localId && projectId) router.push(`/client/${projectId}/campaigns/${localId}`);
        }} />
      ) : tab === "campaigns" ? (
        <CampaignsTab data={data} onOpenCampaign={(projectId, localId) => {
          if (embedded) return;
          if (localId && projectId) router.push(`/client/${projectId}/campaigns/${localId}`);
        }} />
      ) : tab === "accounts" ? (
        <AccountsTab data={data} onOpen={(pid) => { if (!embedded) router.push(`/client/${pid}?tab=accounts`); }} />
      ) : tab === "leads" ? (
        <LeadsTab data={data} />
      ) : tab === "personas" ? (
        <PersonasTab data={data} />
      ) : tab === "angles" ? (
        <AnglesTab data={data} />
      ) : tab === "stories" ? (
        <StoriesTab data={data} />
      ) : tab === "meetings" ? (
        <MeetingsTab data={data} onOpenClient={(pid) => { if (!embedded) router.push(`/client/${pid}`); }} />
      ) : tab === "trends" ? (
        <TrendsTab data={data} />
      ) : null}

      {!data?.smartleadConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-800 inline-flex items-center gap-1.5">
          <AlertTriangle size={11} /> Engagement analytics are not configured yet — metrics show zeros until the sending engine is connected.
        </div>
      )}
      {data?.truncated && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12px] text-amber-800 inline-flex items-center gap-1.5">
          <AlertTriangle size={11} /> Showing the top {data.campaignsTracked} of {data.campaignsTotal} linked campaigns to stay within the request budget. Open a client to see all of theirs.
        </div>
      )}
    </div>
  );
}

function SummaryTab({ data, onOpenCampaign }: { data: ReportPayload; onOpenCampaign: (projectId: string, localId: string | null) => void }) {
  const kpis = data.kpis;
  const tiles = [
    { label: "Emails Sent", value: fmtInt(kpis.emailsSent), hint: "in this period", accent: "indigo" as const, icon: Send },
    { label: "Reply Rate", value: fmtPct(kpis.replyRate), hint: "replied of sent", accent: "violet" as const, icon: MessageSquare },
    { label: "Positive Reply Rate", value: fmtPct(kpis.positiveReplyRate), hint: "interested of sent", accent: "emerald" as const, icon: ThumbsUp },
    { label: "Meetings Booked", value: fmtInt(kpis.meetingsBooked), hint: "from replies", accent: "amber" as const, icon: Calendar },
    { label: "In Pipeline", value: fmtInt(kpis.pipelineGenerated), hint: "queued, not yet sent", accent: "rose" as const, icon: DollarSign },
  ];

  return (
    <div className="space-y-4">
      <TabHead
        icon={Activity}
        title="Summary"
        desc="The headline numbers for this period — how much you sent and what came back."
        takeaway={<>You sent <strong className="font-bold text-slate-900">{fmtInt(kpis.emailsSent)}</strong> emails, got a <strong className="font-bold text-slate-900">{fmtPct(kpis.replyRate)}</strong> reply rate{kpis.positiveReplyRate > 0 ? <> (<strong className="font-bold text-emerald-700">{fmtPct(kpis.positiveReplyRate)}</strong> positive)</> : null}, and booked <strong className="font-bold text-slate-900">{fmtInt(kpis.meetingsBooked)}</strong> meeting{kpis.meetingsBooked === 1 ? "" : "s"}.</>}
      />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {tiles.map((t) => <KpiCard key={t.label} {...t} />)}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-1 h-7 bg-[#C94C1E] rounded-full" />
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">Performance Trend</h3>
              <p className="text-[11px] text-slate-500">Sent · Replies · Meetings per day · hover for detail</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-[11px] flex-wrap justify-end">
            <Legend color="#C94C1E" label="Sent" />
            <Legend color="#10b981" label="Replies" />
            <Legend color="#f59e0b" label="Meetings" />
          </div>
        </div>
        <TrendLineChart series={data.trend} />
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-1 h-7 bg-[#C94C1E] rounded-full" />
          <div>
            <h3 className="text-[15px] font-bold text-slate-900">Outcome Breakdown</h3>
            <p className="text-[11px] text-slate-500">Where your replies and booked meetings landed · hover a slice for its share</p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 md:divide-x divide-slate-100">
          <div className="md:pr-2">
            <p className="text-[12px] font-bold text-slate-700 mb-1">Replies</p>
            <Donut data={data.repliesByOutcome} centerLabel="Total Replies" />
          </div>
          <div className="md:pl-6">
            <p className="text-[12px] font-bold text-slate-700 mb-1">Meetings</p>
            {data.meetingsByOutcome.length === 0 ? (
              <div className="h-[200px] flex items-center justify-center text-[11.5px] text-slate-400">No meetings logged in range.</div>
            ) : (
              <Donut data={data.meetingsByOutcome} centerLabel="Total Meetings" />
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-bold text-slate-900">Top Performing Campaigns</h3>
            <span className="text-[10.5px] text-slate-400">By reply rate</span>
          </div>
          {data.topCampaigns.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-slate-400">No campaigns with engagement data yet.</div>
          ) : (
            <table className="w-full text-[12px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2">Campaign</th>
                  <th className="text-right py-2">Sent</th>
                  <th className="text-right py-2">Reply %</th>
                  <th className="text-right py-2">Positive %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.topCampaigns.map((c) => (
                  <tr key={`${c.projectId}-${c.id || c.name}`} className="hover:bg-slate-50/60">
                    <td className="py-2">
                      <button
                        onClick={() => onOpenCampaign(c.projectId, c.id)}
                        disabled={!c.id}
                        className="text-left text-slate-800 hover:text-[#C94C1E] disabled:text-slate-700 disabled:hover:text-slate-700 truncate inline-block max-w-[260px]"
                        title={c.name}
                      >
                        {c.name}
                      </button>
                      {c.angles.length > 0 && <p className="text-[10px] text-slate-400 truncate">{c.angles.join(" · ")}</p>}
                    </td>
                    <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(c.sent)}</td>
                    <td className="py-2 text-right tabular-nums">
                      <ScorePillNumeric value={c.replyRate} formatter={(v) => fmtPct(v)} />
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      <ScorePillNumeric value={c.positiveRate} formatter={(v) => fmtPct(v)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-[14px] font-bold text-slate-900 mb-1">At a Glance</h3>
          <p className="text-[10.5px] text-slate-400 mb-3">Live totals across this client&apos;s pipeline</p>
          <ul className="space-y-2 text-[12px]">
            <GlanceRow icon={Megaphone} label="Active Campaigns" value={data.atAGlance.activeCampaigns} />
            <GlanceRow icon={Building2} label="Total Accounts" value={data.atAGlance.totalAccounts} />
            <GlanceRow icon={UsersIcon} label="Total Leads" value={data.atAGlance.totalLeads} />
            <GlanceRow icon={Send} label="In Pipeline (un-sent)" value={data.atAGlance.emailsInPipeline} />
            <GlanceRow icon={Activity} label="Bounced" value={data.atAGlance.bounced} />
            <GlanceRow icon={FileText} label="Unsubscribed" value={data.atAGlance.unsubscribed} />
          </ul>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, hint, accent, icon: Icon }: { label: string; value: string; hint?: string; accent: "violet" | "indigo" | "sky" | "emerald" | "amber" | "rose"; icon: React.ComponentType<{ size?: number; className?: string }> }) {
  const accentMap: Record<string, string> = {
    violet: "bg-[#FEF3EE] text-[#832F13]",
    indigo: "bg-[#FEF3EE] text-[#832F13]",
    sky: "bg-sky-50 text-sky-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    rose: "bg-rose-50 text-rose-700",
  };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm hover:shadow-md hover:border-slate-300 transition-all">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${accentMap[accent]}`}><Icon size={13} /></span>
      </div>
      <p className="text-[26px] font-extrabold text-slate-900 tabular-nums leading-none mt-2.5">{value}</p>
      {hint && <p className="text-[10.5px] text-slate-400 mt-1.5">{hint}</p>}
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return <span className="inline-flex items-center gap-1 text-slate-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} /> {label}</span>;
}

function GlanceRow({ icon: Icon, label, value, suffix }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: number; suffix?: string }) {
  return (
    <li className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-b-0">
      <span className="inline-flex items-center gap-2 text-slate-600">
        <Icon size={12} className="text-slate-400" />
        {label}
      </span>
      <span className="tabular-nums font-bold text-slate-900">{suffix === "%" ? value.toFixed(1) : fmtInt(value)}{suffix || ""}</span>
    </li>
  );
}

function ScorePillNumeric({ value, formatter }: { value: number; formatter: (v: number) => string }) {
  const cls =
    value >= 10 ? "bg-emerald-50 text-emerald-700"
    : value >= 5 ? "bg-sky-50 text-sky-700"
    : value >= 2 ? "bg-amber-50 text-amber-700"
    : "bg-slate-50 text-slate-500";
  return <span className={`inline-flex items-center justify-center min-w-[44px] px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${cls}`}>{formatter(value)}</span>;
}

function TrendLineChart({ series }: { series: TrendSeries }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (series.labels.length === 0) return <div className="h-[260px] flex items-center justify-center text-[11.5px] text-slate-400">No data.</div>;
  const all = [...series.sent, ...series.replies, ...series.meetings];
  const sum = all.reduce((a, b) => a + b, 0);
  if (sum === 0) return <div className="h-[260px] flex items-center justify-center text-[11.5px] text-slate-400">No activity in selected range.</div>;
  const w = 980, h = 220, padL = 34, padR = 16, padT = 16, padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const max = Math.max(1, ...all);
  const n = series.labels.length;
  const xFor = (i: number) => padL + (i / Math.max(1, n - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - (v / max) * innerH;
  const pts = (arr: number[]): Array<[number, number]> => arr.map((v, i) => [xFor(i), yFor(v)]);
  const lineD = (arr: number[]) => smoothLine(pts(arr));
  const areaD = (arr: number[]) => `${lineD(arr)} L${xFor(n - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${xFor(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
  const lines: Array<{ key: keyof Pick<TrendSeries, "sent" | "replies" | "meetings">; color: string; label: string }> = [
    { key: "sent", color: "#C94C1E", label: "Sent" },
    { key: "replies", color: "#10b981", label: "Replies" },
    { key: "meetings", color: "#f59e0b", label: "Meetings" },
  ];
  const ticks = 4;
  const band = innerW / Math.max(1, n - 1);
  const tw = 150, th = 26 + lines.length * 17;
  const tx = hovered === null ? 0 : Math.min(Math.max(xFor(hovered) - tw / 2, 4), w - tw - 4);
  const ty = padT + 6;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" onMouseLeave={() => setHovered(null)}>
      <defs>
        {lines.map((l) => (
          <linearGradient key={l.key} id={`trend-${l.key}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={l.color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={l.color} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const y = padT + (i / ticks) * innerH;
        const value = Math.round(max - (i / ticks) * max);
        return (
          <g key={i}>
            <line x1={padL} x2={padL + innerW} y1={y} y2={y} stroke="#eef2f7" strokeDasharray="3 4" />
            <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="9.5" fill="#94a3b8">{value}</text>
          </g>
        );
      })}
      {series.labels.map((lbl, i) => {
        const step = Math.ceil(n / 8);
        return i % step === 0 ? <text key={i} x={xFor(i)} y={padT + innerH + 16} fontSize="9.5" fill={hovered === i ? "#0f172a" : "#94a3b8"} fontWeight={hovered === i ? 700 : 400} textAnchor="middle">{lbl}</text> : null;
      })}
      {lines.map((l) => <path key={`a-${l.key}`} d={areaD(series[l.key])} fill={`url(#trend-${l.key})`} stroke="none" />)}
      {lines.map((l) => <path key={l.key} d={lineD(series[l.key])} fill="none" stroke={l.color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />)}
      {hovered !== null && (
        <g>
          <line x1={xFor(hovered)} x2={xFor(hovered)} y1={padT} y2={padT + innerH} stroke="#cbd5e1" strokeDasharray="4 4" />
          {lines.map((l) => (
            <g key={`hv-${l.key}`}>
              <circle cx={xFor(hovered)} cy={yFor(series[l.key][hovered])} r={6} fill={l.color} opacity={0.16} />
              <circle cx={xFor(hovered)} cy={yFor(series[l.key][hovered])} r={3.6} fill={l.color} stroke="#fff" strokeWidth={1.6} />
            </g>
          ))}
          <rect x={tx} y={ty} width={tw} height={th} rx={9} fill="#ffffff" stroke="#e2e8f0" strokeWidth={1} />
          <text x={tx + 11} y={ty + 17} fontSize="10.5" fontWeight={700} fill="#0f172a">{series.labels[hovered]}</text>
          {lines.map((l, li) => (
            <g key={`tt-${l.key}`}>
              <circle cx={tx + 14} cy={ty + 31 + li * 17} r={3.2} fill={l.color} />
              <text x={tx + 23} y={ty + 34 + li * 17} fontSize="9.5" fill="#64748b">{l.label}</text>
              <text x={tx + tw - 11} y={ty + 34 + li * 17} fontSize="10" fontWeight={700} fill="#0f172a" textAnchor="end">{fmtInt(series[l.key][hovered])}</text>
            </g>
          ))}
        </g>
      )}
      {series.labels.map((_, i) => <rect key={`band-${i}`} x={xFor(i) - band / 2} y={padT} width={band} height={innerH} fill="transparent" onMouseEnter={() => setHovered(i)} />)}
    </svg>
  );
}

function smoothLine(pts: Array<[number, number]>): string {
  if (pts.length === 0) return "";
  if (pts.length < 3) return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function annularArc(cx: number, cy: number, rOuter: number, rInner: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const xo0 = cx + rOuter * Math.cos(a0), yo0 = cy + rOuter * Math.sin(a0);
  const xo1 = cx + rOuter * Math.cos(a1), yo1 = cy + rOuter * Math.sin(a1);
  const xi1 = cx + rInner * Math.cos(a1), yi1 = cy + rInner * Math.sin(a1);
  const xi0 = cx + rInner * Math.cos(a0), yi0 = cy + rInner * Math.sin(a0);
  return `M${xo0.toFixed(2)},${yo0.toFixed(2)} A${rOuter},${rOuter} 0 ${large} 1 ${xo1.toFixed(2)},${yo1.toFixed(2)} L${xi1.toFixed(2)},${yi1.toFixed(2)} A${rInner},${rInner} 0 ${large} 0 ${xi0.toFixed(2)},${yi0.toFixed(2)} Z`;
}

function Donut({ data, centerLabel }: { data: DonutSlice[]; centerLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const size = 200, cx = size / 2, cy = size / 2, rOuter = 92, rInner = 58;
  const TWO = Math.PI * 2;
  const GAP = total > 0 ? 0.022 : 0;
  const fracs = data.map((d) => (total ? d.value / total : 0));
  const segs = data.map((d, i) => {
    const startFrac = fracs.slice(0, i).reduce((s, v) => s + v, 0);
    const frac = fracs[i];
    const start = -Math.PI / 2 + startFrac * TWO;
    const end = start + frac * TWO;
    return { ...d, i, frac, start, end, mid: (start + end) / 2, pct: total ? Math.round(frac * 100) : 0 };
  });
  const active = hover != null ? segs[hover] : null;
  const pad = 30;
  return (
    <div className="w-full">
      <svg viewBox={`${-pad} ${-pad} ${size + pad * 2} ${size + pad * 2}`} className="w-full max-w-[280px] mx-auto h-auto block" onMouseLeave={() => setHover(null)}>
        <circle cx={cx} cy={cy} r={(rOuter + rInner) / 2} stroke="#eef2f7" strokeWidth={rOuter - rInner} fill="none" />
        {total > 0 && segs.map((s) => {
          if (s.frac <= 0) return null;
          const isActive = hover === s.i;
          const dim = hover != null && !isActive;
          const ro = isActive ? rOuter + 5 : rOuter;
          const a0 = s.start + GAP / 2, a1 = Math.max(s.start + GAP / 2, s.end - GAP / 2);
          return (
            <path
              key={s.label}
              d={annularArc(cx, cy, ro, rInner, a0, a1)}
              fill={s.color}
              opacity={dim ? 0.32 : 1}
              onMouseEnter={() => setHover(s.i)}
              style={{ transition: "opacity .15s" }}
            />
          );
        })}
        {total > 0 && segs.filter((s) => s.pct >= 6).map((s) => {
          const lr = rOuter + 6;
          const lx = cx + lr * Math.cos(s.mid), ly = cy + lr * Math.sin(s.mid);
          const px = cx + (rOuter + 20) * Math.cos(s.mid), py = cy + (rOuter + 20) * Math.sin(s.mid);
          const right = Math.cos(s.mid) >= 0;
          const label = fmtInt(s.value);
          const w = Math.max(20, label.length * 6.5 + 12);
          const rx = right ? px : px - w;
          return (
            <g key={`lbl-${s.label}`} opacity={hover != null && hover !== s.i ? 0.35 : 1} style={{ transition: "opacity .15s" }}>
              <line x1={lx} y1={ly} x2={px} y2={py} stroke={s.color} strokeWidth={1.2} />
              <rect x={rx} y={py - 9} width={w} height={18} rx={9} fill={s.color} />
              <text x={rx + w / 2} y={py + 3.5} textAnchor="middle" fontSize="10" fontWeight={700} fill="#fff">{label}</text>
            </g>
          );
        })}
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="26" fontWeight={800} fill="#0f172a">{fmtInt(active ? active.value : total)}</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="10" fill="#64748b">{active ? `${active.label} · ${active.pct}%` : centerLabel}</text>
      </svg>
      <ul className="mt-3 space-y-1">
        {segs.map((s) => (
          <li
            key={s.label}
            onMouseEnter={() => setHover(s.i)}
            onMouseLeave={() => setHover(null)}
            className={`flex items-center justify-between text-[11.5px] rounded-md px-2 py-1 cursor-default transition-colors ${hover === s.i ? "bg-slate-50" : ""}`}
          >
            <span className="flex items-center gap-1.5 min-w-0"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} /><span className="text-slate-700 truncate">{s.label}</span></span>
            <span className="flex items-center gap-2 shrink-0"><span className="text-[10px] text-slate-400 tabular-nums">{s.pct}%</span><span className="tabular-nums font-bold text-slate-900 w-10 text-right">{fmtInt(s.value)}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusBadgeMini({ status }: { status: string }) {
  const map: Record<string, string> = {
    active: "bg-emerald-50 text-emerald-700",
    planning: "bg-slate-100 text-slate-600",
    paused: "bg-amber-50 text-amber-700",
    completed: "bg-sky-50 text-sky-700",
    stopped: "bg-rose-50 text-rose-700",
    drafted: "bg-slate-100 text-slate-600",
    archived: "bg-slate-100 text-slate-500",
  };
  const cls = map[status] || map.planning;
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${cls}`}>{status}</span>;
}

function CampaignsTab({ data, onOpenCampaign }: { data: ReportPayload; onOpenCampaign: (projectId: string, localId: string | null) => void }) {
  const [sort, setSort] = useState<"replyRate" | "positiveRate" | "sent" | "name">("replyRate");
  const sorted = useMemo(() => {
    const out = [...data.campaignsFull];
    if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "sent") out.sort((a, b) => b.sent - a.sent);
    else if (sort === "positiveRate") out.sort((a, b) => b.positiveRate - a.positiveRate || b.sent - a.sent);
    else out.sort((a, b) => b.replyRate - a.replyRate || b.sent - a.sent);
    return out;
  }, [data.campaignsFull, sort]);

  const totalSent = useMemo(() => data.campaignsFull.reduce((s, c) => s + c.sent, 0), [data.campaignsFull]);
  const bestCampaign = useMemo(() => [...data.campaignsFull].filter((c) => c.sent > 0).sort((a, b) => b.replyRate - a.replyRate)[0] || null, [data.campaignsFull]);

  if (sorted.length === 0) {
    return <EmptyState icon={Activity} title="No campaigns yet" hint="Link a campaign to a client to see metrics here." />;
  }
  return (
    <div className="space-y-3">
      <TabHead
        icon={Megaphone}
        title="Campaigns"
        desc="Every campaign side by side — volume sent, and how many replied, went positive, bounced, or unsubscribed."
        takeaway={<><strong className="font-bold text-slate-900">{sorted.length}</strong> campaign{sorted.length === 1 ? "" : "s"} sent <strong className="font-bold text-slate-900">{fmtInt(totalSent)}</strong> emails.{bestCampaign ? <> Best performer: <strong className="font-bold text-slate-900">{bestCampaign.name}</strong> at <strong className="font-bold text-emerald-700">{fmtPct(bestCampaign.replyRate)}</strong> reply rate.</> : null}</>}
      />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="text-[13px] font-bold text-slate-900">All campaigns ({sorted.length})</h3>
        <div className="inline-flex items-center gap-1">
          <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Sort</label>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="px-2 py-1 text-[11.5px] bg-white border border-slate-200 rounded-lg">
            <option value="replyRate">Reply Rate</option>
            <option value="positiveRate">Positive Rate</option>
            <option value="sent">Volume (Sent)</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
              <tr className="border-b border-slate-200">
                <th className="text-left px-3 py-2.5">Campaign</th>
                <th className="text-left px-3 py-2.5">Status</th>
                <th className="text-right px-3 py-2.5">Sent</th>
                <th className="text-right px-3 py-2.5">Reply %</th>
                <th className="text-right px-3 py-2.5">Positive %</th>
                <th className="text-right px-3 py-2.5">Bounces</th>
                <th className="text-right px-3 py-2.5">Unsubs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map((c) => (
                <tr key={`${c.projectId}-${c.id || c.smartleadId}`} className="hover:bg-slate-50/60">
                  <td className="px-3 py-2.5">
                    <button onClick={() => onOpenCampaign(c.projectId, c.id)} disabled={!c.id} className="text-left text-slate-900 hover:text-[#C94C1E] disabled:hover:text-slate-900 truncate inline-block max-w-[280px]" title={c.name}>{c.name}</button>
                    {c.angles.length > 0 && <p className="text-[10px] text-slate-400 truncate">{c.angles.join(" · ")}</p>}
                  </td>
                  <td className="px-3 py-2.5"><StatusBadgeMini status={c.status} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{fmtInt(c.sent)}</td>
                  <td className="px-3 py-2.5 text-right"><ScorePillNumeric value={c.replyRate} formatter={fmtPct} /></td>
                  <td className="px-3 py-2.5 text-right"><ScorePillNumeric value={c.positiveRate} formatter={fmtPct} /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{fmtInt(c.bounces)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{fmtInt(c.unsubs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AccountsTab({ data, onOpen }: { data: ReportPayload; onOpen: (projectId: string) => void }) {
  const b = data.accountsBreakdown;
  if (b.total === 0) {
    return <EmptyState icon={Building2} title="No accounts yet" hint="Upload accounts or connect a Google Sheet for a client to see this tab." />;
  }
  const bandTiles = [
    { label: "High Priority", value: b.byBand.high, color: "bg-emerald-50 text-emerald-700" },
    { label: "Good Fit", value: b.byBand.good, color: "bg-sky-50 text-sky-700" },
    { label: "Needs Attention", value: b.byBand.needs, color: "bg-amber-50 text-amber-700" },
    { label: "Low Priority", value: b.byBand.low, color: "bg-rose-50 text-rose-700" },
    { label: "Unscored", value: b.byBand.none, color: "bg-slate-100 text-slate-600" },
  ];
  const strongFit = b.byBand.high + b.byBand.good;
  const strongPct = b.total ? Math.round((strongFit / b.total) * 100) : 0;
  const topIndustry = b.byIndustry[0];
  return (
    <div className="space-y-3">
      <TabHead
        icon={Building2}
        title="Accounts"
        desc="Your target companies, grouped by fit score — plus how they split by industry and location."
        takeaway={<><strong className="font-bold text-slate-900">{fmtInt(b.total)}</strong> accounts — <strong className="font-bold text-emerald-700">{fmtInt(strongFit)}</strong> are strong-fit (<strong className="font-bold text-slate-900">{strongPct}%</strong> High Priority or Good Fit).{topIndustry ? <> Biggest industry: <strong className="font-bold text-slate-900">{topIndustry.label}</strong>.</> : null}</>}
      />
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {bandTiles.map((t) => (
          <div key={t.label} className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{t.label}</p>
            <p className="text-[20px] font-bold tabular-nums text-slate-900 mt-1">{fmtInt(t.value)}</p>
            <span className={`mt-1 inline-block px-2 py-0.5 rounded text-[10px] font-bold ${t.color}`}>{b.total ? `${Math.round((t.value / b.total) * 100)}%` : "0%"}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-900 mb-2">By Industry</h3>
          <BarList items={b.byIndustry} />
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-900 mb-2">By Location</h3>
          <BarList items={b.byLocation} />
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-900 mb-2">Top Accounts (by Final Score)</h3>
          <ul className="space-y-1.5 max-h-[260px] overflow-y-auto">
            {b.top.map((a) => (
              <li key={`${a.projectId}-${a.domain}`} className="flex items-center justify-between gap-2 text-[12px]">
                <button onClick={() => onOpen(a.projectId)} className="text-left text-slate-700 hover:text-[#C94C1E] truncate">{a.company || a.domain}</button>
                {a.finalScore != null && <ScorePillNumeric value={a.finalScore} formatter={(v) => String(Math.round(v))} />}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function LeadsTab({ data }: { data: ReportPayload }) {
  const f = data.leadsFunnel;
  const steps = [
    { label: "Total Leads", value: f.totalLeads, color: "#94a3b8" },
    { label: "Sent", value: f.sent, color: "#C94C1E" },
    { label: "Replied", value: f.replied, color: "#10b981" },
    { label: "Positive", value: f.positive, color: "#22c55e" },
    { label: "Meetings", value: f.meetings, color: "#f59e0b" },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  const replyOfSent = f.sent ? Math.round((f.replied / f.sent) * 1000) / 10 : 0;
  const posOfReplied = f.replied ? Math.round((f.positive / f.replied) * 1000) / 10 : 0;
  const mtgOfPositive = f.positive ? Math.round((f.meetings / f.positive) * 1000) / 10 : 0;
  const rates = [
    { label: "Reply rate", sub: "of emails sent", value: replyOfSent, color: "#10b981" },
    { label: "Positive rate", sub: "of replies", value: posOfReplied, color: "#22c55e" },
    { label: "Meeting rate", sub: "of positives", value: mtgOfPositive, color: "#f59e0b" },
  ];
  const weakest = useMemo(() => {
    const hops = steps.slice(1).map((s, i) => ({ from: steps[i].label, to: s.label, rate: steps[i].value ? (s.value / steps[i].value) * 100 : 0, prev: steps[i].value }));
    return hops.filter((h) => h.prev > 0).sort((a, b) => a.rate - b.rate)[0] || null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.totalLeads, f.sent, f.replied, f.positive, f.meetings]);
  return (
    <div className="space-y-3">
      <TabHead
        icon={UsersIcon}
        title="Leads"
        desc="How your leads move from uploaded, to contacted, to a booked meeting — and where they fall off."
        takeaway={<><strong className="font-bold text-slate-900">{fmtInt(f.totalLeads)}</strong> leads → <strong className="font-bold text-slate-900">{fmtInt(f.sent)}</strong> contacted → <strong className="font-bold text-amber-700">{fmtInt(f.meetings)}</strong> meeting{f.meetings === 1 ? "" : "s"}.{weakest ? <> Biggest drop-off: <strong className="font-bold text-slate-900">{weakest.from} → {weakest.to}</strong> (only <strong className="font-bold text-rose-600">{fmtPct(weakest.rate)}</strong> carry through).</> : null}</>}
      />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {steps.map((s) => (
          <div key={s.label} className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm">
            <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} /><span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">{s.label}</span></div>
            <p className="text-[24px] font-extrabold text-slate-900 tabular-nums leading-none mt-2">{fmtInt(s.value)}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-[14px] font-bold text-slate-900 mb-3">Lead Conversion Funnel</h3>
          <ul className="space-y-2.5">
            {steps.map((s, i) => {
              const widthPct = (s.value / max) * 100;
              const prev = i > 0 ? steps[i - 1].value : 0;
              const dropPct = i > 0 && prev > 0 ? Math.round((s.value / prev) * 1000) / 10 : null;
              return (
                <li key={s.label}>
                  <div className="flex items-center justify-between text-[11.5px] mb-1">
                    <span className="font-semibold text-slate-700">{s.label}</span>
                    <span className="tabular-nums text-slate-600">{fmtInt(s.value)}{dropPct != null && <span className="ml-2 text-[10.5px] text-slate-400">{dropPct}% of prev</span>}</span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(widthPct, s.value > 0 ? 2 : 0)}%`, background: s.color }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <h3 className="text-[14px] font-bold text-slate-900 mb-3">Conversion Rates</h3>
          <div className="space-y-3.5">
            {rates.map((r) => (
              <div key={r.label}>
                <div className="flex items-baseline justify-between mb-1">
                  <span className="text-[12px] font-semibold text-slate-700">{r.label} <span className="text-[10.5px] font-normal text-slate-400">{r.sub}</span></span>
                  <span className="text-[15px] font-extrabold tabular-nums" style={{ color: r.color }}>{fmtPct(r.value)}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, r.value)}%`, background: r.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <h3 className="text-[14px] font-bold text-slate-900 mb-3">Leads by Company <span className="text-[11px] font-normal text-slate-400">(top 12)</span></h3>
        {data.leadsByCompany.length === 0 ? <p className="text-[12px] text-slate-400">No company data on leads yet.</p> : <BarList items={data.leadsByCompany} />}
      </div>
    </div>
  );
}

function PersonasTab({ data }: { data: ReportPayload }) {
  if (data.personas.length === 0) {
    return <EmptyState icon={UsersIcon} title="No persona data yet" hint="Upload leads with a Job Title column (or sync from Google Sheet) — we'll group them automatically." />;
  }
  const totalLeads = data.personas.reduce((s, p) => s + p.count, 0) || 1;
  const topPersona = [...data.personas].sort((a, b) => b.count - a.count)[0];
  const topShare = topPersona ? Math.round((topPersona.count / totalLeads) * 100) : 0;
  return (
    <div className="space-y-3">
      <TabHead
        icon={Target}
        title="Personas"
        desc="Who your leads actually are — grouped automatically from their job titles."
        takeaway={topPersona ? <>Your biggest audience is <strong className="font-bold text-slate-900">{topPersona.label}</strong> — <strong className="font-bold text-slate-900">{topShare}%</strong> of {fmtInt(totalLeads)} classified leads, across <strong className="font-bold text-slate-900">{data.personas.length}</strong> persona group{data.personas.length === 1 ? "" : "s"}.</> : undefined}
      />
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
        <h3 className="text-[13px] font-bold text-slate-900 mb-3">Lead Personas ({data.personas.length})</h3>
        <p className="text-[10.5px] text-slate-400 mb-3">Grouped from job titles in uploaded leads. {fmtInt(totalLeads)} leads classified.</p>
        <table className="w-full text-[12px]">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="text-left py-2">Persona</th>
              <th className="text-right py-2">Leads</th>
              <th className="text-right py-2">Share</th>
              <th className="text-left py-2 pl-4">Sample Titles</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.personas.map((p) => {
              const share = (p.count / totalLeads) * 100;
              return (
                <tr key={p.key} className="hover:bg-slate-50/60">
                  <td className="py-2 font-semibold text-slate-800">{p.label}</td>
                  <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(p.count)}</td>
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-2">
                      <div className="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#C94C1E] rounded-full" style={{ width: `${Math.min(100, share)}%` }} />
                      </div>
                      <span className="tabular-nums text-slate-600 text-[11px]">{share.toFixed(1)}%</span>
                    </div>
                  </td>
                  <td className="py-2 pl-4">
                    <div className="flex flex-wrap gap-1">
                      {p.sampleTitles.slice(0, 4).map((t) => (
                        <span key={t} className="px-1.5 py-0.5 text-[10px] bg-slate-100 text-slate-600 rounded">{t}</span>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AnglesTab({ data }: { data: ReportPayload }) {
  if (data.topAngles.length === 0) {
    if (data.topSubjects.length > 0) {
      const max = Math.max(1, ...data.topSubjects.map((s) => s.replyRate));
      const bestSubject = [...data.topSubjects].sort((a, b) => b.replyRate - a.replyRate)[0];
      return (
        <div className="space-y-3">
          <TabHead
            icon={MessageSquare}
            title="Angles"
            desc="No explicit angles set yet — so here are the subject-line hooks that earned the most replies."
            takeaway={bestSubject ? <>Your best hook so far is <strong className="font-bold text-slate-900">“{bestSubject.subject}”</strong> at <strong className="font-bold text-emerald-700">{fmtPct(bestSubject.replyRate)}</strong> reply rate.</> : undefined}
          />
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
            <h3 className="text-[13px] font-bold text-slate-900">Messaging Themes that Worked</h3>
            <span className="text-[10.5px] text-slate-400">No explicit angles set — ranked by reply rate from live subject lines</span>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">Use the top hooks below as angles when you re-run campaigns.</p>
          <ul className="space-y-2.5">
            {data.topSubjects.slice(0, 12).map((s) => (
              <li key={s.subject}>
                <div className="flex items-center justify-between text-[12px] mb-1 gap-3">
                  <span className="font-semibold text-slate-800 truncate" title={s.subject}>{s.subject}</span>
                  <span className="tabular-nums text-slate-500 shrink-0">{fmtInt(s.sent)} sent · <span className="font-semibold text-emerald-700">{fmtPct(s.replyRate)} reply</span></span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-[#C94C1E]" style={{ width: `${(s.replyRate / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
        </div>
      );
    }
    return <EmptyState icon={MessageSquare} title="No angles configured" hint="Add angles to your campaigns (comma-separated), or push live sequences — we'll surface the winning hooks here." />;
  }
  const bestAngle = [...data.topAngles].filter((a) => a.sent > 0).sort((a, b) => b.replyRate - a.replyRate)[0];
  return (
    <div className="space-y-3">
      <TabHead
        icon={MessageSquare}
        title="Angles"
        desc="Which messaging angles get replies — engagement split across each campaign's angles."
        takeaway={bestAngle ? <>Your top hook is <strong className="font-bold text-slate-900">{bestAngle.angle}</strong> at <strong className="font-bold text-emerald-700">{fmtPct(bestAngle.replyRate)}</strong> reply rate. Reuse it when you re-run campaigns.</> : undefined}
      />
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
        <h3 className="text-[13px] font-bold text-slate-900 mb-3">All Angles ({data.topAngles.length})</h3>
        <table className="w-full text-[12px]">
          <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="text-left py-2">Angle</th>
              <th className="text-right py-2">Sent</th>
              <th className="text-right py-2">Replies</th>
              <th className="text-right py-2">Positive</th>
              <th className="text-right py-2">Reply %</th>
              <th className="text-right py-2">Positive %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.topAngles.map((a) => (
              <tr key={a.angle} className="hover:bg-slate-50/60">
                <td className="py-2 font-semibold text-slate-800">{a.angle}</td>
                <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(a.sent)}</td>
                <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(a.replies)}</td>
                <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(a.positive)}</td>
                <td className="py-2 text-right"><ScorePillNumeric value={a.replyRate} formatter={fmtPct} /></td>
                <td className="py-2 text-right"><ScorePillNumeric value={a.positiveRate} formatter={fmtPct} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-[10px] text-slate-400">Engagement is proportionally split across each campaign&apos;s angles.</p>
      </div>
    </div>
  );
}

function StoriesTab({ data }: { data: ReportPayload }) {
  if (data.stories.length === 0 && data.topSubjects.length === 0) {
    return <EmptyState icon={FileText} title="No sequence data yet" hint="Push sequences live from any linked campaign — we'll surface the subject lines and step coverage here." />;
  }
  const bestStorySubject = [...data.topSubjects].sort((a, b) => b.replyRate - a.replyRate)[0];
  return (
    <div className="space-y-3">
      <TabHead
        icon={FileText}
        title="Stories"
        desc="The subject lines and sequence steps behind your outreach — what you're actually saying, and where."
        takeaway={bestStorySubject ? <>Your best-opening subject is <strong className="font-bold text-slate-900">“{bestStorySubject.subject}”</strong> at <strong className="font-bold text-emerald-700">{fmtPct(bestStorySubject.replyRate)}</strong> reply{data.stories.length > 0 ? <>, across <strong className="font-bold text-slate-900">{data.stories.length}</strong> sequence step{data.stories.length === 1 ? "" : "s"}</> : null}.</> : (data.stories.length > 0 ? <>Sequence performance across <strong className="font-bold text-slate-900">{data.stories.length}</strong> step{data.stories.length === 1 ? "" : "s"}.</> : undefined)}
      />
      {data.topSubjects.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <h3 className="text-[13px] font-bold text-slate-900">Top Subject Lines by Reply Rate</h3>
            <span className="text-[10.5px] text-slate-400">Sampled from live campaign statistics (top {data.topSubjects.length})</span>
          </div>
          <table className="w-full text-[12px]">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2">Subject</th>
                <th className="text-right py-2">Sent</th>
                <th className="text-right py-2">Reply %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.topSubjects.map((s) => (
                <tr key={s.subject} className="hover:bg-slate-50/60">
                  <td className="py-2 max-w-[420px]">
                    <p className="text-slate-800 truncate" title={s.subject}>{s.subject}</p>
                    {s.campaigns.length > 0 && <p className="text-[10px] text-slate-400 truncate">{s.campaigns.slice(0, 3).join(" · ")}{s.campaigns.length > 3 ? ` +${s.campaigns.length - 3}` : ""}</p>}
                  </td>
                  <td className="py-2 text-right tabular-nums text-slate-600">{fmtInt(s.sent)}</td>
                  <td className="py-2 text-right"><ScorePillNumeric value={s.replyRate} formatter={fmtPct} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.stories.length > 0 && (
        <p className="text-[11.5px] text-slate-500">Sequence step performance across {data.stories.length} step{data.stories.length === 1 ? "" : "s"}.</p>
      )}
      <div className="space-y-3">
        {data.stories.map((s) => (
          <div key={s.step} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <h3 className="text-[13px] font-bold text-slate-900">Step {s.step}</h3>
              <div className="text-[10.5px] text-slate-500">
                <span className="font-semibold text-slate-700">{s.campaigns}</span> campaign{s.campaigns === 1 ? "" : "s"} · ~<span className="font-semibold text-slate-700">{fmtInt(s.sentEstimate)}</span> sent
              </div>
            </div>
            {s.subjects.length === 0 ? (
              <p className="text-[11.5px] text-slate-400">No subject lines at this step (inline reply).</p>
            ) : (
              <ul className="space-y-1.5">
                {s.subjects.map((x, i) => (
                  <li key={i} className="flex items-start gap-2 text-[12px]">
                    <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-[#C94C1E] mt-2" />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 truncate">{x.subject}</p>
                      <p className="text-[10px] text-slate-400 truncate">{x.campaign}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function MeetingsTab({ data, onOpenClient }: { data: ReportPayload; onOpenClient: (projectId: string) => void }) {
  const outcomes = data.meetingsByOutcome;
  const totalMeetings = outcomes.reduce((s, x) => s + x.value, 0);
  if (data.meetingsList.length === 0 && totalMeetings === 0) {
    return <EmptyState icon={Calendar} title="No meetings logged yet" hint="Meetings appear here automatically as you log them on the Meeting Details tab." />;
  }
  const topOutcome = [...outcomes].sort((a, b) => b.value - a.value)[0];
  const conv = data.meetingsConversion;
  const completedPct = conv.booked ? Math.round((conv.completed / conv.booked) * 100) : 0;
  return (
    <div className="space-y-4">
      <TabHead
        icon={Calendar}
        title="Meetings"
        desc="Every meeting booked from your outreach — how they landed, and which rep drove them."
        takeaway={<><strong className="font-bold text-slate-900">{fmtInt(totalMeetings)}</strong> meeting{totalMeetings === 1 ? "" : "s"}{conv.booked > 0 ? <> — <strong className="font-bold text-emerald-700">{completedPct}%</strong> completed</> : null}.{topOutcome && topOutcome.value > 0 ? <> Most common outcome: <strong className="font-bold text-slate-900">{topOutcome.label}</strong>.</> : null}</>}
      />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {outcomes.map((o) => {
          const share = totalMeetings ? Math.round((o.value / totalMeetings) * 100) : 0;
          return (
            <div key={o.label} className="bg-white border border-slate-200 rounded-2xl p-3 shadow-sm min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: o.color }} />
                <span className="text-[10.5px] font-semibold text-slate-500 truncate">{o.label}</span>
              </div>
              <p className="text-[22px] font-extrabold text-slate-900 tabular-nums leading-none mt-1.5">{fmtInt(o.value)}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">{share}% of total</p>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">Outcome Mix</h3>
          {totalMeetings === 0 ? (
            <div className="h-[180px] flex items-center justify-center text-[11.5px] text-slate-400">No meetings to plot.</div>
          ) : (
            <Donut data={outcomes} centerLabel="Meetings" />
          )}
        </div>
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm min-w-0">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">Recent Meetings ({data.meetingsList.length})</h3>
          <div className="max-h-[440px] overflow-y-auto -mx-1 px-1">
            <table className="w-full text-[12px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-400 sticky top-0 bg-white">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 font-bold">Company</th>
                  <th className="text-left py-2 font-bold">Date</th>
                  <th className="text-left py-2 font-bold">Status</th>
                  {!data.projectId && <th className="text-left py-2 font-bold">Client</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.meetingsList.map((m, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    <td className="py-2 pr-3 font-medium text-slate-800 truncate max-w-[200px]">{m.company || "—"}</td>
                    <td className="py-2 pr-3 text-slate-500 tabular-nums whitespace-nowrap">{m.date || "—"}</td>
                    <td className="py-2 pr-3"><StatusBadgeMini status={m.status} /></td>
                    {!data.projectId && (
                      <td className="py-2">
                        <button onClick={() => onOpenClient(m.projectId)} className="text-[#C94C1E] hover:underline text-[11px]">{m.projectId}</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {data.members.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">By Sales Rep ({data.members.length})</h3>
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full text-[12px] min-w-[680px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2">Member</th>
                  <th className="text-right py-2">Meetings</th>
                  <th className="text-right py-2">Completed</th>
                  <th className="text-right py-2">Scheduled</th>
                  <th className="text-right py-2">Pipeline</th>
                  <th className="text-right py-2">No Show</th>
                  <th className="text-right py-2">Not Int.</th>
                  <th className="text-right py-2">Completion %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.members.map((m) => (
                  <tr key={m.rep} className="hover:bg-slate-50/60">
                    <td className="py-2 font-semibold text-slate-800 whitespace-nowrap">{m.rep}</td>
                    <td className="py-2 text-right tabular-nums text-slate-700">{fmtInt(m.meetings)}</td>
                    <td className="py-2 text-right tabular-nums text-emerald-700 font-semibold">{fmtInt(m.completed)}</td>
                    <td className="py-2 text-right tabular-nums text-sky-700">{fmtInt(m.scheduled)}</td>
                    <td className="py-2 text-right tabular-nums text-[#832F13]">{fmtInt(m.pipeline)}</td>
                    <td className="py-2 text-right tabular-nums text-slate-500">{fmtInt(m.noShow)}</td>
                    <td className="py-2 text-right tabular-nums text-rose-600">{fmtInt(m.notInterested)}</td>
                    <td className="py-2 text-right"><ScorePillNumeric value={m.completionRate} formatter={fmtPct} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function TrendsTab({ data }: { data: ReportPayload }) {
  const [view, setView] = useState<"daily" | "weekly">("daily");
  const w = data.weeklyTrend;
  const weeklySeries = { labels: w.labels, isoDates: w.labels, sent: w.sent, opens: w.opens, replies: w.replies, meetings: w.meetings };
  const series = view === "weekly" ? weeklySeries : data.trend;
  const repArr = data.trend.replies;
  const half = Math.floor(repArr.length / 2);
  const firstHalf = repArr.slice(0, half).reduce((s, v) => s + v, 0);
  const secondHalf = repArr.slice(half).reduce((s, v) => s + v, 0);
  const dir = secondHalf > firstHalf ? { word: "rising", cls: "text-emerald-700" } : secondHalf < firstHalf ? { word: "cooling off", cls: "text-rose-600" } : { word: "holding steady", cls: "text-slate-900" };
  return (
    <div className="space-y-3">
      <TabHead
        icon={TrendingUp}
        title="Trends"
        desc="How sending, replies, and meetings move over time — plus the best days and hours to reach people."
        takeaway={repArr.length > 1 ? <>Replies are <strong className={`font-bold ${dir.cls}`}>{dir.word}</strong> over the last <strong className="font-bold text-slate-900">{data.trend.labels.length}</strong> days. Use the timing panels below to pick when to send.</> : undefined}
      />
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-1 h-7 bg-[#C94C1E] rounded-full" />
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">Engagement Trend</h3>
              <p className="text-[11px] text-slate-500">{view === "weekly" ? `Last ${w.labels.length} weeks` : `Last ${data.trend.labels.length} days`} · hover for detail</p>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            <div className="inline-flex bg-slate-100 rounded-lg p-0.5">
              {(["daily", "weekly"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={`px-3 py-1 text-[11.5px] font-semibold rounded-md capitalize transition-colors ${view === v ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{v}</button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <Legend color="#C94C1E" label="Sent" />
              <Legend color="#10b981" label="Replies" />
              <Legend color="#f59e0b" label="Meetings" />
            </div>
          </div>
        </div>
        <TrendLineChart series={series} />
      </div>
      <ReplyTimingPanel timing={data.replyTiming} />
      <TimingBreakdownPanel
        tabs={[
          { key: "industry", label: "By Industry", subtitle: "Best day & hour to reach each industry — from meeting logs + account industry.", buckets: data.timingByIndustry },
          { key: "persona", label: "By Persona", subtitle: "Best day & hour to reach each persona — from meeting logs + contact title.", buckets: data.timingByPersona },
        ]}
      />
      <WinningPlaysPanel plays={data.winningPlays} />
    </div>
  );
}

function WinningPlaysPanel({ plays }: { plays?: WinningPlay[] }) {
  const [sortBy, setSortBy] = useState<"responses" | "client" | "persona" | "replyRate">("responses");
  const [clientFilter, setClientFilter] = useState<string>("");
  const [personaFilter, setPersonaFilter] = useState<string>("");

  const all = (plays || []).filter((p) => p.responses > 0);

  const uniqueClients = useMemo(() => Array.from(new Set(all.map((p) => p.clientName))).sort(), [all]);
  const uniquePersonas = useMemo(() => Array.from(new Set(all.map((p) => p.persona))).sort(), [all]);

  const rows = useMemo(() => {
    let r = all;
    if (clientFilter) r = r.filter((p) => p.clientName === clientFilter);
    if (personaFilter) r = r.filter((p) => p.persona === personaFilter);
    return [...r].sort((a, b) => {
      if (sortBy === "client") return a.clientName.localeCompare(b.clientName);
      if (sortBy === "persona") return a.persona.localeCompare(b.persona);
      if (sortBy === "replyRate") return (b.recommendedSubjectReplyRate ?? -1) - (a.recommendedSubjectReplyRate ?? -1);
      return b.responses - a.responses;
    });
  }, [all, clientFilter, personaFilter, sortBy]);

  if (all.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-1 h-5 bg-[#C94C1E] rounded-full" />
          <h3 className="text-[14px] font-bold text-slate-900">Winning Plays</h3>
        </div>
        <p className="text-[11.5px] text-slate-500 ml-3">For each client × persona, the best day, hour, and subject line we&apos;ve seen.</p>
        <p className="text-[12px] text-slate-400 mt-3 ml-3">Not enough data yet — once meetings are logged with a contact title under a client, recommendations show up here.</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#C94C1E]/5 via-white to-white">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-6 bg-[#C94C1E] rounded-full" />
            <div>
              <h3 className="text-[14px] font-bold text-slate-900">Winning Plays</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Best day, time, and subject line per client × persona — derived from your historical responses.</p>
            </div>
          </div>
          <span className="text-[10.5px] font-semibold text-[#C94C1E] bg-[#C94C1E]/10 px-2.5 py-1 rounded">{rows.length} of {all.length}</span>
        </div>
        <div className="mt-3 flex items-center gap-2 flex-wrap text-[11.5px]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Filter</span>
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#C94C1E]"
          >
            <option value="">All clients</option>
            {uniqueClients.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            value={personaFilter}
            onChange={(e) => setPersonaFilter(e.target.value)}
            className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#C94C1E]"
          >
            <option value="">All personas</option>
            {uniquePersonas.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sort</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#C94C1E]"
          >
            <option value="responses">Volume (most responses)</option>
            <option value="replyRate">Subject reply rate</option>
            <option value="client">Client A–Z</option>
            <option value="persona">Persona A–Z</option>
          </select>
          {(clientFilter || personaFilter) && (
            <button onClick={() => { setClientFilter(""); setPersonaFilter(""); }} className="text-[10.5px] font-semibold text-rose-600 hover:underline">Clear</button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] border-separate border-spacing-0">
          <thead>
            <tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <th className="text-left px-5 py-2.5 border-b border-slate-200 w-[1px] whitespace-nowrap">Client</th>
              <th className="text-left px-3 py-2.5 border-b border-slate-200">Persona</th>
              <th className="text-left px-3 py-2.5 border-b border-slate-200">Best day</th>
              <th className="text-left px-3 py-2.5 border-b border-slate-200">Best time</th>
              <th className="text-right px-3 py-2.5 border-b border-slate-200">Volume</th>
              <th className="text-left px-3 py-2.5 border-b border-slate-200">Recommended subject</th>
              <th className="text-right px-3 py-2.5 border-b border-slate-200">Reply %</th>
              <th className="text-center px-5 py-2.5 border-b border-slate-200">Confidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => {
              const dayLbl = p.bestDay >= 0 ? DAYS_OF_WEEK_FULL[p.bestDay] : "—";
              const hourLbl = p.bestHour >= 0 ? fmtHourFull(p.bestHour) : "—";
              const confCls = p.confidence === "high"
                ? "bg-[#C94C1E] text-white"
                : p.confidence === "medium"
                  ? "bg-[#C94C1E]/15 text-[#C94C1E]"
                  : "bg-slate-100 text-slate-500";
              const zebra = i % 2 === 0 ? "bg-white" : "bg-slate-50/40";
              return (
                <tr key={`${p.projectId}-${p.persona}`} className={`${zebra} hover:bg-[#C94C1E]/5 transition-colors`}>
                  <td className="px-5 py-3 border-b border-slate-100 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span className="w-1 h-6 bg-[#C94C1E] rounded-full" />
                      <span className="font-semibold text-slate-900">{p.clientName}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-800">{p.persona}</td>
                  <td className="px-3 py-3 border-b border-slate-100">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-bold bg-[#C94C1E]/10 text-[#C94C1E] tabular-nums">{dayLbl}</span>
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11.5px] font-bold bg-[#C94C1E]/10 text-[#C94C1E] tabular-nums">{hourLbl}</span>
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100 text-right tabular-nums text-slate-700 font-semibold">{fmtInt(p.responses)}</td>
                  <td className="px-3 py-3 border-b border-slate-100 max-w-[320px]">
                    {p.recommendedSubject ? (
                      <>
                        <p className="text-slate-900 font-medium truncate" title={p.recommendedSubject}>{p.recommendedSubject}</p>
                        <p className="text-[10.5px] text-slate-400 truncate">{p.recommendedSubjectCampaign}</p>
                      </>
                    ) : (
                      <span className="text-[11px] italic text-slate-400">No subject configured for this client</span>
                    )}
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100 text-right">
                    {p.recommendedSubjectReplyRate != null && p.recommendedSubjectReplyRate > 0
                      ? <span className="inline-flex items-center justify-end min-w-[44px] px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums bg-[#C94C1E]/10 text-[#C94C1E]">{fmtPct(p.recommendedSubjectReplyRate)}</span>
                      : <span className="text-[11px] text-slate-300">—</span>}
                  </td>
                  <td className="px-5 py-3 border-b border-slate-100 text-center">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider ${confCls}`} title={`${p.responses} response${p.responses === 1 ? "" : "s"} backing this recommendation`}>
                      {p.confidence}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 text-[10.5px] text-slate-500 leading-relaxed">
        Confidence reflects sample size: <strong className="text-[#C94C1E]">high</strong> ≥ 5 responses, <strong className="text-[#C94C1E]">medium</strong> ≥ 2, otherwise <strong className="text-slate-600">low</strong>.
        Recommended subject = the first sequence step of the highest-reply-rate campaign for that client.
      </div>
    </div>
  );
}

const DAYS_OF_WEEK_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_OF_WEEK_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function fmtHourFull(h: number): string {
  if (h < 0 || h > 23) return "—";
  if (h === 0) return "12 AM";
  if (h < 12) return `${h} AM`;
  if (h === 12) return "12 PM";
  return `${h - 12} PM`;
}

function topNHours(by: number[], n = 3): Array<{ hour: number; value: number }> {
  return by
    .map((value, hour) => ({ hour, value }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
}

function topNDays(by: number[], n = 3): Array<{ day: number; value: number }> {
  return by
    .map((value, day) => ({ day, value }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
}

function ReplyTimingPanel({ timing }: { timing: ReplyTiming }) {
  const sources = timing.sources || { smartleadReplies: 0, meetings: 0 };
  const sourceParts: string[] = [];
  if (sources.smartleadReplies) sourceParts.push(`${fmtInt(sources.smartleadReplies)} replies`);
  if (sources.meetings) sourceParts.push(`${fmtInt(sources.meetings)} meetings`);
  const headlineDay = timing.bestDay >= 0 ? DAYS_OF_WEEK_FULL[timing.bestDay] : null;
  const headlineHour = timing.bestHour >= 0 ? fmtHourFull(timing.bestHour) : null;

  if (timing.totalReplies === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <span className="w-1 h-5 bg-[#C94C1E] rounded-full" />
          <h3 className="text-[14px] font-bold text-slate-900">Best Time to Reach Out</h3>
        </div>
        <p className="text-[11.5px] text-slate-500 ml-3">No reply or meeting timestamps yet — we&apos;ll fill this in as replies and meetings are logged.</p>
      </div>
    );
  }

  const topHourRows = topNHours(timing.byHour, 5);
  const topDayRows = topNDays(timing.byDayOfWeek, 7);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#C94C1E]/5 via-white to-white">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2 min-w-0">
            <span className="w-1 h-6 bg-[#C94C1E] rounded-full" />
            <div>
              <h3 className="text-[14px] font-bold text-slate-900">Best Time to Reach Out</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Aggregated peak response window across every client in the selected range.</p>
            </div>
          </div>
          <div className="flex items-center gap-4 flex-wrap">
            {headlineDay && headlineHour && (
              <div className="text-right">
                <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">Peak window</p>
                <p className="text-[16px] font-bold text-[#C94C1E] tabular-nums leading-tight mt-0.5">{headlineDay} · {headlineHour}</p>
              </div>
            )}
            <div className="text-right">
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500">Sample</p>
              <p className="text-[12px] font-semibold text-slate-700 tabular-nums">{sourceParts.join(" + ") || "—"}{timing.avgLatencyHours > 0 ? ` · ${timing.avgLatencyHours}h avg` : ""}</p>
            </div>
          </div>
        </div>
      </div>
      {headlineDay && headlineHour && (
        <div className="px-5 py-3 border-b border-slate-100 text-[12.5px] text-slate-700">
          Your audience responds most on <strong className="font-bold text-[#C94C1E]">{headlineDay}s</strong>, around <strong className="font-bold text-[#C94C1E]">{headlineHour}</strong> — aim your sends just before then.
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <RankedTimeTable title="Top hours" rows={topHourRows.map((x) => ({ key: `h${x.hour}`, label: fmtHourFull(x.hour), value: x.value }))} totalMax={Math.max(1, ...timing.byHour)} total={timing.totalReplies} />
        <RankedTimeTable title="Top days" rows={topDayRows.map((x) => ({ key: `d${x.day}`, label: DAYS_OF_WEEK_FULL[x.day], value: x.value }))} totalMax={Math.max(1, ...timing.byDayOfWeek)} total={timing.totalReplies} />
      </div>
      <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/60 text-[10.5px] text-slate-500">
        One <strong className="text-slate-700">response</strong> = a campaign reply or a logged meeting in that time slot. The <strong className="text-[#C94C1E]">#1</strong> slot is your peak.
      </div>
    </div>
  );
}

function RankedTimeTable({ title, rows, totalMax, total }: { title: string; rows: Array<{ key: string; label: string; value: number }>; totalMax: number; total?: number }) {
  if (rows.length === 0) return <div className="p-5 text-[11px] text-slate-400">No data.</div>;
  return (
    <div>
      <p className="px-5 pt-4 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map((r, i) => {
            const isPeak = i === 0;
            const pct = (r.value / totalMax) * 100;
            const sharePct = total && total > 0 ? Math.round((r.value / total) * 100) : null;
            return (
              <tr key={r.key} className={i % 2 === 0 ? "bg-white" : "bg-slate-50/40"}>
                <td className="pl-5 pr-2 py-2 w-[1px] whitespace-nowrap">
                  <span className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold ${isPeak ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-slate-500"}`}>{i + 1}</span>
                </td>
                <td className="px-2 py-2">
                  <span className={`tabular-nums ${isPeak ? "font-bold text-[#C94C1E]" : "text-slate-700"}`}>{r.label}</span>
                </td>
                <td className="px-2 py-2 w-[55%]">
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${isPeak ? "bg-[#C94C1E]" : "bg-[#C94C1E]/35"}`} style={{ width: `${pct}%` }} />
                  </div>
                </td>
                <td className="pr-5 pl-2 py-2 text-right tabular-nums text-[11px] text-slate-500 whitespace-nowrap">{fmtInt(r.value)}{sharePct != null && <span className="text-slate-400"> · {sharePct}%</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TimingBreakdownPanel({ title, subtitle, buckets, tabs }: { title?: string; subtitle?: string; buckets?: TimingBucket[]; tabs?: Array<{ key: string; label: string; subtitle: string; buckets?: TimingBucket[] }> }) {
  const [sortBy, setSortBy] = useState<"responses" | "label">("responses");
  const [activeTab, setActiveTab] = useState(0);
  const usingTabs = !!tabs && tabs.length > 0;
  const tab = usingTabs ? tabs![Math.min(activeTab, tabs!.length - 1)] : null;
  const effTitle = usingTabs ? "When to Reach Each Segment" : (title || "");
  const effSubtitle = tab ? tab.subtitle : (subtitle || "");
  const srcBuckets = tab ? tab.buckets : buckets;
  const all = useMemo(() => (srcBuckets || []).filter((b) => b.total > 0), [srcBuckets]);
  const rows = useMemo(() => {
    const out = [...all];
    if (sortBy === "label") out.sort((a, b) => a.label.localeCompare(b.label));
    else out.sort((a, b) => b.total - a.total);
    return out.slice(0, 12);
  }, [all, sortBy]);

  const tabSwitch = usingTabs ? (
    <div className="inline-flex bg-slate-100 rounded-lg p-0.5">
      {tabs!.map((t, i) => (
        <button key={t.key} onClick={() => setActiveTab(i)} className={`px-3 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${activeTab === i ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{t.label}</button>
      ))}
    </div>
  ) : null;

  if (all.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
          <div className="flex items-center gap-2">
            <span className="w-1 h-5 bg-[#C94C1E] rounded-full" />
            <h3 className="text-[14px] font-bold text-slate-900">{effTitle}</h3>
          </div>
          {tabSwitch}
        </div>
        <p className="text-[11.5px] text-slate-500 ml-3">{effSubtitle}</p>
        <p className="text-[12px] text-slate-400 mt-3 ml-3">Not enough data yet — log meetings or sync industries on accounts to surface this breakdown.</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#C94C1E]/5 via-white to-white">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-6 bg-[#C94C1E] rounded-full" />
            <div>
              <h3 className="text-[14px] font-bold text-slate-900">{effTitle}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">{effSubtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[11.5px]">
            {tabSwitch}
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sort</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="px-2 py-1 bg-white border border-slate-200 rounded text-slate-700 focus:outline-none focus:border-[#C94C1E]">
              <option value="responses">Volume</option>
              <option value="label">Name A–Z</option>
            </select>
            <span className="text-[10.5px] font-semibold text-[#C94C1E] bg-[#C94C1E]/10 px-2.5 py-1 rounded">{rows.length} of {all.length}</span>
          </div>
        </div>
      </div>
      <div className="p-4 grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((b) => <SegmentTimingCard key={b.label} b={b} />)}
      </div>
      <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/60 text-[10.5px] text-slate-500">
        The strip is a 24-hour clock (12am → 11pm); darker means more responses and the <strong className="text-[#C94C1E]">violet</strong> bar is the best hour. “Also good” = the next-best hours to try.
      </div>
    </div>
  );
}

function SegmentTimingCard({ b }: { b: TimingBucket }) {
  const dayLbl = b.bestDay >= 0 ? DAYS_OF_WEEK_FULL[b.bestDay] : "—";
  const hourLbl = b.bestHour >= 0 ? fmtHourFull(b.bestHour) : "—";
  const alsoGood = topNHours(b.byHour, 4).slice(1, 3).map((x) => fmtHourFull(x.hour));
  const maxHour = Math.max(1, ...b.byHour);
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm hover:border-[#C94C1E]/40 hover:shadow-md transition-all">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <h4 className="text-[13.5px] font-bold text-slate-900 truncate" title={b.label}>{b.label}</h4>
        <span className="text-[10.5px] font-bold text-[#C94C1E] bg-[#FEF3EE] rounded-full px-2 py-0.5 shrink-0 tabular-nums">{fmtInt(b.total)}</span>
      </div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Best time to reach</p>
      <p className="text-[16px] font-extrabold text-slate-900 leading-tight mt-0.5">{dayLbl} <span className="text-slate-300 font-normal">at</span> {hourLbl}</p>
      <div className="mt-3">
        <div className="flex gap-px h-5 rounded overflow-hidden">
          {b.byHour.map((v, h) => {
            const isPeak = h === b.bestHour && v > 0;
            const intensity = v / maxHour;
            return (
              <div
                key={h}
                title={`${fmtHourFull(h)} · ${v} response${v === 1 ? "" : "s"}`}
                className="flex-1 h-full"
                style={{ background: v === 0 ? "#f1f5f9" : isPeak ? "#C94C1E" : `rgba(104, 0, 255, ${Math.max(0.15, intensity * 0.85)})` }}
              />
            );
          })}
        </div>
        <div className="flex justify-between mt-1 text-[9px] text-slate-400 tabular-nums"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>11p</span></div>
      </div>
      {alsoGood.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Also good: <span className="font-semibold text-slate-700">{alsoGood.join(" · ")}</span></p>}
    </div>
  );
}

function ReportsGatheringLoader() {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm overflow-hidden">
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes rptPlace { 0%{opacity:0;transform:translateY(16px) scale(.95)} 55%{opacity:1} 100%{opacity:1;transform:translateY(0) scale(1)} }
        @keyframes rptShimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @keyframes rptFloat { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-3px)} }
        .rptSk{background:linear-gradient(90deg,#eef2f7 25%,#e2e8f0 37%,#eef2f7 63%);background-size:200% 100%;animation:rptShimmer 1.5s ease-in-out infinite;border-radius:6px}
        .rptIn{animation:rptPlace .6s cubic-bezier(.2,.7,.3,1) both}
      ` }} />
      <div className="flex items-center gap-2.5 mb-5">
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C94C1E]/40" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#C94C1E]" />
        </span>
        <span className="text-[13.5px] font-semibold text-slate-700">Gathering your reports…</span>
        <span className="text-[12px] text-slate-400">pulling campaigns, meetings &amp; timing</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="rptIn border border-slate-100 rounded-2xl p-4 bg-slate-50/40" style={{ animationDelay: `${i * 90}ms` }}>
            <div className="flex items-center justify-between">
              <div className="rptSk h-2.5 w-14" />
              <div className="rptSk h-7 w-7 !rounded-lg" style={{ animation: "rptFloat 2s ease-in-out infinite", animationDelay: `${i * 120}ms` }} />
            </div>
            <div className="rptSk h-6 w-12 mt-3" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 rptIn border border-slate-100 rounded-2xl p-5 bg-slate-50/40" style={{ animationDelay: "480ms" }}>
          <div className="rptSk h-3 w-32 mb-4" />
          <div className="flex items-end gap-2 h-40">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="rptSk flex-1" style={{ height: `${35 + ((i * 37) % 60)}%` }} />
            ))}
          </div>
        </div>
        <div className="rptIn border border-slate-100 rounded-2xl p-5 bg-slate-50/40 space-y-3" style={{ animationDelay: "580ms" }}>
          <div className="rptSk h-3 w-24 mb-1" />
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="rptSk h-4 w-4 !rounded-full" />
              <div className="rptSk h-3 flex-1" style={{ width: `${90 - i * 10}%` }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TabHead({ icon: Icon, title, desc, takeaway }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; desc: string; takeaway?: React.ReactNode }) {
  return (
    <div className="bg-gradient-to-r from-[#FEF3EE] via-white to-white border border-slate-200 rounded-2xl p-4 flex items-start gap-3 shadow-sm">
      <span className="w-10 h-10 rounded-xl bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center shrink-0"><Icon size={19} /></span>
      <div className="min-w-0">
        <h2 className="text-[16px] font-bold text-slate-900 leading-tight">{title}</h2>
        <p className="text-[12px] text-slate-500 mt-0.5">{desc}</p>
        {takeaway && (
          <p className="text-[12.5px] text-slate-700 mt-2 inline-flex items-start gap-1.5">
            <Lightbulb size={14} className="text-amber-500 shrink-0 mt-[1px]" />
            <span>{takeaway}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, title, hint }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; hint: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl px-5 py-16 shadow-sm text-center">
      <Icon size={28} className="text-slate-300 mx-auto mb-2" />
      <p className="font-semibold text-slate-700 text-[13px]">{title}</p>
      <p className="text-[12px] text-slate-500 mt-1">{hint}</p>
    </div>
  );
}

function BarList({ items }: { items: Array<{ label: string; value: number }> }) {
  if (items.length === 0) return <p className="text-[12px] text-slate-400">No data.</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-1.5">
      {items.map((it) => (
        <li key={it.label}>
          <div className="flex items-center justify-between text-[11.5px] mb-0.5">
            <span className="text-slate-700 truncate">{it.label}</span>
            <span className="tabular-nums text-slate-500 ml-2">{fmtInt(it.value)}</span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-[#C94C1E] rounded-full" style={{ width: `${(it.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
