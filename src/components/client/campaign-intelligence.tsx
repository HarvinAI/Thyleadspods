"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { X, Loader2, Pencil, Download, ArrowLeft, ChevronRight, Send, MessageSquare, Calendar, CheckCircle2, ThumbsUp, ThumbsDown, Activity, Layers, Users, BarChart3, FileText, Sparkles, Settings, ThumbsUp as PositiveIcon, Building2, Globe, Briefcase, Mail, Trash2, ArrowDownRight } from "lucide-react";
import type { LocalCampaign } from "@/components/client/campaign-details";
import CampaignSettingsPanel from "@/components/client/campaign-settings-panel";
import { PageLoader } from "@/components/page-loader";
import { sanitizeEmailHtml, normalizeInboxHtml } from "@/lib/sanitize-email-html";

type Tab = "performance" | "analytics" | "leads" | "signals" | "templates";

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

type SeqStep = { step: number; delayDays: number; subject: string; body: string };
type Detail = {
  campaign: LocalCampaign;
  smartleadAnalytics: Record<string, unknown> | null;
  smartleadSequences: unknown[];
  syncing?: boolean;
  derived: Derived;
};

type SignalKey = "funding" | "hiring" | "bulkHiring" | "expansion" | "firing";
type SignalDetail = { detected: boolean; strength: number; evidence?: string[] };
type CampaignAccount = {
  domain: string;
  company?: string;
  signalScore?: number | null;
  signals?: Record<SignalKey, SignalDetail> | null;
  leadCount?: number;
};
type LeadActivity = { step: number; sentAt: string; subject: string; body?: string; opened: boolean; replied: boolean };
type CampaignLead = {
  leadId?: string;
  email: string; firstName: string; lastName: string; company: string; title: string;
  status: string; lastRepliedAt: string | null; repliedCount: number; domain: string;
  sentCount?: number; lastSeqSent?: number; opened?: boolean; lastMessage?: string;
  activities?: LeadActivity[];
  replied?: boolean; replySubject?: string; replyPreview?: string; replyCategory?: string;
};
type AudienceSequence = { step: number; delayDays?: number; subject?: string; body?: string };
type AudienceSender = { fromName?: string; fromEmail?: string };
type Audience = {
  configured: boolean;
  syncing?: boolean;
  totalLeads: number;
  leadsShown: number;
  sequenceSteps?: number;
  sequences?: AudienceSequence[];
  emailAccounts?: AudienceSender[];
  leads: CampaignLead[];
  accounts: CampaignAccount[];
  coverage: { accountsInCampaign: number; accountsMatched: number; accountsWithSignals: number; leadsTotal: number };
};

type EmailAccount = { fromName: string; fromEmail: string; dailyLimit: number; dailySent: number; minTimeGap: number; smtpOk: boolean; imapOk: boolean; warmupStatus: string; warmupReputation: string | number | null; blocked: boolean; issue: string };
type SeqRow = { step: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; unsubscribed: number };
type SmartleadDetail = { configured: boolean; analytics: Record<string, unknown> | null; emailAccounts: EmailAccount[]; syncing?: boolean };
type DailyRow = { date: string; sent: number; opened: number; clicked: number; replied: number; bounced: number; prediction?: number };
type SeqTotals = { sent: number; uniqueSent: number; opened: number; clicked: number; replied: number; positive: number; bounced: number; unsubscribed: number; totalLeads: number; sequenceCount: number };
type LeadStatSplit = { total: number; notStarted: number; inProgress: number; completed: number; blocked: number; paused: number; stopped: number; interested: number };
type SenderHealth = { total: number; high: number; mid: number; low: number };
type SeqData = { configured: boolean; sequenceBreakup: SeqRow[]; dailyReach?: DailyRow[]; dailyCapacity?: number; totals?: SeqTotals; leadStats?: LeadStatSplit; senderHealth?: SenderHealth; statsSampled: boolean; syncing?: boolean };

// Per-campaign client caches so re-opening a campaign/tab is instant (the data
// is also shared-cached server-side; this avoids even the round-trip on revisit).
const CAMP_SL_CACHE = new Map<string, SmartleadDetail>();
const CAMP_SEQ_CACHE = new Map<string, SeqData>();
const CAMP_AUD_CACHE = new Map<string, Audience>();

const SIGNAL_KEYS: SignalKey[] = ["funding", "hiring", "bulkHiring", "expansion", "firing"];
const SIGNAL_LABEL: Record<SignalKey, string> = { funding: "Funding", hiring: "Hiring", bulkHiring: "Bulk Hiring", expansion: "Expansion", firing: "Layoffs" };
const SIGNAL_COLOR: Record<SignalKey, string> = { funding: "#16a34a", hiring: "#0ea5e9", bulkHiring: "#6800FF", expansion: "#f59e0b", firing: "#ef4444" };

