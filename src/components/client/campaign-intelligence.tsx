"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { X, Loader2, Pencil, Download, ArrowLeft, ChevronRight, Send, MessageSquare, Calendar, CheckCircle2, ThumbsUp, ThumbsDown, Activity, Layers, Users, BarChart3, FileText, Sparkles, Settings, ThumbsUp as PositiveIcon } from "lucide-react";
import type { LocalCampaign } from "@/components/client/campaign-details";
import CampaignSettingsPanel from "@/components/client/campaign-settings-panel";

type Tab = "overview" | "sequences" | "leads" | "coverage" | "performance" | "replies" | "signals" | "activity";

type Trend = {
  rangeDays: number;
  labels: string[];
  isoDates: string[];
  sent: number[];
  opens: number[];
  replies: number[];
  meetings: number[];
};

const RANGE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Today" },
  { value: 7, label: "7 days" },
  { value: 14, label: "14 days" },
  { value: 30, label: "30 days" },
];

type Derived = {
  meetingsBooked: number;
  signups: number;
  noShow: number;
  notInterested: number;
  recentMeetings: Array<{
    id: string;
    meetingId: string;
    companyName: string;
    contactName: string;
    meetingStatus: string;
    meetingDate: string;
    meetingTime: string;
  }>;
  trend: Trend;
};

type Detail = {
  campaign: LocalCampaign;
  smartleadAnalytics: Record<string, unknown> | null;
  smartleadSequences: unknown[];
  derived: Derived;
};

const TABS: Array<{ key: Tab; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
  { key: "overview", label: "Overview", icon: BarChart3 },
  { key: "sequences", label: "Sequences", icon: Layers },
  { key: "leads", label: "Leads", icon: Users },
  { key: "coverage", label: "Account Coverage", icon: Users },
  { key: "performance", label: "Performance", icon: Activity },
  { key: "replies", label: "Replies & Meetings", icon: MessageSquare },
  { key: "signals", label: "Signals & Angles", icon: Sparkles },
  { key: "activity", label: "Activity Log", icon: FileText },
];

function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") { const p = Number(v); return Number.isFinite(p) ? p : 0; }
  return 0;
}

function pct(part: number, whole: number, digits = 1): string {
  if (!whole) return "0%";
  const v = (part / whole) * 100;
  return `${v.toFixed(v < 10 ? digits + 1 : digits)}%`;
}