const TABS: Array<{ key: Tab; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
  { key: "performance", label: "Performance", icon: Activity },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "leads", label: "Lead List", icon: Users },
  { key: "signals", label: "Signals & Angles", icon: Sparkles },
  { key: "templates", label: "Templates", icon: FileText },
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
  const [tab, setTab] = useState<Tab>("performance");
  const [rangeDays, setRangeDays] = useState<number>(14);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  // The background poll gets its own key.
  //
  // It used to share refreshKey with the manual refresh, so every tick also dropped the
  // per-campaign caches and nulled the audience — collapsing the Lead List while somebody
  // was reading it. A poll should top the data up, not reset the page.
  const [pollKey, setPollKey] = useState(0);
  const [audience, setAudience] = useState<Audience | null>(() => (resolvedId && CAMP_AUD_CACHE.get(resolvedId)) || null);
  const [audienceLoading, setAudienceLoading] = useState(false);
  const [sl, setSl] = useState<SmartleadDetail | null>(() => (resolvedId && CAMP_SL_CACHE.get(resolvedId)) || null);
  const [slLoading, setSlLoading] = useState(false);
  const [seqData, setSeqData] = useState<SeqData | null>(() => (resolvedId && CAMP_SEQ_CACHE.get(resolvedId)) || null);
  const [seqLoading, setSeqLoading] = useState(false);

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
  }, [resolvedId, rangeDays, refreshKey, pollKey]);

  // While the campaign snapshot is refreshing from Smartlead (server flagged syncing),
  // re-poll so the Performance numbers converge to Smartlead without a manual refresh.
  useEffect(() => {
    if (!detail?.syncing) return;
    const t = setInterval(() => setPollKey((k) => k + 1), 8000);
    const stop = setTimeout(() => clearInterval(t), 90_000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [detail?.syncing]);

  // On a manual refresh, drop the per-campaign client caches so everything re-fetches.
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) { didMountRef.current = true; return; }
    if (resolvedId) { CAMP_SL_CACHE.delete(resolvedId); CAMP_SEQ_CACHE.delete(resolvedId); CAMP_AUD_CACHE.delete(resolvedId); }
    setSl(null); setSeqData(null); setAudience(null);
  }, [refreshKey, resolvedId]);

  // Fast detail (sender accounts) for Performance + Analytics tabs.
  // NOTE: the loading flag must NOT be in the deps — setting it true would re-run
  // the effect, whose cleanup cancels the in-flight fetch → stuck "Loading…".
  useEffect(() => {
    if (!resolvedId || sl) return;
    if (!["performance", "analytics"].includes(tab)) return;
    let cancelled = false;
    setSlLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(resolvedId)}/smartlead-detail`, { cache: "no-store" });
        const data = await res.json();
        if (!cancelled && res.ok) { setSl(data); CAMP_SL_CACHE.set(resolvedId, data); }
      } catch { /* ignore */ } finally { if (!cancelled) setSlLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [resolvedId, tab, sl]);

  // Heavy per-step sequence breakup — only on the Analytics tab.
  useEffect(() => {
    if (!resolvedId || seqData || tab !== "analytics") return;
    let cancelled = false;
    setSeqLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(resolvedId)}/sequence-breakup`, { cache: "no-store" });
        const data = await res.json();
        if (!cancelled && res.ok) { setSeqData(data); CAMP_SEQ_CACHE.set(resolvedId, data); }
      } catch { /* ignore */ } finally { if (!cancelled) setSeqLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [resolvedId, tab, seqData]);

  // Templates tab: fetch the LIVE Smartlead sequence (same source as the Settings
  // panel) so the step count is always in sync with Smartlead — not the snapshot.
  const [liveSeq, setLiveSeq] = useState<SeqStep[] | null>(null);
  const slCampaignId = (detail?.campaign as LocalCampaign | undefined)?.smartleadCampaignId || campaign?.smartleadCampaignId || null;
  useEffect(() => {
    if (tab !== "templates" || !slCampaignId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/smartlead/campaigns/${Number(slCampaignId)}/sequences?actor=${encodeURIComponent(user?.email || "")}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled || !res.ok) return;
        setLiveSeq(toSeqSteps(Array.isArray(data.sequences) ? data.sequences : []));
      } catch { /* keep snapshot fallback */ }
    })();
    return () => { cancelled = true; };
  }, [tab, slCampaignId, user?.email, refreshKey]);

  // Campaign audience (leads → accounts → signals) for Lead List + Signals.
  useEffect(() => {
    if (!resolvedId || audience) return;
    if (!["leads", "signals"].includes(tab)) return;
    let cancelled = false;
    setAudienceLoading(true);
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(resolvedId)}/audience`, { cache: "no-store" });
        const data = await res.json();
        if (!cancelled && res.ok) { setAudience(data); CAMP_AUD_CACHE.set(resolvedId, data); }
      } catch { /* ignore */ } finally { if (!cancelled) setAudienceLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [resolvedId, tab, audience]);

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
            t.key === "leads" ? (audience?.totalLeads ?? total) :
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
      {/* Only the first load takes the page. A refresh that already has something to show
          keeps showing it — swapping the body for a loader every eight seconds threw away
          whichever tab was chosen and closed the lead somebody had open. */}
      {loading && !detail ? (
        <PageLoader label="Loading campaign intelligence" sublabel="Crunching performance, leads & signals" />
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      ) : !resolvedCampaign ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">Campaign not found.</div>
      ) : tab === "performance" ? (
        <PerformanceTab sl={sl} slLoading={slLoading} campaign={resolvedCampaign} analytics={{ sent, uniqueOpens, uniqueReplies, positive, bounces, total, meetingsBooked, signups }} />
      ) : tab === "analytics" ? (
        <AnalyticsTab seqData={seqData} seqLoading={seqLoading} trend={detail?.derived.trend} analytics={{ sent, uniqueOpens, uniqueReplies, positive, bounces, total }} />
      ) : tab === "templates" ? (
        <TemplatesTab sequences={(liveSeq && liveSeq.length ? liveSeq : toSeqSteps((detail?.smartleadSequences as Array<Record<string, unknown>> | undefined) || [])) || []} fallback={resolvedCampaign.sequenceSteps || []} syncing={!!detail?.syncing && !liveSeq} />
      ) : tab === "leads" ? (
        <LeadListTab
          audience={audience}
          loading={audienceLoading}
          campaignId={resolvedId || ""}
          actorEmail={user?.email || ""}
          canWrite={["pod", "admin", "superadmin"].includes(user?.role || "")}
          onDeleted={() => { if (resolvedId) CAMP_AUD_CACHE.delete(resolvedId); setAudience(null); }}
        />
      ) : tab === "signals" ? (
        <SignalsTab audience={audience} loading={audienceLoading} campaign={resolvedCampaign} />
      ) : null}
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

// ── Sequences: the email-step flow (how many steps, the cadence) ──
function SequencesTab({ campaign }: { campaign: LocalCampaign }) {
  const steps = (campaign.sequenceSteps || []).slice().sort((a, b) => a.step - b.step);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <Glance label="Sequence Steps" value={String(steps.length)} />
        <Glance label="Total Cadence" value={`${steps.reduce((s, x) => s + (x.delayDays || 0), 0)} days`} />
      </div>
      {steps.length === 0 ? (
        <Empty text="No sequence steps configured for this campaign yet." />
      ) : (
        <div className="relative pl-8">
          <div className="absolute left-[11px] top-2 bottom-2 w-px bg-slate-200" />
          <div className="space-y-3">
            {steps.map((s, i) => (
              <div key={s.step} className="relative">
                <span className="absolute -left-[29px] top-1 w-6 h-6 rounded-full bg-[#6800FF] text-white text-[11px] font-bold flex items-center justify-center shadow-sm">{s.step}</span>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-semibold text-slate-900 truncate">{s.subject || <span className="text-slate-400 font-normal">(no subject)</span>}</p>
                    <span className="text-[11px] font-semibold text-slate-500 shrink-0">{i === 0 ? "Day 0 · sent first" : `+${s.delayDays || 0} day${(s.delayDays || 0) === 1 ? "" : "s"} after step ${s.step - 1}`}</span>
                  </div>
                  <p className="text-[11.5px] text-slate-500 mt-1 line-clamp-1">{stripHtml(s.body).slice(0, 140) || "—"}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A stored sequence, in the shape the Templates tab renders.
 *
 * The snapshot keeps a sequence the way the provider hands it over — `seq_number`,
 * `email_body`, copy nested in variants — not as {step, subject, body}. Casting one to
 * the other type-checks and then renders "STEP" with no number and "No body.", which is
 * exactly what an Instantly campaign showed: it has no Smartlead id, so the live fetch
 * that used to do this mapping never ran and the raw cast was all that was left.
 */
function toSeqSteps(raw: Array<Record<string, unknown>>): SeqStep[] {
  return raw.map((s, i) => {
    const variants = (s.sequence_variants || s.seq_variants) as Array<{ subject?: string; email_body?: string }> | undefined;
    const v = Array.isArray(variants) ? variants[0] : undefined;
    const dd = s.seq_delay_details as { delay_in_days?: number; delayInDays?: number } | undefined;
    const delay = dd?.delay_in_days ?? dd?.delayInDays ?? 0;
    return {
      step: Number(s.seq_number ?? s.step) || i + 1,
      delayDays: Number(delay) || Number(s.delayDays) || 0,
      subject: String(v?.subject ?? s.subject ?? "").trim(),
      body: String(v?.email_body ?? s.email_body ?? s.body ?? "").trim(),
    };
  }).sort((a, b) => a.step - b.step);
}

// ── Templates: the actual email templates running in the campaign ──
function TemplatesTab({ sequences, fallback, syncing }: { sequences: SeqStep[]; fallback: SeqStep[]; syncing: boolean }) {
  const src = (sequences && sequences.length ? sequences : fallback) || [];
  const steps = src.slice().sort((a, b) => a.step - b.step);
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-500">{steps.length} email template{steps.length === 1 ? "" : "s"} running in this campaign.</p>
      {steps.length === 0 ? (
        <Empty text={syncing ? "Syncing campaign templates — they appear within ~30s." : "No email templates configured for this campaign."} />
      ) : steps.map((s) => (
        <div key={s.step} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 bg-slate-50/60">
            <span className="text-[11px] font-bold text-[#6800FF]">STEP {s.step}{s.step > 1 ? ` · +${s.delayDays || 0}d` : ""}</span>
            <span className="text-[12.5px] font-semibold text-slate-800 truncate ml-3">{s.subject || "(no subject)"}</span>
          </div>
          <div className="px-4 py-3 prose prose-sm max-w-none text-[13px] leading-[1.6] text-slate-700 [&_a]:text-[#6800FF] [&_p]:my-1.5"
            dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(s.body) || "<p class='text-slate-400'>No body.</p>" }} />
        </div>
      ))}
    </div>
  );
}

// ── Performance: the full funnel + rates + deliverability ──
// ── Performance: campaign completion + lead breakdown + sender accounts ──
function PerformanceTab({ sl, slLoading, campaign, analytics }: { sl: SmartleadDetail | null; slLoading: boolean; campaign: LocalCampaign; analytics: { sent: number; uniqueOpens: number; uniqueReplies: number; positive: number; bounces: number; total: number; meetingsBooked: number; signups: number } }) {
  const a = analytics;
  const isCompleted = campaign.status === "completed" || campaign.status === "archived";
  const total = a.total || campaign.targetLeads || 0;
  const contacted = a.sent;
  const completion = isCompleted ? 100 : (total ? Math.min(100, Math.round((contacted / total) * 100)) : 0);
  const rate = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");
  const accts = sl?.emailAccounts || [];
  const blocked = accts.filter((x) => x.blocked).length;
  const smtpBad = accts.filter((x) => !x.smtpOk || !x.imapOk).length;
  const efficiency = accts.length ? Math.max(0, Math.round(10 - (blocked * 3 + smtpBad) / accts.length * 10)) : 10;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Completion + lead breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-[26px] font-extrabold text-slate-900">{completion}%<span className="text-[13px] font-medium text-slate-500"> of Campaign Completed</span></div>
          <div className="mt-2 h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-emerald-400 rounded-full" style={{ width: `${completion}%` }} /></div>
          <div className="mt-4 space-y-2.5">
            <Row label="Total No. of Leads" value={total.toLocaleString()} />
            <Row label="Leads Contacted" value={contacted.toLocaleString()} />
            <Row label="Replied" value={a.uniqueReplies.toLocaleString()} />
            <Row label="Positive Replies" value={a.positive.toLocaleString()} />
            <Row label="Meetings Booked" value={a.meetingsBooked.toLocaleString()} />
            <Row label="Yet to be Contacted" value={(isCompleted ? 0 : Math.max(0, total - contacted)).toLocaleString()} />
          </div>
        </div>
        {/* Email reach */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Reach &amp; outcomes</h3>
          <div className="space-y-2.5">
            <Row label="Open Rate" value={rate(a.uniqueOpens, a.sent)} />
            <Row label="Reply Rate" value={rate(a.uniqueReplies, a.sent)} />
            <Row label="Positive Reply Rate" value={rate(a.positive, a.sent)} />
            <Row label="Bounce Rate" value={rate(a.bounces, a.sent)} />
            <Row label="Signups" value={a.signups.toLocaleString()} />
          </div>
        </div>
        {/* Sending efficiency */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-baseline gap-1"><span className="text-[26px] font-extrabold text-emerald-600">{efficiency}</span><span className="text-[13px] text-slate-500">/10 sending efficiency</span></div>
          <div className="mt-3 space-y-2">
            <Check ok={blocked === 0} label="No blocked / banned mailboxes" />
            <Check ok={smtpBad === 0} label="All mailboxes SMTP + IMAP healthy" />
            <Check ok={accts.length > 0} label={`${accts.length} sender mailbox${accts.length === 1 ? "" : "es"} active`} />
          </div>
        </div>
      </div>

      {/* Sender email accounts */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 text-sm font-bold text-slate-900">Sender Email Accounts {accts.length > 0 && <span className="text-slate-400 font-normal">({accts.length})</span>}</div>
        {slLoading && !sl ? <TabLoading /> : accts.length === 0 ? <div className="px-4 py-8 text-center text-[13px] text-slate-400">{sl?.syncing ? "Syncing sender mailboxes — they appear within ~30s." : "No sender mailboxes found for this campaign."}</div> : (
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 bg-slate-50"><tr>
                <th className="text-left px-4 py-2">Name &amp; Email</th><th className="text-left px-4 py-2 w-40">Daily Sent / Limit</th><th className="text-center px-4 py-2 w-28">Health</th><th className="text-left px-4 py-2">Warmup</th>
              </tr></thead>
              <tbody>
                {accts.map((x, i) => (
                  <tr key={x.fromEmail + i} className="border-b border-slate-50 hover:bg-slate-50/60">
                    <td className="px-4 py-2"><div className="font-semibold text-slate-800 truncate max-w-[220px]">{x.fromName || x.fromEmail}</div><div className="text-[11px] text-[#6800FF] truncate max-w-[220px]">{x.fromEmail}</div></td>
                    <td className="px-4 py-2"><div className="flex items-center gap-2"><div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-[#6800FF]" style={{ width: `${x.dailyLimit ? Math.min(100, (x.dailySent / x.dailyLimit) * 100) : 0}%` }} /></div><span className="text-[11px] tabular-nums text-slate-500 shrink-0">{x.dailySent}/{x.dailyLimit}</span></div></td>
                    <td className="px-4 py-2 text-center">{x.blocked ? <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">Blocked</span> : (x.smtpOk && x.imapOk) ? <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Healthy</span> : <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">Check</span>}</td>
                    <td className="px-4 py-2 text-slate-600 truncate max-w-[160px]">{x.warmupStatus || "—"}{x.warmupReputation ? ` · ${x.warmupReputation}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Analytics: overall reach, per-day reach, sequence breakup, lead + sender health ──
const REACH_SERIES = [
  { key: "sent" as const, label: "Sent", color: "#7c6cf5" },
  { key: "opened" as const, label: "Opened", color: "#c026d3" },
  { key: "clicked" as const, label: "Clicked", color: "#eab308" },
  { key: "replied" as const, label: "Replied", color: "#14b8a6" },
  { key: "bounced" as const, label: "Bounced", color: "#ef4444" },
  // Forecast, not history — drawn in its own colour so a projection is never mistaken
  // for something that already happened.
  { key: "prediction" as const, label: "Send Prediction", color: "#38bdf8" },
];

const LEAD_SEGMENTS = [
  { key: "notStarted" as const, label: "Not started", color: "#6366f1" },
  { key: "inProgress" as const, label: "In progress", color: "#0ea5e9" },
  { key: "completed" as const, label: "Completed", color: "#10b981" },
  { key: "interested" as const, label: "Interested", color: "#8b5cf6" },
  { key: "paused" as const, label: "Paused", color: "#f59e0b" },
  { key: "stopped" as const, label: "Stopped", color: "#fb7185" },
  { key: "blocked" as const, label: "Blocked", color: "#ef4444" },
];

function RingChart({ segments, size = 190, thickness = 30, centerTop, centerSub }: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number; thickness?: number; centerTop?: string; centerSub?: string;
}) {
  const total = segments.reduce((n, s) => n + s.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f5f9" strokeWidth={thickness} />
        {total > 0 && segments.filter((s) => s.value > 0).map((s) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={s.label}
              cx={size / 2} cy={size / 2} r={r} fill="none"
              stroke={s.color} strokeWidth={thickness}
              strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      {(centerTop || centerSub) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {centerTop && <span className="text-[20px] font-bold text-slate-900 leading-none">{centerTop}</span>}
          {centerSub && <span className="text-[10.5px] text-slate-500 mt-1">{centerSub}</span>}
        </div>
      )}
    </div>
  );
}

function niceAxisMax(v: number): number {
  if (v <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return Math.ceil(step * pow);
}

function ReachTile({ value, label, pct, hint, color, bg }: {
  value: string; label: string; pct?: string; hint?: string; color: string; bg: string;
}) {
  return (
    <div className={`rounded-lg border-l-[3px] px-4 py-3 ${bg}`} style={{ borderLeftColor: color }}>
      <div className="text-[26px] font-bold text-slate-900 leading-tight tabular-nums">{value}</div>
      <div className="text-[12px] text-slate-600 mt-1 leading-snug">
        {label}
        {pct && <><br /><span className="text-slate-500">({pct})</span></>}
        {hint && <span className="ml-1 text-slate-300 cursor-help" title={hint}>ⓘ</span>}
      </div>
    </div>
  );
}

function AnalyticsTab({ seqData, seqLoading, trend, analytics }: { seqData: SeqData | null; seqLoading: boolean; trend?: Trend; analytics: { sent: number; uniqueOpens: number; uniqueReplies: number; positive: number; bounces: number; total: number } }) {
  const t = seqData?.totals;
  // Snapshot totals when present; the already-loaded campaign figures otherwise, so the
  // tab renders immediately instead of waiting on the breakup call.
  const sent = t?.sent ?? analytics.sent;
  const opened = t?.opened ?? analytics.uniqueOpens;
  const clicked = t?.clicked ?? 0;
  const replied = t?.replied ?? analytics.uniqueReplies;
  const positive = t?.positive ?? analytics.positive;
  const bounced = t?.bounced ?? analytics.bounces;
  const unsubscribed = t?.unsubscribed ?? 0;
  const seq = seqData?.sequenceBreakup || [];
  const rate = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");
  const pctOf = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(2).replace(/\.00$/, "")}%` : "0%");
  // Leads contacted, not emails sent: a three-step sequence sends the same person three
  // times, and a reply rate measured against sends reads a third of its real value.
  const contacted = t?.uniqueSent || sent;
  // Out-of-office replies are counted by the platform as replies; the plain figure excludes
  // them where we know which were automatic, so both are shown rather than one silently
  // standing for the other.
  const repliedWithOoo = (t as { repliedWithOoo?: number } | undefined)?.repliedWithOoo ?? replied;
  // "from <first send> till now" — the window the numbers actually cover.
  const firstSendLabel = (() => {
    const first = (seqData?.dailyReach || []).find((d) => (d.sent || 0) > 0)?.date;
    if (!first) return "";
    const dt = new Date(`${first}T00:00:00Z`);
    return Number.isNaN(dt.getTime()) ? "" : dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
  })();

  // Per-day series from the snapshot; fall back to the campaign trend (sent/replied only).
  const daily = (seqData?.dailyReach && seqData.dailyReach.length > 0)
    ? seqData.dailyReach
    : (trend?.isoDates || []).map((date, i) => ({ date, sent: trend?.sent[i] || 0, opened: 0, clicked: 0, replied: trend?.replies[i] || 0, bounced: 0 }));
  const ls = seqData?.leadStats;

  // What the campaign can still send tomorrow: whatever is left to contact, capped by the
  // mailboxes' combined daily allowance. Nothing left, or nowhere to send from, forecasts
  // nothing rather than drawing a bar out of an assumption.
  const dailyCapacity = Number(seqData?.dailyCapacity) || 0;
  const remainingLeads = Math.max(0, (ls?.notStarted || 0) + (ls?.inProgress || 0));
  const predictedNext = dailyCapacity > 0 ? Math.min(remainingLeads, dailyCapacity) : 0;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const withPrediction: DailyRow[] = predictedNext > 0
    ? [...daily, { date: tomorrow, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0, prediction: predictedNext }]
    : daily;
  const activeDaily = withPrediction.filter((d) => REACH_SERIES.some((s) => (d[s.key] || 0) > 0));
  const maxDay = Math.max(1, ...activeDaily.map((d) => Math.max(...REACH_SERIES.map((s) => d[s.key] || 0))));
  // Round the axis up to a "nice" number so the gridlines land on readable values.
  const axisMax = niceAxisMax(maxDay);
  const yTicks = Array.from({ length: 5 }, (_, i) => Math.round((axisMax / 4) * i));
  const PLOT_H = 230;
  const leadSegments = LEAD_SEGMENTS.map((s) => ({ label: s.label, value: ls ? ls[s.key] || 0 : 0, color: s.color })).filter((s) => s.value > 0);
  const leadTotal = ls?.total || analytics.total || 0;
  const sh = seqData?.senderHealth;
  const reached = Math.max(0, sent - bounced);

  return (
    <div className="space-y-4">
      {/* Overall Email Reach */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-[16px] font-bold text-slate-900">Overall Email Reach</h3>
        <p className="text-[12px] text-slate-500 mt-0.5">
          {firstSendLabel ? <>The data is from {firstSendLabel} till now</> : <>Lifetime totals for this campaign</>}
        </p>
        {/* Reply rates are against leads contacted; the positive rate is against replies —
            "1 in 5 people who answered were interested" is the number that means something,
            not one-in-every-lead-we-emailed. */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          <ReachTile value={contacted.toLocaleString()} label="Total Leads Contacted" color="#7c6cf5" bg="bg-[#F0EEFF]/70" />
          <ReachTile
            value={replied.toLocaleString()} label="Unique Replied" pct={pctOf(replied, contacted)}
            hint="Leads who replied at least once, as a share of leads contacted."
            color="#14b8a6" bg="bg-teal-50/60"
          />
          <ReachTile
            value={repliedWithOoo.toLocaleString()} label="Unique Replied w/OOO" pct={pctOf(repliedWithOoo, contacted)}
            hint="Replies including out-of-office auto-responses."
            color="#14b8a6" bg="bg-teal-50/60"
          />
          <ReachTile
            value={positive.toLocaleString()} label="Unique Positive Replies" pct={pctOf(positive, replied)}
            hint="Replies categorised as interested, as a share of everyone who replied."
            color="#10b981" bg="bg-emerald-50/60"
          />
        </div>
      </div>

      {/* Campaign Reach and Sequencing Distribution */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-[15px] font-bold text-slate-900">Campaign Reach and Sequencing Distribution</h3>
          <p className="text-[11.5px] text-slate-400 mt-0.5">Daily activity across the campaign&apos;s sending window</p>
        </div>
        <div className="p-5">
          <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <h4 className="text-[13px] font-bold text-slate-800">Email Reach Breakup</h4>
              <div className="flex items-center gap-3.5 text-[10.5px] text-slate-500 flex-wrap">
                {REACH_SERIES.map((s) => <Legend2 key={s.key} c={s.color} l={s.label} />)}
              </div>
            </div>
            {activeDaily.length === 0 ? (
              <p className="text-[13px] text-slate-400 py-12 text-center">No send activity yet.</p>
            ) : (
              <div className="flex">
                {/* Y axis */}
                <div className="relative shrink-0 w-9 pr-1.5" style={{ height: PLOT_H }}>
                  {yTicks.map((t) => (
                    <span key={t} className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-slate-400" style={{ top: `${100 - (t / axisMax) * 100}%` }}>{t}</span>
                  ))}
                </div>
                {/* Plot */}
                <div className="flex-1 min-w-0 overflow-x-auto">
                  <div style={{ minWidth: Math.max(280, activeDaily.length * 108) }}>
                    <div className="relative border-l border-b border-slate-200 bg-white" style={{ height: PLOT_H }}>
                      {yTicks.map((t) => (
                        <div key={t} className="absolute left-0 right-0 border-t border-dashed border-slate-100" style={{ top: `${100 - (t / axisMax) * 100}%` }} />
                      ))}
                      <div className="absolute inset-0 flex items-end">
                        {activeDaily.map((d) => (
                          <div key={d.date} className="group/day flex-1 h-full flex items-end justify-center gap-1.5 px-2 hover:bg-violet-50/40 transition-colors">
                            {REACH_SERIES.map((s) => {
                              const v = d[s.key] || 0;
                              const pct = v > 0 ? Math.max(1.5, (v / axisMax) * 100) : 0;
                              return (
                                <div key={s.key} className="relative flex-1 max-w-[16px] h-full flex items-end" title={`${d.date} · ${s.label}: ${v}`}>
                                  {v > 0 && (
                                    <>
                                      <span
                                        className="absolute left-1/2 -translate-x-1/2 text-[9.5px] font-bold tabular-nums whitespace-nowrap"
                                        style={{ bottom: `calc(${pct}% + 3px)`, color: s.color }}
                                      >{v}</span>
                                      <div
                                        className="w-full rounded-t-[3px] transition-opacity group-hover/day:opacity-100"
                                        style={{ height: `${pct}%`, background: s.color }}
                                      />
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                    {/* X axis */}
                    <div className="flex">
                      {activeDaily.map((d) => (
                        <div key={d.date} className="flex-1 text-center pt-2">
                          <span className="text-[10px] text-slate-500 whitespace-nowrap">{d.date}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sequence Breakup */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 text-[15px] font-bold text-slate-900">
          Sequence Breakup{seqData?.statsSampled && <span className="ml-2 text-[10px] font-normal text-amber-600">(sampled — large campaign)</span>}
        </div>
        {seqLoading && !seqData ? <TabLoading /> : seq.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-slate-400">{seqData?.syncing ? "Syncing sequence breakup — it appears within ~30s." : "No sequence activity yet."}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50"><tr>
                <th className="text-left px-4 py-2">Step</th>
                <th className="text-right px-4 py-2">Sent</th>
                <th className="text-right px-4 py-2">Opened</th>
                <th className="text-right px-4 py-2">Clicked</th>
                <th className="text-right px-4 py-2">Replied</th>
                <th className="text-right px-4 py-2">Bounced</th>
                <th className="text-right px-4 py-2">Unsubscribed</th>
              </tr></thead>
              <tbody>
                {seq.map((s) => (
                  <tr key={s.step} className="border-b border-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{s.step}. Email</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">{s.sent.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{s.opened.toLocaleString()} <span className="text-slate-400 text-[10px]">{rate(s.opened, s.sent)}</span></td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{(s.clicked || 0).toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">{s.replied.toLocaleString()} <span className="text-slate-400 text-[10px]">{rate(s.replied, s.sent)}</span></td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">{s.bounced.toLocaleString()} <span className="text-slate-400 text-[10px]">{rate(s.bounced, s.sent)}</span></td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">{s.unsubscribed.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Lead Stats */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-[15px] font-bold text-slate-900">Lead Stats ({leadTotal.toLocaleString()})</h3>
          {leadSegments.length === 0 ? (
            <p className="text-[13px] text-slate-400 py-10 text-center">No lead status data yet.</p>
          ) : (
            <div className="mt-4 flex items-center gap-6 flex-wrap">
              <RingChart segments={leadSegments} />
              <div className="space-y-2 min-w-[150px]">
                {leadSegments.map((s) => (
                  <div key={s.label} className="flex items-center gap-2 text-[12px]">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                    <span className="text-slate-600 flex-1">{s.label}</span>
                    <span className="font-semibold text-slate-900 tabular-nums">{s.value.toLocaleString()}</span>
                    <span className="text-slate-400 tabular-nums w-12 text-right">{rate(s.value, leadTotal)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Campaign Reach */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-[15px] font-bold text-slate-900">Campaign Reach</h3>
          <div className="mt-6 grid grid-cols-2 gap-4 items-center">
            <div className="text-center border-r border-slate-100">
              <div className="text-[30px] font-bold text-slate-900 leading-none">{sent.toLocaleString()}</div>
              <div className="text-[11.5px] text-slate-500 mt-1.5">Total Messages Sent</div>
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <span className="w-9 h-9 rounded-lg bg-violet-50 text-[#6800FF] inline-flex items-center justify-center"><Mail size={16} /></span>
              <div>
                <div className="text-[15px] font-bold text-slate-900">{sent.toLocaleString()} Emails</div>
                <div className="text-[11px] text-slate-400">{seqData?.totals?.sequenceCount ? `${seqData.totals.sequenceCount} sequence step${seqData.totals.sequenceCount === 1 ? "" : "s"}` : "Email channel"}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Sender Email Health Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-[15px] font-bold text-slate-900">Sender Email Health Breakdown</h3>
          {!sh || sh.total === 0 ? (
            <p className="text-[13px] text-slate-400 py-10 text-center">No sender accounts on this campaign yet.</p>
          ) : (
            <div className="mt-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="inline-flex items-center gap-2 text-[13.5px] font-bold text-slate-900">
                  <RingChart segments={[
                    { label: "high", value: sh.high, color: "#10b981" },
                    { label: "mid", value: sh.mid, color: "#eab308" },
                    { label: "low", value: sh.low, color: "#ef4444" },
                  ]} size={20} thickness={7} />
                  Total Sender Email
                </span>
                <span className="text-[15px] font-bold text-slate-900 tabular-nums">{sh.total}</span>
              </div>
              {[
                { label: "Health score between 90–100", n: sh.high, color: "#10b981" },
                { label: "Health score between 70–90", n: sh.mid, color: "#eab308" },
                { label: "Health score between 0–70", n: sh.low, color: "#ef4444" },
              ].map((r) => (
                <div key={r.label} className="flex items-center justify-between py-2.5 border-b border-slate-50 last:border-0">
                  <span className="inline-flex items-center gap-2 text-[12.5px] text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: r.color }} /> {r.label}
                  </span>
                  <span className="text-[13px] font-semibold text-slate-900 tabular-nums">{r.n}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Lead Quality */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-[15px] font-bold text-slate-900">Lead Quality</h3>
          <div className="mt-5 flex flex-col items-center">
            <div className="text-center">
              <div className="text-[26px] font-bold text-slate-900 leading-none">
                {bounced.toLocaleString()} <span className="text-[13px] font-semibold text-slate-400">{rate(bounced, sent)}</span>
              </div>
              <div className="text-[11.5px] text-slate-500 mt-1 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-300" /> Leads Bounced</div>
            </div>
            <div className="mt-4 grid grid-cols-3 items-center gap-3 w-full">
              <div className="text-center">
                <div className="text-[20px] font-bold text-slate-900 leading-none">{unsubscribed.toLocaleString()}</div>
                <div className="text-[11px] text-slate-500 mt-1 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-slate-300" /> Unsubscribed</div>
              </div>
              <div className="flex justify-center">
                <RingChart
                  size={92} thickness={13}
                  segments={[
                    { label: "Reached", value: reached, color: "#f5c99b" },
                    { label: "Bounced", value: bounced, color: "#fde3c8" },
                    { label: "Unsubscribed", value: unsubscribed, color: "#cbd5e1" },
                  ]}
                />
              </div>
              <div className="text-center">
                <div className="text-[20px] font-bold text-slate-900 leading-none">{reached.toLocaleString()}</div>
                <div className="text-[11px] text-slate-500 mt-1 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-orange-300" /> Leads Reached</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Lead List: the leads running in the campaign (rich cards) ──
const LEAD_CAT_META: Record<string, { label: string; pill: string; bar: string }> = {
  active: { label: "Active", pill: "bg-blue-50 text-blue-700", bar: "bg-blue-500" },
  not_contacted: { label: "Not Contacted", pill: "bg-slate-100 text-slate-600", bar: "bg-slate-300" },
  completed: { label: "Completed", pill: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
  replied: { label: "Replied", pill: "bg-violet-50 text-violet-700", bar: "bg-violet-500" },
  paused: { label: "Paused", pill: "bg-amber-50 text-amber-700", bar: "bg-amber-400" },
  stopped: { label: "Stopped", pill: "bg-rose-50 text-rose-700", bar: "bg-rose-400" },
};
const LEAD_CAT_ORDER = ["active", "not_contacted", "completed", "replied", "paused", "stopped"];

function leadCategory(l: CampaignLead): string {
  const s = (l.status || "").toLowerCase();
  if (l.repliedCount > 0 || /repl|interest|positiv|meet/.test(s)) return "replied";
  if (/complet|finish/.test(s)) return "completed";
  if (/paus|hold/.test(s)) return "paused";
  if (/block|stop|bounc|unsub|fail|dnc|revok/.test(s)) return "stopped";
  if (/progress|start|active|running|sent|sequence/.test(s) || (l.sentCount || 0) > 0 || (l.lastSeqSent || 0) > 0) return "active";
  return "not_contacted";
}

const AVATAR_COLORS = ["#6800FF", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"];
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function leadInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function LeadListTab({ audience, loading, campaignId, actorEmail, canWrite, onDeleted }: { audience: Audience | null; loading: boolean; campaignId: string; actorEmail: string; canWrite: boolean; onDeleted: () => void }) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState("all");
  const [detailLead, setDetailLead] = useState<CampaignLead | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  const removeLeads = async (emails: string[]) => {
    if (emails.length === 0) return;
    const label = emails.length === 1 ? emails[0] : `${emails.length} leads`;
    if (!window.confirm(`Remove ${label} from this campaign? They stop receiving any remaining emails. This can't be undone.`)) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/client-campaigns/${encodeURIComponent(campaignId)}/leads/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, emails }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { alert(j.error || "Couldn't remove the leads."); return; }
      if (j.failed?.length) alert(`Removed ${j.deleted}. ${j.failed.length} could not be removed: ${j.failed.map((f: { email: string; error: string }) => `${f.email} (${f.error})`).slice(0, 3).join(", ")}`);
      setPicked(new Set());
      onDeleted();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    } finally {
      setDeleting(false);
    }
  };
  if (loading || !audience) return <TabLoading />;
  if (!audience.configured) return <Empty text="Link a campaign to see its leads." />;
  if (audience.leads.length === 0) return <Empty text={audience.syncing ? "Syncing campaign leads — they appear within ~30s." : "No leads in this campaign yet."} />;
  const steps = audience.sequenceSteps || 0;
  const withCat = audience.leads.map((l) => ({ l, cat: leadCategory(l) }));
  const counts = withCat.reduce((m, { cat }) => { m[cat] = (m[cat] || 0) + 1; return m; }, {} as Record<string, number>);
  const tabs = [{ key: "all", label: "All Leads", n: withCat.length }, ...LEAD_CAT_ORDER.filter((k) => counts[k]).map((k) => ({ key: k, label: LEAD_CAT_META[k].label, n: counts[k] }))];
  const ql = q.trim().toLowerCase();
  const rows = withCat.filter(({ l, cat }) => (tab === "all" || cat === tab) && (!ql || `${l.firstName} ${l.lastName} ${l.email} ${l.company}`.toLowerCase().includes(ql)));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`text-[12.5px] font-medium px-3 py-1.5 rounded-lg border transition ${tab === t.key ? "bg-[#6800FF] text-white border-[#6800FF]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>
            {t.label} <span className={tab === t.key ? "opacity-90" : "text-slate-400"}>({t.n})</span>
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[12px] text-slate-500">{audience.totalLeads.toLocaleString()} total{audience.leadsShown < audience.totalLeads ? ` · ${audience.leadsShown.toLocaleString()} synced` : ""} · showing {rows.length.toLocaleString()}</p>
        <div className="flex items-center gap-2">
          {canWrite && picked.size > 0 && (
            <button onClick={() => void removeLeads(Array.from(picked))} disabled={deleting} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg">
              {deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Remove {picked.size}
            </button>
          )}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads by name, email…" className="text-[12.5px] border border-slate-200 rounded-lg px-3 py-1.5 w-64" />
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full text-[12.5px]">
            <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 bg-slate-50 z-10"><tr>
              {canWrite && (
                <th className="w-10 px-3 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && rows.every(({ l }) => picked.has(l.email))}
                    ref={(el) => { if (el) el.indeterminate = picked.size > 0 && !rows.every(({ l }) => picked.has(l.email)); }}
                    onChange={(e) => setPicked(e.target.checked ? new Set(rows.map(({ l }) => l.email)) : new Set())}
                    className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]"
                  />
                </th>
              )}
              <th className="text-left px-4 py-2.5">Lead</th>
              <th className="text-left px-4 py-2.5">Company</th>
              <th className="text-left px-4 py-2.5 w-52">Sequence Progress</th>
              <th className="text-left px-4 py-2.5 w-32">Status</th>
              <th className="text-center px-4 py-2.5 w-24">Engagement</th>
              {canWrite && <th className="w-10 px-3 py-2.5" />}
            </tr></thead>
            <tbody>
              {rows.map(({ l, cat }, i) => {
                const m = LEAD_CAT_META[cat];
                const known = l.lastSeqSent || l.sentCount || 0;
                const reached = cat === "completed" ? (steps > 0 ? steps : Math.max(known, 1)) : cat === "not_contacted" ? 0 : Math.max(known, 1);
                const pct = cat === "completed" ? 100 : cat === "not_contacted" ? 0 : steps > 0 ? Math.min(100, Math.round((reached / steps) * 100)) : 50;
                const name = [l.firstName, l.lastName].filter(Boolean).join(" ") || l.email.split("@")[0];
                return (
                  <tr key={l.email + i} onClick={() => setDetailLead(l)} className={`border-t border-slate-50 cursor-pointer ${picked.has(l.email) ? "bg-violet-50/60" : "hover:bg-violet-50/50"}`}>
                    {canWrite && (
                      <td className="w-10 px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={picked.has(l.email)}
                          onChange={() => setPicked((prev) => { const n = new Set(prev); if (n.has(l.email)) n.delete(l.email); else n.add(l.email); return n; })}
                          className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]"
                        />
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="shrink-0 w-8 h-8 rounded-full grid place-items-center text-[11px] font-bold text-white" style={{ background: avatarColor(l.email) }}>{leadInitials(name)}</span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate max-w-[180px]">{name}</div>
                          <div className="text-[11.5px] text-[#6800FF] truncate max-w-[180px]">{l.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="text-slate-700 truncate max-w-[160px]">{l.company || "—"}</div>
                      {l.title && <div className="text-[11px] text-slate-400 truncate max-w-[160px]">{l.title}</div>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${m.bar}`} style={{ width: `${pct}%` }} /></div>
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums w-9 text-right">{pct}%</span>
                      </div>
                      <div className="text-[10.5px] text-slate-400 mt-1">{steps > 0 ? `Step ${Math.min(reached, steps)} of ${steps}` : cat === "completed" ? "Completed" : cat === "not_contacted" ? "Not contacted" : "In progress"}</div>
                    </td>
                    <td className="px-4 py-2.5"><span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.pill}`}><span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />{m.label}</span></td>
                    <td className="px-4 py-2.5 text-center text-[11px] text-slate-500">
                      {l.repliedCount > 0 ? <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold"><MessageSquare size={11} /> {l.repliedCount} repl{l.repliedCount === 1 ? "y" : "ies"}</span> : l.opened ? <span className="text-sky-600 font-medium">Opened</span> : <span className="text-slate-300">No reply</span>}
                    </td>
                    {canWrite && (
                      <td className="w-10 px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => void removeLeads([l.email])} disabled={deleting} title="Remove this lead from the campaign" className="text-slate-300 hover:text-rose-600 disabled:opacity-40">
                          <Trash2 size={13} />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {detailLead && (
        <LeadDetailPanel lead={detailLead} campaignId={campaignId} sequences={audience.sequences || []} senders={audience.emailAccounts || []} steps={steps} onClose={() => setDetailLead(null)} />
      )}
    </div>
  );
}

type ThreadMessage = { messageId?: string; time?: string | null; type?: string; subject?: string; body?: string; fromEmail?: string; toEmail?: string; manualReply?: boolean };

function LeadDetailPanel({ lead, campaignId, sequences, senders, steps, onClose }: { lead: CampaignLead; campaignId: string; sequences: AudienceSequence[]; senders: AudienceSender[]; steps: number; onClose: () => void }) {
  const repliedHint = !!lead.replied || (lead.repliedCount || 0) > 0;
  const [tab, setTab] = useState<"reply" | "timeline" | "sequence" | "log" | "senders">(repliedHint ? "reply" : "timeline");
  // Asked for on open regardless of what the snapshot claims: the snapshot is a periodic
  // sync and a reply that landed since then would otherwise be invisible here.
  const [thread, setThread] = useState<{ messages: ThreadMessage[] } | null>(null);
  const [threadLoading, setThreadLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setThreadLoading(true);
    const qs = new URLSearchParams({ email: lead.email });
    if (lead.leadId) qs.set("leadId", lead.leadId);
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(campaignId)}/lead-thread?${qs}`, { cache: "no-store" });
        const data = await res.json();
        if (!cancelled && res.ok) setThread({ messages: Array.isArray(data.messages) ? data.messages : [] });
      } catch { /* a missing thread simply reads as no reply */ } finally { if (!cancelled) setThreadLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [campaignId, lead.email, lead.leadId]);
  const replies = (thread?.messages || []).filter((m) => (m.type || "").toUpperCase() === "REPLY");
  const hasReply = replies.length > 0 || repliedHint;
  const name = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.email.split("@")[0];
  const cat = leadCategory(lead);
  const done = cat === "completed";
  const reached = done && steps > 0 ? steps : (lead.lastSeqSent || lead.sentCount || 0);
  const acts = (lead.activities && lead.activities.length > 0)
    ? [...lead.activities].sort((a, b) => (a.step - b.step) || Date.parse(a.sentAt || "") - Date.parse(b.sentAt || ""))
    : Array.from({ length: reached }, (_, i) => ({ step: i + 1, sentAt: "", subject: sequences.find((s) => s.step === i + 1)?.subject || "", opened: false, replied: false }));
  const fmtTs = (iso: string) => { if (!iso) return ""; const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString("en-US", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : ""; };
  const seqPct = steps > 0 ? Math.min(100, Math.round((reached / steps) * 100)) : (done ? 100 : 0);
  const sender = senders[0];
  const tabs = [
    // The reply leads, when there is one — it is the only part of the conversation the
    // lead wrote, and the reason anyone opens a lead in the first place.
    ...(hasReply ? [{ k: "reply" as const, label: `Reply${replies.length > 1 ? ` (${replies.length})` : ""}` }] : []),
    { k: "timeline" as const, label: "Activity Timeline" },
    { k: "sequence" as const, label: "Sequence Details" },
    { k: "log" as const, label: "Activity Log" },
    { k: "senders" as const, label: "Sender Accounts" },
  ];
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="fixed z-50 top-0 right-0 h-full w-full max-w-xl bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="shrink-0 w-11 h-11 rounded-full grid place-items-center text-[14px] font-bold text-white" style={{ background: avatarColor(lead.email) }}>{leadInitials(name)}</span>
            <div className="min-w-0">
              <h3 className="text-[17px] font-extrabold text-slate-900 truncate">{name}</h3>
              <p className="text-[12.5px] text-[#6800FF] truncate">{lead.email}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
          {lead.company && <span className="inline-flex items-center gap-1"><Building2 size={12} /> {lead.company}</span>}
          {lead.domain && <span className="inline-flex items-center gap-1"><Globe size={12} /> {lead.domain}</span>}
          {lead.title && <span className="inline-flex items-center gap-1"><Briefcase size={12} /> {lead.title}</span>}
        </div>
        <div className="px-5 border-b border-slate-100 flex items-center gap-4 text-[12.5px] font-semibold overflow-x-auto">
          {tabs.map((t) => (
            <button key={t.k} onClick={() => setTab(t.k)} className={`py-2.5 border-b-2 whitespace-nowrap transition-colors ${tab === t.k ? "border-[#6800FF] text-[#6800FF]" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{t.label}</button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "reply" && (
            threadLoading && replies.length === 0
              ? <p className="text-[12.5px] text-slate-400">Loading the conversation…</p>
              : replies.length === 0
                ? <Empty text="This lead is marked as replied, but the reply has not synced into the inbox yet." />
                : (
                  <div className="space-y-3">
                    {lead.replyCategory && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F0E6FF] text-[#6800FF]">
                        <MessageSquare size={11} /> {lead.replyCategory}
                      </span>
                    )}
                    {replies.map((m, i) => (
                      <ReplyCard key={m.messageId || i} m={m} name={name} fmtTs={fmtTs} />
                    ))}
                  </div>
                )
          )}
          {tab === "timeline" && (
            acts.length === 0 ? <Empty text="No activity recorded for this lead yet." /> : (
              <div className="relative pl-6">
                <span className="absolute left-[7px] top-1 bottom-1 w-px bg-slate-200" />
                {[...acts].reverse().map((a, i) => (
                  <TimelineActivity key={i} a={a} senderEmail={sender?.fromEmail || ""} leadEmail={lead.email} fmtTs={fmtTs} />
                ))}
              </div>
            )
          )}
          {tab === "sequence" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-bold text-slate-900">{done ? "Completed" : cat === "not_contacted" ? "Not started" : "In progress"} ({seqPct}%)</span>
                  <span className="text-[11.5px] text-slate-500">{Math.min(reached, steps || reached)} / {steps || reached} sequences {done ? "completed" : "sent"}</span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${seqPct}%` }} /></div>
              </div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Sequence Steps</p>
              {(sequences.length > 0 ? sequences : Array.from({ length: steps }, (_, i) => ({ step: i + 1, subject: "" }))).map((s) => {
                const a = acts.find((x) => x.step === s.step);
                const sent = !!a;
                return (
                  <div key={s.step} className="flex items-start gap-3">
                    <span className={`mt-0.5 w-6 h-6 rounded-lg grid place-items-center shrink-0 ${sent ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400"}`}>{sent ? <CheckCircle2 size={14} /> : <Mail size={13} />}</span>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-slate-800">Step {s.step}: Email</p>
                      <p className="text-[11.5px] text-slate-400">{sent ? (a?.sentAt ? `Sent on ${fmtTs(a.sentAt)}` : "Sent") : "Not sent yet"}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {tab === "log" && (
            <div className="space-y-3">
              <p className="text-[12.5px] font-bold text-slate-800">Lead Activity Log ({acts.length})</p>
              {acts.length === 0 ? <Empty text="No activity yet." /> : [...acts].reverse().map((a, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <span className="mt-0.5 w-6 h-6 rounded-lg bg-[#6800FF]/10 text-[#6800FF] grid place-items-center shrink-0"><Mail size={12} /></span>
                  <div>
                    <p className="text-[12.5px] font-semibold text-slate-800">Lead Email Sent</p>
                    <p className="text-[11.5px] text-slate-500">Email sent to lead — {lead.email}</p>
                    {a.sentAt && <p className="text-[11px] text-slate-400">{fmtTs(a.sentAt)}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tab === "senders" && (
            <div>
              <p className="text-[12.5px] text-slate-500 mb-3">Sender accounts through which this lead was contacted.</p>
              {senders.length === 0 ? <Empty text="No sender accounts on record." /> : senders.map((s, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 mb-2">
                  <span className="w-9 h-9 rounded-lg bg-[#6800FF]/10 text-[#6800FF] grid place-items-center shrink-0"><Mail size={16} /></span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Email account</p>
                    <p className="text-[13px] font-semibold text-slate-800 truncate">{s.fromEmail || s.fromName || "—"}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** One message the lead wrote back, rendered with the inbox's own normalisation. */
function ReplyCard({ m, name, fmtTs }: { m: ThreadMessage; name: string; fmtTs: (iso: string) => string }) {
  const [open, setOpen] = useState(true);
  const body = normalizeInboxHtml(m.body || "");
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 overflow-hidden">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-start gap-2.5 px-3.5 py-2.5 text-left">
        <span className="mt-0.5 w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 grid place-items-center shrink-0"><ArrowDownRight size={13} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-bold text-slate-900 truncate">{name} replied</span>
          <span className="block text-[11.5px] text-slate-500 truncate">{m.subject || "(no subject)"}</span>
        </span>
        {m.time && <span className="text-[11px] text-slate-400 shrink-0 whitespace-nowrap">{fmtTs(String(m.time))}</span>}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5">
          {body
            ? <div className="text-[13px] leading-relaxed text-slate-700 break-words [&_a]:text-[#6800FF] [&_a]:underline [&_p]:my-2" dangerouslySetInnerHTML={{ __html: body }} />
            : <p className="text-[12.5px] text-slate-400">This reply has no readable body.</p>}
        </div>
      )}
    </div>
  );
}

function TimelineActivity({ a, senderEmail, leadEmail, fmtTs }: { a: LeadActivity; senderEmail: string; leadEmail: string; fmtTs: (iso: string) => string }) {
  const [open, setOpen] = useState(false);
  const html = sanitizeEmailHtml(a.body || "");
  return (
    <div className="relative mb-4 last:mb-0">
      <span className="absolute -left-6 top-0.5 w-3.5 h-3.5 rounded-full bg-[#6800FF]/15 border-2 border-[#6800FF] grid place-items-center"><Send size={7} className="text-[#6800FF]" /></span>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-bold text-slate-900">{a.step === 1 ? "Initial email sent" : "Follow-up email sent"}</p>
        {a.sentAt && <span className="text-[10.5px] text-slate-400 shrink-0">{fmtTs(a.sentAt)}</span>}
      </div>
      <p className="text-[11px] text-slate-400">Email sequence {a.step}</p>
      <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50/70 overflow-hidden">
        <div className="px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] text-slate-500 mb-1">{senderEmail && <span className="font-medium text-slate-700">{senderEmail}</span>}<span>→ {leadEmail}</span></div>
          {a.subject && <p className="text-[12.5px] font-semibold text-slate-800">{a.subject}</p>}
          {(a.opened || a.replied) && <div className="mt-1 flex gap-2 text-[10.5px]">{a.opened && <span className="text-sky-600 font-semibold">Opened</span>}{a.replied && <span className="text-emerald-600 font-semibold">Replied</span>}</div>}
        </div>
        {open && html && (
          <div className="px-3 py-2.5 border-t border-slate-200 bg-white prose prose-sm max-w-none text-[12.5px] leading-[1.6] text-slate-700 [&_a]:text-[#6800FF] [&_p]:my-1.5" dangerouslySetInnerHTML={{ __html: html }} />
        )}
        {html ? (
          <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-center gap-1 px-3 py-1.5 text-[11.5px] font-semibold text-slate-600 hover:bg-slate-100 border-t border-slate-200">
            {open ? "Hide message" : "Show full message"} <ChevronRight size={12} className={`transition-transform ${open ? "rotate-90" : ""}`} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) { return <div className="flex items-center justify-between text-[12.5px]"><span className="text-slate-500">{label}</span><span className="font-bold text-slate-900 tabular-nums">{value}</span></div>; }
function Check({ ok, label }: { ok: boolean; label: string }) { return <div className="flex items-center gap-2 text-[12px]"><CheckCircle2 size={14} className={ok ? "text-emerald-500" : "text-slate-300"} /><span className={ok ? "text-slate-700" : "text-slate-400"}>{label}</span></div>; }
function Legend2({ c, l }: { c: string; l: string }) { return <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: c }} />{l}</span>; }

// ── Account Coverage: which accounts (companies) this campaign touches ──
function CoverageTab({ audience, loading }: { audience: Audience | null; loading: boolean }) {
  if (loading || !audience) return <TabLoading />;
  if (!audience.configured) return <Empty text="Link a campaign to see account coverage." />;
  const c = audience.coverage;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Metric label="Accounts in Campaign" value={c.accountsInCampaign.toLocaleString()} sub="unique companies" />
        <Metric label="Known Accounts" value={c.accountsMatched.toLocaleString()} sub="matched in this client" />
        <Metric label="With Buyer Signals" value={c.accountsWithSignals.toLocaleString()} sub="funding/hiring/etc." />
        <Metric label="Leads Covering Them" value={c.leadsTotal.toLocaleString()} sub="total leads" />
      </div>
      {audience.accounts.length === 0 ? (
        <Empty text="None of this campaign's lead domains match accounts in this client's account list." />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 text-[12px] font-semibold text-slate-700">Accounts covered ({audience.accounts.length})</div>
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 bg-slate-50"><tr>
                <th className="text-left px-4 py-2">Account</th><th className="text-center px-4 py-2 w-16">Leads</th><th className="text-center px-4 py-2 w-20">Signal</th><th className="text-left px-4 py-2">Signals</th>
              </tr></thead>
              <tbody>
                {audience.accounts.map((a) => {
                  const on = a.signals ? SIGNAL_KEYS.filter((k) => a.signals![k]?.detected) : [];
                  return (
                    <tr key={a.domain} className="border-b border-slate-50 hover:bg-slate-50/60">
                      <td className="px-4 py-2"><div className="font-semibold text-slate-800 truncate max-w-[200px]">{a.company || a.domain}</div><div className="text-[11px] text-slate-400">{a.domain}</div></td>
                      <td className="px-4 py-2 text-center tabular-nums text-slate-600">{a.leadCount || 0}</td>
                      <td className="px-4 py-2 text-center"><ScorePill score={a.signalScore || 0} /></td>
                      <td className="px-4 py-2"><SignalBadges keys={on} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Signals & Angles: the account intelligence for this campaign's accounts ──
function SignalsTab({ audience, loading, campaign }: { audience: Audience | null; loading: boolean; campaign: LocalCampaign }) {
  if (loading || !audience) return <TabLoading />;
  const scored = (audience.accounts || []).filter((a) => (a.signalScore || 0) > 0);
  const counts: Record<SignalKey, number> = { funding: 0, hiring: 0, bulkHiring: 0, expansion: 0, firing: 0 };
  for (const a of scored) for (const k of SIGNAL_KEYS) if (a.signals?.[k]?.detected) counts[k]++;
  const angles = (campaign.angles || []).filter(Boolean);
  return (
    <div className="space-y-4">
      {angles.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">Campaign angles</h3>
          <div className="flex flex-wrap gap-1.5">{angles.map((g, i) => <span key={i} className="text-[12px] font-medium text-[#6800FF] bg-[#f0e6ff] border border-[#6800FF]/20 rounded-md px-2 py-1">{g}</span>)}</div>
        </div>
      )}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Buyer signals across this campaign&apos;s accounts</h3>
        <div className="grid grid-cols-5 gap-2">
          {SIGNAL_KEYS.map((k) => (
            <div key={k} className="rounded-lg border border-slate-200 p-2.5 text-center">
              <div className="text-[18px] font-bold tabular-nums" style={{ color: SIGNAL_COLOR[k] }}>{counts[k]}</div>
              <div className="text-[10.5px] font-semibold text-slate-500">{SIGNAL_LABEL[k]}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-400">From the same Account Intelligence signals — {scored.length} of {audience.accounts.length} covered accounts carry a signal. Refresh signals in the Account Intelligence tab.</p>
      </div>
      {scored.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 text-[12px] font-semibold text-slate-700">High-signal accounts in this campaign</div>
          <div className="max-h-[440px] overflow-auto">
            {scored.map((a) => {
              const on = a.signals ? SIGNAL_KEYS.filter((k) => a.signals![k]?.detected) : [];
              const ev = a.signals ? SIGNAL_KEYS.map((k) => a.signals![k]?.evidence?.[0]).filter(Boolean)[0] : "";
              return (
                <div key={a.domain} className="px-4 py-2.5 border-b border-slate-50 flex items-start gap-3">
                  <ScorePill score={a.signalScore || 0} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2"><span className="font-semibold text-slate-800 text-[13px] truncate">{a.company || a.domain}</span><SignalBadges keys={on} /></div>
                    {ev && <p className="text-[11.5px] text-slate-500 mt-0.5 line-clamp-1">{ev}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── shared bits ──
function stripHtml(s: string): string { return (s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim(); }
function Empty({ text }: { text: string }) { return <div className="bg-white border border-slate-200 rounded-xl px-5 py-12 text-center text-[13px] text-slate-500">{text}</div>; }
function TabLoading() { return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>; }
function Metric({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "bad" }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3.5"><div className="text-[11px] font-semibold text-slate-500">{label}</div><div className={`text-[20px] font-bold mt-0.5 ${tone === "bad" ? "text-rose-600" : "text-slate-900"}`}>{value}</div>{sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}</div>;
}
function ScorePill({ score }: { score: number }) {
  const cls = score >= 70 ? "bg-emerald-50 text-emerald-700" : score >= 40 ? "bg-amber-50 text-amber-700" : score > 0 ? "bg-slate-100 text-slate-600" : "bg-slate-50 text-slate-300";
  return <span className={`inline-flex items-center justify-center w-9 h-7 rounded-md text-[13px] font-bold shrink-0 ${cls}`}>{score}</span>;
}
function SignalBadges({ keys }: { keys: SignalKey[] }) {
  if (keys.length === 0) return <span className="text-[11px] text-slate-300">—</span>;
  return <span className="inline-flex flex-wrap gap-1">{keys.map((k) => <span key={k} className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded border" style={{ color: SIGNAL_COLOR[k], borderColor: `${SIGNAL_COLOR[k]}33`, background: `${SIGNAL_COLOR[k]}11` }}>{SIGNAL_LABEL[k]}</span>)}</span>;
}