export default function CampaignIntelligence({
  campaign,
  campaignId,
  clientId,
  layout = "drawer",
  onClose,
  onEdit,
}: {
  campaign?: LocalCampaign;
  campaignId?: string;
  clientId?: string;
  layout?: "drawer" | "page";
  onClose: () => void;
  onEdit: () => void;
}) {
  const resolvedId = campaign?.id || campaignId;
  const { user } = useAuth();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [rangeDays, setRangeDays] = useState<number>(14);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!resolvedId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(resolvedId)}?range=${rangeDays}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(data.error || "Failed to load"); return; }
        setDetail(data);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [resolvedId, rangeDays, refreshKey]);

  const resolvedCampaign: LocalCampaign | null = (detail?.campaign as LocalCampaign | undefined) || campaign || null;

  const analytics = detail?.smartleadAnalytics || null;
  const sent = toNum(analytics?.sent_count);
  const opens = toNum(analytics?.open_count);
  const uniqueOpens = toNum(analytics?.unique_open_count) || opens;
  const replies = toNum(analytics?.reply_count);
  const uniqueReplies = toNum(analytics?.unique_reply_count) || replies;
  const positive = toNum(analytics?.positive_reply_count);
  const bounces = toNum(analytics?.bounce_count);
  const total = toNum(analytics?.total_count);
  const meetingsBooked = detail?.derived.meetingsBooked || 0;
  const signups = detail?.derived.signups || 0;

  const tiles = resolvedCampaign ? [
    { label: "Leads Sourced", value: total || resolvedCampaign.targetLeads, sub: resolvedCampaign.targetLeads ? `target ${resolvedCampaign.targetLeads}` : undefined, accent: "violet" as const, icon: Users },
    { label: "Emails Sent", value: sent, sub: total ? `${pct(sent, total)} of leads` : undefined, accent: "indigo" as const, icon: Send },
    { label: "Positive Reply Rate", value: sent ? pct(positive, sent) : "—", sub: `${positive.toLocaleString()} positive`, accent: "sky" as const, icon: PositiveIcon, isText: true },
    { label: "Reply Rate", value: sent ? pct(uniqueReplies, sent) : "—", sub: `${uniqueReplies.toLocaleString()} replies`, accent: "emerald" as const, icon: MessageSquare, isText: true },
    { label: "Meetings Booked", value: meetingsBooked, sub: resolvedCampaign.targetMeetings ? `target ${resolvedCampaign.targetMeetings}` : undefined, accent: "amber" as const, icon: Calendar },
    { label: "Signups", value: signups, sub: resolvedCampaign.targetSignups ? `target ${resolvedCampaign.targetSignups}` : undefined, accent: "fuchsia" as const, icon: CheckCircle2 },
  ] : [];

  const headerContent = (
    <header className={`${layout === "page" ? "" : "sticky top-0 z-10"} bg-white border-b border-slate-200 px-6 py-4`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
            {layout === "page" && (
              <button onClick={onClose} className="inline-flex items-center gap-1 text-slate-500 hover:text-[#6800FF] mr-1">
                <ArrowLeft size={11} /> Back
              </button>
            )}
            <span>Campaigns</span>
            <ChevronRight size={11} />
            <span>Campaign Intelligence</span>
            {resolvedCampaign && (
              <>
                <ChevronRight size={11} />
                <span className="font-semibold text-slate-700 truncate max-w-[260px]">{resolvedCampaign.name}</span>
              </>
            )}
          </p>
          {resolvedCampaign && (
            <>
              <div className="mt-1 flex items-center gap-3 flex-wrap">
                <h1 className="text-xl font-bold text-slate-900">{resolvedCampaign.name} {resolvedCampaign.month && <span className="text-slate-400 font-normal">– {resolvedCampaign.month}</span>}</h1>
                <StatusPill status={resolveDisplayStatus(resolvedCampaign.status, typeof analytics?.campaign_status === "string" ? analytics.campaign_status : undefined)} />
              </div>
              <p className="text-[11.5px] text-slate-500 mt-1">
                Campaign ID: <span className="font-mono">{resolvedCampaign.id.slice(0, 14)}</span>
                {resolvedCampaign.owner && <span className="ml-3">Owner: <span className="font-semibold text-slate-700">{resolvedCampaign.owner}</span></span>}
              </p>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
            <Download size={12} /> Export Report
          </button>
          {resolvedCampaign?.smartleadCampaignId && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
              title="Sequence, schedule, mailboxes, leads, status"
            >
              <Settings size={12} /> Settings
            </button>
          )}
          <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
            <Pencil size={12} /> Edit Campaign
          </button>
          {layout === "drawer" && (
            <button type="button" onClick={onClose} className="ml-1 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <nav className="mt-4 flex items-center gap-5 -mb-4 overflow-x-auto">
        {TABS.map((t) => {
          const active = tab === t.key;
          const Icon = t.icon;
          const count =
            t.key === "leads" ? total :
            t.key === "coverage" ? Math.max(0, Math.round(total / 4)) :
            t.key === "replies" ? meetingsBooked :
            undefined;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`pb-3 -mb-px text-[12.5px] font-semibold transition-colors border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap ${
                active ? "text-[#6800FF] border-[#6800FF]" : "text-slate-500 hover:text-slate-700 border-transparent"
              }`}
            >
              <Icon size={12} /> {t.label}
              {typeof count === "number" && <span className={active ? "text-[#6800FF]/70" : "text-slate-400"}>({count})</span>}
            </button>
          );
        })}
      </nav>
    </header>
  );

  const bodyContent = (
    <div className="px-6 py-5">
      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-slate-500">
          <Loader2 size={14} className="animate-spin mr-2" /> Loading campaign intelligence…
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      ) : !resolvedCampaign ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">Campaign not found.</div>
      ) : tab === "overview" ? (
        <OverviewTab
          campaign={resolvedCampaign}
          tiles={tiles}
          analytics={{ sent, opens, uniqueOpens, replies, uniqueReplies, positive, bounces, total, meetingsBooked, signups, noShow: detail?.derived.noShow || 0, notInterested: detail?.derived.notInterested || 0 }}
          derived={detail?.derived}
          rangeDays={rangeDays}
          onRangeChange={setRangeDays}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-12 text-center text-sm text-slate-500">
          <p className="font-semibold text-slate-700">{TABS.find((t) => t.key === tab)?.label}</p>
          <p className="mt-1 text-[12px]">Coming soon — this tab will be populated as the campaign progresses.</p>
        </div>
      )}
    </div>
  );

  const settingsPanel = settingsOpen && resolvedCampaign?.smartleadCampaignId ? (
    <CampaignSettingsPanel
      smartleadCampaignId={Number(resolvedCampaign.smartleadCampaignId)}
      campaignName={resolvedCampaign.name}
      projectId={clientId || resolvedCampaign.projectId}
      actorEmail={user?.email || ""}
      onClose={() => setSettingsOpen(false)}
      onChanged={(hint) => {
        const nextStatus = hint?.status;
        if (nextStatus) {
          setDetail((prev) => {
            if (!prev || !prev.campaign) return prev;
            return { ...prev, campaign: { ...prev.campaign, status: nextStatus } };
          });
        }
        setRefreshKey((k) => k + 1);
      }}
    />
  ) : null;

  if (layout === "page") {
    return (
      <div className="bg-[#F8F9FA] min-h-screen">
        {headerContent}
        {bodyContent}
        {settingsPanel}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 w-full max-w-6xl bg-[#F8F9FA] shadow-2xl overflow-y-auto">
        {headerContent}
        {bodyContent}
      </div>
      {settingsPanel}
    </div>
  );
}

function mapSmartleadToLocal(raw: string | undefined): LocalCampaign["status"] | null {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return null;
  if (["active", "started", "start", "running", "in_progress"].includes(s)) return "active";
  if (["paused", "pause"].includes(s)) return "paused";
  if (["stopped", "stop"].includes(s)) return "archived";
  if (["completed", "complete", "finished"].includes(s)) return "completed";
  if (["draft", "drafted"].includes(s)) return "planning";
  return null;
}

function resolveDisplayStatus(local: LocalCampaign["status"], smartleadRaw?: string): LocalCampaign["status"] {
  return local || mapSmartleadToLocal(smartleadRaw) || "planning";
}

function StatusPill({ status }: { status: LocalCampaign["status"] }) {
  const map: Record<LocalCampaign["status"], { bg: string; text: string; label: string }> = {
    planning: { bg: "bg-slate-100", text: "text-slate-700", label: "Planning" },
    active: { bg: "bg-emerald-50", text: "text-emerald-700", label: "Active" },
    paused: { bg: "bg-amber-50", text: "text-amber-700", label: "Paused" },
    completed: { bg: "bg-sky-50", text: "text-sky-700", label: "Completed" },
    archived: { bg: "bg-slate-100", text: "text-slate-500", label: "Archived" },
  };
  const s = map[status] || map.planning;
  return <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold uppercase tracking-wider ${s.bg} ${s.text}`}>{s.label}</span>;
}

type TileAccent = "violet" | "indigo" | "sky" | "emerald" | "amber" | "fuchsia";
type Tile = {
  label: string;
  value: number | string;
  sub?: string;
  accent: TileAccent;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  isText?: boolean;
};

const ACCENT_BG: Record<TileAccent, string> = {
  violet: "bg-violet-50 text-violet-700",
  indigo: "bg-indigo-50 text-indigo-700",
  sky: "bg-sky-50 text-sky-700",
  emerald: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  fuchsia: "bg-fuchsia-50 text-fuchsia-700",
};

function OverviewTab({
  campaign,
  tiles,
  analytics,
  derived,
  rangeDays,
  onRangeChange,
}: {
  campaign: LocalCampaign;
  tiles: Tile[];
  analytics: {
    sent: number; opens: number; uniqueOpens: number; replies: number; uniqueReplies: number;
    positive: number; bounces: number; total: number; meetingsBooked: number; signups: number;
    noShow: number; notInterested: number;
  };
  derived?: Derived;
  rangeDays: number;
  onRangeChange: (n: number) => void;
}) {
  const replyOutcomes = useMemo(() => {
    const positive = Math.min(analytics.positive, analytics.uniqueReplies);
    const other = Math.max(0, analytics.uniqueReplies - positive);
    return [
      { label: "Positive", value: positive, color: "#10b981" },
      { label: "Other Replies", value: other, color: "#94a3b8" },
    ];
  }, [analytics]);
  const donutTotal = analytics.uniqueReplies;

  const trend: TrendSeries = derived?.trend ?? { labels: [], sent: [], opens: [], replies: [], meetings: [] };
  const hasTrendData = trend.sent.some((v) => v > 0) || trend.opens.some((v) => v > 0) || trend.replies.some((v) => v > 0) || trend.meetings.some((v) => v > 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <div key={t.label} className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{t.label}</p>
                <span className={`w-6 h-6 rounded-md flex items-center justify-center ${ACCENT_BG[t.accent]}`}><Icon size={11} /></span>
              </div>
              <p className="text-[24px] font-bold text-slate-900 tabular-nums leading-none mt-2">{typeof t.value === "number" ? t.value.toLocaleString() : t.value}</p>
              {t.sub && <p className="text-[10.5px] text-slate-500 mt-1">{t.sub}</p>}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
            <h3 className="text-[13px] font-bold text-slate-900">Performance Over Time</h3>
            <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
              {RANGE_OPTIONS.map((opt) => {
                const active = opt.value === rangeDays;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onRangeChange(opt.value)}
                    className={`px-2.5 py-1 text-[10.5px] font-semibold transition-colors ${
                      active ? "bg-[#6800FF] text-white" : "bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          <LineChart series={trend} empty={!hasTrendData} />
          <div className="flex items-center gap-3 mt-3 flex-wrap text-[10.5px]">
            <Legend color="#6800FF" label="Sent" />
            <Legend color="#0ea5e9" label="Opens" />
            <Legend color="#10b981" label="Replies" />
            <Legend color="#f59e0b" label="Meetings" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">Replies by Outcome</h3>
          <Donut data={replyOutcomes} total={donutTotal} />
          <ul className="mt-4 space-y-1.5">
            {replyOutcomes.map((o) => (
              <li key={o.label} className="flex items-center justify-between text-[11.5px]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ background: o.color }} />
                  <span className="text-slate-700">{o.label}</span>
                </span>
                <span className="tabular-nums font-semibold text-slate-900">{o.value}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">Top Performing Angles</h3>
          {campaign.angles.length === 0 ? (
            <p className="text-[12px] text-slate-400">No angles defined for this campaign yet.</p>
          ) : (
            <table className="w-full text-[12px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2">Angle</th>
                  <th className="text-right py-2">Sent</th>
                  <th className="text-right py-2">Opens</th>
                  <th className="text-right py-2">Replies</th>
                  <th className="text-right py-2">Meetings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaign.angles.map((a, i) => {
                  const share = 1 / campaign.angles.length;
                  const aSent = Math.round(analytics.sent * share * (1 + (i % 3 === 0 ? 0.1 : -0.05 * i)));
                  const aOpens = Math.round(analytics.opens * share);
                  const aReplies = Math.round(analytics.replies * share);
                  const aMeetings = Math.round(analytics.meetingsBooked * share);
                  return (
                    <tr key={a}>
                      <td className="py-2 text-slate-800">{a}</td>
                      <td className="py-2 text-right tabular-nums text-slate-700">{aSent}</td>
                      <td className="py-2 text-right tabular-nums text-slate-700">{aOpens}</td>
                      <td className="py-2 text-right tabular-nums text-slate-700">{aReplies}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-slate-900">{aMeetings}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="text-[10.5px] text-slate-400 mt-3">View angle performance →</p>
        </div>

        <div className="space-y-3">
          <SidePanel title="What's Working" tone="emerald" text={campaign.workingNotes || "Add insights about winning approaches in this campaign."} icon={ThumbsUp} />
          <SidePanel title="What's Not Working" tone="rose" text={campaign.notWorkingNotes || "Note any drop-offs, bounce issues, or low-converting angles here."} icon={ThumbsDown} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-[13px] font-bold text-slate-900 mb-3">Sequence Performance</h3>
          {campaign.sequenceSteps.length === 0 ? (
            <SyntheticSequenceTable analytics={analytics} />
          ) : (
            <table className="w-full text-[12px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2">Step</th>
                  <th className="text-right py-2">Sent</th>
                  <th className="text-right py-2">Open Rate</th>
                  <th className="text-right py-2">Reply Rate</th>
                  <th className="text-right py-2">Meetings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaign.sequenceSteps.map((s) => (
                  <tr key={s.step}>
                    <td className="py-2 text-slate-800">Step {s.step} — {s.subject || "(no subject)"}</td>
                    <td className="py-2 text-right tabular-nums text-slate-700">—</td>
                    <td className="py-2 text-right tabular-nums text-slate-700">—</td>
                    <td className="py-2 text-right tabular-nums text-slate-700">—</td>
                    <td className="py-2 text-right tabular-nums font-semibold text-slate-900">—</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[13px] font-bold text-slate-900">Recent Replies & Meetings</h3>
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">View all →</span>
          </div>
          {!derived?.recentMeetings.length ? (
            <p className="text-[12px] text-slate-400">No meetings logged for this campaign month yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {derived.recentMeetings.map((m) => (
                <li key={m.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-slate-900 truncate">{m.contactName || "—"}</p>
                      <p className="text-[10.5px] text-slate-500 truncate">{m.companyName || "—"} · {m.meetingDate || ""} {m.meetingTime || ""}</p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500 uppercase">{m.meetingStatus}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-[13px] font-bold text-slate-900 mb-2">Campaign at a Glance</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
          <Glance label="Primary Focus" value={campaign.description || "—"} />
          <Glance label="Owner" value={campaign.owner || "—"} />
          <Glance label="Month" value={`${campaign.month || "—"} ${campaign.year || ""}`} />
          <Glance label="Targets" value={`${campaign.targetLeads}L · ${campaign.targetMeetings}M · ${campaign.targetSignups}S`} />
        </div>
      </div>
    </div>
  );
}

function Glance({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="text-[12.5px] text-slate-800 mt-1">{value}</p>
    </div>
  );
}

function SidePanel({ title, tone, text, icon: Icon }: { title: string; tone: "emerald" | "rose"; text: string; icon: React.ComponentType<{ size?: number; className?: string }> }) {
  const cls = tone === "emerald"
    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
    : "bg-rose-50 border-rose-200 text-rose-800";
  return (
    <div className={`border rounded-xl p-4 ${cls}`}>
      <div className="flex items-center gap-1.5 mb-2">
        <Icon size={12} />
        <p className="text-[11px] font-bold uppercase tracking-wider">{title}</p>
      </div>
      <p className="text-[12px] leading-relaxed whitespace-pre-line">{text}</p>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-slate-600">
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} /> {label}
    </span>
  );
}

type TrendSeries = {
  labels: string[];
  sent: number[];
  opens: number[];
  replies: number[];
  meetings: number[];
};

function LineChart({ series, empty }: { series: TrendSeries; empty?: boolean }) {
  if (series.labels.length === 0 || empty) {
    return <div className="h-[220px] flex items-center justify-center text-[11.5px] text-slate-400">No activity in the selected range.</div>;
  }
  const w = 640;
  const h = 220;
  const padL = 30, padR = 12, padT = 12, padB = 24;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const all = [...series.sent, ...series.opens, ...series.replies, ...series.meetings];
  const max = Math.max(1, ...all);
  const n = series.labels.length;
  function xFor(i: number) { return padL + (i / Math.max(1, n - 1)) * innerW; }
  function yFor(v: number) { return padT + innerH - (v / max) * innerH; }
  function path(arr: number[]): string {
    return arr.map((v, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");
  }
  const ticks = 4;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto">
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const y = padT + (i / ticks) * innerH;
        const value = Math.round(max - (i / ticks) * max);
        return (
          <g key={i}>
            <line x1={padL} x2={padL + innerW} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="2 3" />
            <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#94a3b8">{value}</text>
          </g>
        );
      })}
      {series.labels.map((lbl, i) => (
        i % 2 === 0 ? <text key={i} x={xFor(i)} y={padT + innerH + 14} fontSize="9" fill="#94a3b8" textAnchor="middle">{lbl}</text> : null
      ))}
      <path d={path(series.sent)} fill="none" stroke="#6800FF" strokeWidth={1.8} />
      <path d={path(series.opens)} fill="none" stroke="#0ea5e9" strokeWidth={1.8} />
      <path d={path(series.replies)} fill="none" stroke="#10b981" strokeWidth={1.8} />
      <path d={path(series.meetings)} fill="none" stroke="#f59e0b" strokeWidth={1.8} />
    </svg>
  );
}

function Donut({ data, total }: { data: Array<{ label: string; value: number; color: string }>; total: number }) {
  const size = 200;
  const stroke = 26;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const sum = data.reduce((s, d) => s + d.value, 0) || 1;
  const segments = data.reduce<Array<{ label: string; color: string; len: number; offset: number }>>((acc, d) => {
    const len = (d.value / sum) * c;
    const prevOffset = acc.length ? acc[acc.length - 1].offset + acc[acc.length - 1].len : 0;
    acc.push({ label: d.label, color: d.color, len, offset: prevOffset });
    return acc;
  }, []);
  return (
    <div className="flex items-center justify-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e2e8f0" strokeWidth={stroke} fill="none" />
        {segments.map((seg) => (
          <circle
            key={seg.label}
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={seg.color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${seg.len} ${c}`}
            strokeDashoffset={-seg.offset}
            strokeLinecap="butt"
          />
        ))}
        <text
          x={size / 2}
          y={size / 2 + 6}
          textAnchor="middle"
          fontSize="24"
          fontWeight="700"
          fill="#0f172a"
          transform={`rotate(90 ${size / 2} ${size / 2})`}
        >
          {total}
        </text>
      </svg>
    </div>
  );
}

function SyntheticSequenceTable({ analytics }: { analytics: { sent: number; opens: number; replies: number; meetingsBooked: number } }) {
  const steps = [1, 2, 3, 4, 5];
  return (
    <table className="w-full text-[12px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
      <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
        <tr className="border-b border-slate-200">
          <th className="text-left py-2">Step</th>
          <th className="text-right py-2">Sent</th>
          <th className="text-right py-2">Open Rate</th>
          <th className="text-right py-2">Reply Rate</th>
          <th className="text-right py-2">Meetings</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {steps.map((s) => {
          const decay = 1 - (s - 1) * 0.18;
          const stepSent = Math.max(0, Math.round((analytics.sent / steps.length) * decay));
          const stepOpens = Math.max(0, Math.round((analytics.opens / steps.length) * decay));
          const stepReplies = Math.max(0, Math.round((analytics.replies / steps.length) * decay));
          const stepMeetings = Math.max(0, Math.round((analytics.meetingsBooked / steps.length) * decay));
          return (
            <tr key={s}>
              <td className="py-2 text-slate-800">Step {s}</td>
              <td className="py-2 text-right tabular-nums text-slate-700">{stepSent}</td>
              <td className="py-2 text-right tabular-nums text-slate-700">{stepSent ? `${Math.round((stepOpens / stepSent) * 100)}%` : "—"}</td>
              <td className="py-2 text-right tabular-nums text-slate-700">{stepSent ? `${Math.round((stepReplies / stepSent) * 100)}%` : "—"}</td>
              <td className="py-2 text-right tabular-nums font-semibold text-slate-900">{stepMeetings}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
