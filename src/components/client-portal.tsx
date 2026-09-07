"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { meetingAccountKey } from "@/lib/meeting-account-key";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useData } from "@/lib/data-context";
import { sanitizeEmailHtml } from "@/lib/sanitize-email-html";
import { LogOut, Calendar, CheckCircle2, MessageSquare, X, Mail, Phone, User, Users, Building2, Globe, Video, Loader2, Search, Send, Reply, AlertTriangle, MailX, ChevronLeft, ChevronRight, ChevronDown, Plus, Sparkles, Lock, KeyRound, LayoutDashboard, Megaphone, Inbox, FileText, BarChart3, ClipboardCheck, Eye, EyeOff, ShieldCheck, Check, RefreshCw, Star, Target, TrendingUp, TrendingDown, Settings as SettingsIcon, PanelLeftClose, PanelLeftOpen, Phone as PhoneIcon, Download } from "lucide-react";
import { isWiseClient, isPazoClient, MEETING_STATUS_LABELS, WISE_PIPELINE_STATUSES, OUTREACH_STATUS_LABELS, type ClientDetail, type MeetingStatus, type OutreachStatus } from "@/lib/client-data";
import { downloadCsv } from "@/lib/csv-download";
import { PipelineFunnel } from "@/components/pipeline-funnel";
import CompanyAvatar from "@/components/company-avatar";
import { effectivePortalTabs, PORTAL_TAB_LABELS, type PortalTab } from "@/lib/data-types";
import { canWriteFor } from "@/lib/admin-tabs";
import { DialerWorkspace } from "@/app/dialer/page";
import { HeyReachWorkspace } from "@/components/heyreach/heyreach-client-view";
import { LinkedInInbox } from "@/components/heyreach/linkedin-inbox";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import ClientInbox from "@/components/client/client-inbox";
import OrgPerformancePanel from "@/components/client/org-performance-panel";
import OrgTeamPanel from "@/components/client/org-team-panel";
import OrgMemberMeetings from "@/components/client/org-member-meetings";
import OrgMemberDetail from "@/components/client/org-member-detail";
import { ORG_OUTCOME_LABEL, outcomePillClass } from "@/lib/meeting-status";
import ClientMailboxes from "@/components/client/client-mailboxes";
import ClientOnboardingTab from "@/components/client/client-onboarding-tab";
import ClientSettings from "@/components/client/client-settings";
import LookalikeSection from "@/components/client/lookalike-section";
import AccountIntelligence from "@/components/client/account-intelligence";
import ReportsOverview from "@/components/reports/reports-overview";
import ClientLeads from "@/components/client/client-leads";
import { LeadAccountsSection } from "@/app/client/[id]/page";
import ClientTemplatesPortal from "@/components/client/client-templates-portal";
import ClientTemplates from "@/components/client/client-templates";
import CampaignDetails from "@/components/client/campaign-details";
import CampaignIntelligence from "@/components/client/campaign-intelligence";
import { PageLoader } from "@/components/page-loader";
import IntakeForm, { emptyAnswers, type IntakeAnswers } from "@/components/onboarding/intake-form";
import { useCachedFetch } from "@/lib/use-cached-fetch";

interface RemarkData {
  remark: string;
  updatedAt: string;
  updatedBy: string;
}

function fmtDate(d: string) {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

// Known client → domain map. Clearbit's logo API needs an exact domain;
// well-known companies below resolve reliably. Anything missing falls through
// to a lowercased-name guess, and if that fails, the initial-letter avatar.
const CLIENT_LOGO_DOMAINS: Record<string, string> = {
  thyleads: "thyleads.com",
  clevertap: "clevertap.com",
  bluedove: "bluedove.co",
  evality: "evality.ai",
  onecap: "onecap.in",
  mynd: "myndsol.com",
  actyv: "actyv.ai",
  zigtal: "zigtal.com",
  vwo: "vwo.com",
  pazo: "pazo.co.in",
  venwiz: "venwiz.com",
  infeedo: "infeedo.ai",
};

function normalizeDomain(raw: string): string {
  return (raw || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
}

function clientLogoDomain(name: string, websiteUrl?: string): string | null {
  const fromSite = normalizeDomain(websiteUrl || "");
  if (fromSite) return fromSite;
  if (!name) return null;
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return CLIENT_LOGO_DOMAINS[key] || `${key}.com`;
}

function ClientLogo({ name, size = 56, websiteUrl, logoUrl }: { name: string; size?: number; websiteUrl?: string; logoUrl?: string }) {
  const domain = clientLogoDomain(name, websiteUrl);
  // Prefer an admin-set logoUrl, then Clearbit (best quality), then Google's
  // high-res favicon. If every source fails we render a gradient initial avatar
  // (never a generic globe).
  const sources = [
    ...(logoUrl ? [logoUrl] : []),
    ...(domain
      ? [
          `https://logo.clearbit.com/${domain}`,
          `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
        ]
      : []),
  ];
  const [srcIdx, setSrcIdx] = useState(0);
  const [failed, setFailed] = useState(false);
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  const showFallback = sources.length === 0 || failed;

  if (showFallback) {
    return (
      <div
        className="rounded-2xl bg-gradient-to-br from-[#6800FF] to-[#4a00b8] text-white flex items-center justify-center font-bold shrink-0 shadow-md shadow-[#6800FF]/20"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}
      >
        {initial}
      </div>
    );
  }
  return (
    <div
      className="rounded-2xl bg-white border border-slate-200 flex items-center justify-center shrink-0 shadow-sm overflow-hidden"
      style={{ width: size, height: size }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={sources[srcIdx]}
        alt={name}
        onError={() => {
          if (srcIdx < sources.length - 1) setSrcIdx(srcIdx + 1);
          else setFailed(true);
        }}
        className="w-full h-full object-contain"
        style={{ padding: Math.max(4, Math.round(size * 0.12)) }}
      />
    </div>
  );
}

function fmtRelative(d: string) {
  if (!d) return "";
  const now = Date.now();
  const then = new Date(d).getTime();
  const diff = now - then;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const statusStyle: Record<string, { bg: string; text: string; label: string }> = {
  done: { bg: "bg-emerald-50", text: "text-emerald-700", label: MEETING_STATUS_LABELS.done },
  scheduled: { bg: "bg-blue-50", text: "text-blue-700", label: MEETING_STATUS_LABELS.scheduled },
  pipeline: { bg: "bg-amber-50", text: "text-amber-700", label: MEETING_STATUS_LABELS.pipeline },
  notInterested: { bg: "bg-rose-50", text: "text-rose-700", label: MEETING_STATUS_LABELS.notInterested },
  noShow: { bg: "bg-slate-100", text: "text-slate-700", label: MEETING_STATUS_LABELS.noShow },
  signupInitiated: { bg: "bg-indigo-50", text: "text-indigo-700", label: MEETING_STATUS_LABELS.signupInitiated },
  signupCompleted: { bg: "bg-violet-50", text: "text-violet-700", label: MEETING_STATUS_LABELS.signupCompleted },
  demoLinkShared: { bg: "bg-cyan-50", text: "text-cyan-700", label: MEETING_STATUS_LABELS.demoLinkShared },
  firstTransactionDone: { bg: "bg-fuchsia-50", text: "text-fuchsia-700", label: MEETING_STATUS_LABELS.firstTransactionDone },
};




export default function ClientPortal() {
  const { user, logout } = useAuth();
  const { details, projects } = useData();
  const [pwOpen, setPwOpen] = useState(false);
  const [remarks, setRemarks] = useState<Record<string, RemarkData>>({});
  const [, setLoading] = useState(true);
  const [selected, setSelected] = useState<ClientDetail | null>(null);
  const router = useRouter();

  const projectId = user?.projectId || "";
  const meetings: ClientDetail[] = details[projectId] ?? [];
  const [hasLinkedIn, setHasLinkedIn] = useState(false);
  const [campaignChannel, setCampaignChannel] = useState<Channel>("email");
  const [inboxChannel, setInboxChannel] = useState<Channel>("email");
  useEffect(() => {
    if (!projectId || !user?.email) return;
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/heyreach/client/summary?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        const j = await r.json();
        if (!off) setHasLinkedIn(!!j.linked);
      } catch {}
    })();
    return () => { off = true; };
  }, [projectId, user?.email]);

  type SmartleadCampaignRow = {
    campaign_id: number;
    name: string;
    status: string;
    created_at?: string;
    total_count?: number;
    sent_count?: number;
    reply_count?: number;
    unique_reply_count?: number;
    positive_reply_count?: number;
    bounce_count?: number;
    unsubscribed_count?: number;
  };
  type SmartleadTotals = {
    sent: number; replies: number; uniqueReplies: number; positiveReplies: number; bounces: number; unsubscribes: number;
    replyRate: number; uniqueReplyRate: number; positiveReplyRate: number; bounceRate: number; unsubscribeRate: number;
  };
  const [smartlead, setSmartlead] = useState<{ campaigns: SmartleadCampaignRow[]; totals: SmartleadTotals; configured: boolean; reason?: string } | null>(null);
  const [smartleadLoading, setSmartleadLoading] = useState(true);
  const [smartleadError, setSmartleadError] = useState("");
  const [activeTab, setActiveTab] = useState<PortalTab>("meetings");
  const [mountedTabs, setMountedTabs] = useState<Set<PortalTab>>(() => new Set<PortalTab>(["meetings"]));
  const markMounted = useCallback((t: PortalTab) => setMountedTabs((prev) => (prev.has(t) ? prev : new Set(prev).add(t))), []);
  const [navCollapsed, setNavCollapsed] = useState(false);
  useEffect(() => { try { setNavCollapsed(localStorage.getItem("portal_sidebar_collapsed") === "1"); } catch { /* ignore */ } }, []);
  const toggleNav = useCallback(() => setNavCollapsed((v) => { const n = !v; try { localStorage.setItem("portal_sidebar_collapsed", n ? "1" : "0"); } catch { /* ignore */ } return n; }), []);
  useEffect(() => { markMounted(activeTab); }, [activeTab, markMounted]);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && t in PORTAL_TAB_LABELS) setActiveTab(t as PortalTab);
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") !== activeTab) {
      url.searchParams.set("tab", activeTab);
      window.history.replaceState(window.history.state, "", url.toString());
    }
  }, [activeTab]);
  useEffect(() => {
    if (!projectId) return;
    const key = `portalScroll:${projectId}`;
    const saved = sessionStorage.getItem(key);
    const top = saved ? parseInt(saved, 10) : 0;
    if (!top) { sessionStorage.removeItem(key); return; }
    let tries = 0;
    let raf = 0;
    const tryRestore = () => {
      const c = document.getElementById("client-scroll-root");
      if (c && c.scrollHeight - c.clientHeight >= top - 4) {
        c.scrollTop = top;
        sessionStorage.removeItem(key);
        return;
      }
      if (tries++ < 180) raf = requestAnimationFrame(tryRestore);
      else sessionStorage.removeItem(key);
    };
    raf = requestAnimationFrame(tryRestore);
    return () => cancelAnimationFrame(raf);
  }, [projectId]);
  const [verifiedDbView, setVerifiedDbView] = useState<"accounts" | "leads">("accounts");
  const [dataBuildingView, setDataBuildingView] = useState<"accounts" | "leads">("accounts");
  const [onboardingTab, setOnboardingTab] = useState<"none" | "intake">("none");
  const [intake, setIntake] = useState<{ id: string; clientName: string; status: "draft" | "sent" | "in_progress" | "submitted"; answers: IntakeAnswers } | null>(null);
  const [intakeLoading, setIntakeLoading] = useState(false);
  const [intakeSaving, setIntakeSaving] = useState(false);
  const [intakeSubmitting, setIntakeSubmitting] = useState(false);
  const [intakeFlash, setIntakeFlash] = useState("");
  const project = useMemo(() => projects.find((p) => p.id === user?.projectId) || null, [projects, user?.projectId]);
  const projectLoaded = projects.length > 0;
  const canWrite = canWriteFor("client", user?.clientAccess, user?.projectId || "");

  // Org Admin: assign meetings to team members from the Meeting Details tab.
  const [orgMembersList, setOrgMembersList] = useState<{ email: string; name: string }[]>([]);
  const [assignOverride, setAssignOverride] = useState<Record<string, string>>({});
  const [memberDetail, setMemberDetail] = useState<{ email: string; name: string } | null>(null);
  useEffect(() => {
    if (user?.orgRole !== "org_admin" || !user.email) return;
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/org/members?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        const j = await r.json();
        if (!off && r.ok) setOrgMembersList((j.members || []).map((m: { email: string; name?: string }) => ({ email: m.email, name: m.name || m.email.split("@")[0] })));
      } catch { /* ignore */ }
    })();
    return () => { off = true; };
  }, [user?.orgRole, user?.email]);
  const orgAssignMeeting = useCallback((meetingId: string, email: string) => {
    setAssignOverride((prev) => ({ ...prev, [meetingId]: email }));
    if (user?.email) fetch("/api/org/meeting/assign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: user.email, meetingId, memberEmail: email }) }).catch(() => {});
  }, [user?.email]);

  const visibleTabs = useMemo(() => {
    const base = effectivePortalTabs(project);
    const isOrgAdmin = user?.orgRole === "org_admin";
    const isMember = user?.orgRole === "member";
    const teamEnabled = base.includes("team");
    // Rest of the client's tabs (Dashboard/Members handled separately below). The
    // LinkedIn Campaign tab only shows when the client has a LinkedIn engine linked.
    const rest = base.filter((t) => t !== "team" && t !== "orgmembers" && t !== "settings" && (t !== "linkedin-campaigns" || hasLinkedIn));
    // Superadmin enables "Dashboard" (team) per client; it + the Members tab are for
    // org users only. Dashboard shows to Org Admin (full) and members (their meetings);
    // the Members tab is Org-Admin-only. Both sit first.
    const front: PortalTab[] = [];
    if (teamEnabled && (isOrgAdmin || isMember)) front.push("team");
    if (teamEnabled && isOrgAdmin) front.push("orgmembers");
    const stored = project?.clientPortalTabs;
    const hasStoredConfig = Array.isArray(stored) && stored.length > 0;
    const settingsAllowed = hasStoredConfig ? base.includes("settings") : true;
    const tail: PortalTab[] = (!isMember && settingsAllowed) ? ["settings"] : [];
    const set = new Set<PortalTab>([...front, ...rest, ...tail]);
    const ORDER: PortalTab[] = ["team", "orgmembers", "meetings", "campaigns", "linkedin-campaigns", "inbox", "leads", "accounts", "watchlist", "lookalike", "intelligence", "templates", "reports", "mailboxes", "dialer", "onboarding", "settings"];
    return ORDER.filter((t) => set.has(t));
  }, [project, user?.orgRole, hasLinkedIn]);
  // The "Assign to member" control in Meeting Details is only meaningful for an
  // Org Admin who can actually see BOTH the Dashboard and Members tabs — a client
  // without those tabs can't manage members, so they must not see Assign either.
  const canAssignMembers = user?.orgRole === "org_admin" && visibleTabs.includes("team") && visibleTabs.includes("orgmembers");
  // Derive the active tab synchronously so a tab the client can't see (e.g. the
  // default "meetings") never flashes on hard refresh before the effect runs.
  const safeTab = useMemo<PortalTab>(() => (visibleTabs.includes(activeTab) ? activeTab : (visibleTabs[0] || activeTab)), [visibleTabs, activeTab]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (visibleTabs.includes("accounts")) markMounted("accounts");
      if (visibleTabs.includes("leads")) markMounted("leads");
    }, 600);
    return () => clearTimeout(id);
  }, [visibleTabs, markMounted]);
  useEffect(() => {
    if (!visibleTabs.includes(activeTab) && visibleTabs.length > 0) setActiveTab(visibleTabs[0]);
  }, [visibleTabs, activeTab]);

  useEffect(() => {
    if (!projectId || visibleTabs.length === 0) return;
    const endpoints: string[] = [];
    if (visibleTabs.includes("inbox")) endpoints.push(`/api/portal/inbox?projectId=${encodeURIComponent(projectId)}&limit=150`);
    if (visibleTabs.includes("leads")) endpoints.push(`/api/portal/leads?projectId=${encodeURIComponent(projectId)}`);
    if (visibleTabs.includes("templates")) endpoints.push(`/api/portal/templates?projectId=${encodeURIComponent(projectId)}`);
    if (visibleTabs.includes("mailboxes")) endpoints.push(`/api/portal/mailboxes?projectId=${encodeURIComponent(projectId)}`);
    for (const url of endpoints) {
      void fetch(url, { cache: "default" }).catch(() => {});
    }
  }, [projectId, visibleTabs]);

  type AccountGroup = {
    rootKey: string;
    displayDomain: string;
    company: string;
    domains: { domain: string; company: string; extras?: Record<string, string> }[];
    extras?: Record<string, string>;
  };
  type AccountColumnDef = {
    key: string;
    label: string;
    type: "text" | "number" | "url";
    system?: boolean;
    custom?: boolean;
  };
  const [accounts, setAccounts] = useState<{ groups: AccountGroup[]; columns?: AccountColumnDef[]; total: number; updatedAt: string | null } | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState("");

  useEffect(() => {
    if (!projectId) { setAccountsLoading(false); return; }
    let cancelled = false;
    (async () => {
      setAccountsLoading(true);
      setAccountsError("");
      try {
        const res = await fetch(`/api/portal/accounts?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) { setAccountsError(json.error || "Failed to load accounts"); setAccountsLoading(false); return; }
        setAccounts(json);
      } catch (e) {
        if (!cancelled) setAccountsError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setAccountsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (!projectId) { setSmartleadLoading(false); return; }
    let cancelled = false;
    (async () => {
      setSmartleadLoading(true);
      setSmartleadError("");
      try {
        const res = await fetch(`/api/portal/smartlead?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) { setSmartleadError(data.error || "Failed to load campaigns"); setSmartleadLoading(false); return; }
        setSmartlead(data);
      } catch (e) {
        if (!cancelled) setSmartleadError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setSmartleadLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId]);

  const fetchRemarks = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await fetch(`/api/portal/meetings?projectId=${projectId}`);
      const data = await res.json();
      setRemarks(data.remarks || {});
    } catch {}
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    let ignore = false;
    (async () => { if (!ignore) await fetchRemarks(); })();
    return () => { ignore = true; };
  }, [fetchRemarks]);

  const loadIntake = useCallback(async () => {
    if (!projectId) return;
    setIntakeLoading(true);
    try {
      const res = await fetch(`/api/portal/onboarding-intake?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.intake) {
        setIntake({
          id: json.intake.id,
          clientName: json.intake.clientName,
          status: json.intake.status,
          answers: { ...emptyAnswers(), ...(json.intake.answers || {}) },
        });
      } else {
        setIntake(null);
      }
    } catch {
      setIntake(null);
    } finally {
      setIntakeLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void loadIntake(); }, [loadIntake]);

  async function saveIntake(action: "save" | "submit") {
    if (!intake || !projectId) return;
    if (action === "save") setIntakeSaving(true);
    if (action === "submit") setIntakeSubmitting(true);
    try {
      const res = await fetch(`/api/portal/onboarding-intake/${intake.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, answers: intake.answers, action }),
      });
      const json = await res.json();
      if (!res.ok) { setIntakeFlash(json.error || "Save failed"); setTimeout(() => setIntakeFlash(""), 4000); return; }
      if (action === "submit") {
        setIntake((prev) => prev ? { ...prev, status: "submitted" } : prev);
        setIntakeFlash("Submitted — your team has been notified ✓");
      } else {
        setIntakeFlash("Saved");
      }
      setTimeout(() => setIntakeFlash(""), 2500);
    } finally {
      setIntakeSaving(false);
      setIntakeSubmitting(false);
    }
  }

  async function openIntake() {
    setOnboardingTab("intake");
    if (intake || !projectId) return;
    setIntakeLoading(true);
    try {
      const res = await fetch(`/api/portal/onboarding-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const json = await res.json();
      if (res.ok && json.intake) {
        setIntake({
          id: json.intake.id,
          clientName: json.intake.clientName,
          status: json.intake.status,
          answers: { ...emptyAnswers(), ...(json.intake.answers || {}) },
        });
      }
    } catch { /* surfaced via the loading→empty state */ }
    finally {
      setIntakeLoading(false);
    }
  }

  function openMeeting(m: ClientDetail) {
    const domain = normalizeDomain((m.contactEmail || "").split("@")[1] || "");
    if (domain && projectId) {
      try {
        const el = document.getElementById("client-scroll-root");
        if (el) sessionStorage.setItem(`portalScroll:${projectId}`, String(el.scrollTop || 0));
      } catch {}
      router.push(`/client/${projectId}/accounts/${encodeURIComponent(domain)}`);
      return;
    }
    setSelected(m);
  }

  if (!user) return null;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const upcomingMeetings = meetings
    .filter((m) => m.meetingStatus === "scheduled" && m.meetingDate && m.meetingDate >= todayStr)
    .sort((a, b) => {
      const aKey = `${a.meetingDate || "9999-12-31"} ${a.meetingTime || "23:59"}`;
      const bKey = `${b.meetingDate || "9999-12-31"} ${b.meetingTime || "23:59"}`;
      return aKey.localeCompare(bKey);
    });

  const ICON_FOR_TAB: Record<PortalTab, React.ComponentType<{ size?: number; className?: string }>> = {
    meetings: LayoutDashboard,
    campaigns: Megaphone,
    "linkedin-campaigns": Users,
    inbox: Inbox,
    accounts: Building2,
    leads: Users,
    watchlist: Star,
    lookalike: Target,
    intelligence: Sparkles,
    templates: FileText,
    reports: BarChart3,
    mailboxes: Mail,
    dialer: PhoneIcon,
    onboarding: ClipboardCheck,
    team: LayoutDashboard,
    orgmembers: Users,
    settings: SettingsIcon,
  };
  const COUNT_FOR_TAB: Partial<Record<PortalTab, number>> = {
    meetings: meetings.length,
    campaigns: smartlead?.campaigns.length || 0,
    accounts: accounts?.total || 0,
  };
  const navItems = visibleTabs.map((key) => ({
    key,
    label: PORTAL_TAB_LABELS[key],
    icon: ICON_FOR_TAB[key],
    count: COUNT_FOR_TAB[key],
  }));

  if (onboardingTab === "intake" && !intake) {
    return (
      <div className="min-h-screen bg-slate-50">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center gap-2.5">
            <button onClick={() => setOnboardingTab("none")} className="p-1.5 rounded text-slate-400 hover:bg-slate-100 shrink-0" title="Back to portal">
              <ChevronLeft size={16} />
            </button>
            <h1 className="text-[16px] font-bold text-slate-900">Onboarding form</h1>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-6 py-20 text-center text-slate-500">
          <Loader2 size={18} className="animate-spin inline mr-2" /> Opening your onboarding form…
        </main>
      </div>
    );
  }

  if (onboardingTab === "intake" && intake) {
    const isSubmitted = intake.status === "submitted";
    return (
      <div className="min-h-screen bg-slate-50">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button onClick={() => setOnboardingTab("none")} className="p-1.5 rounded text-slate-400 hover:bg-slate-100 shrink-0" title="Back to portal">
                <ChevronLeft size={16} />
              </button>
              <div className="min-w-0">
                <h1 className="text-[16px] font-bold text-slate-900 truncate">{intake.clientName} · onboarding form</h1>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {isSubmitted ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><CheckCircle2 size={10} /> Submitted — read-only</span>
                  ) : (
                    <span className="text-amber-700 font-semibold">Fill at your own pace · we save when you click Save draft</span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {intakeFlash && <span className="text-[11px] font-semibold text-emerald-700">{intakeFlash}</span>}
              <button
                onClick={() => saveIntake("save")}
                disabled={intakeSaving || isSubmitted}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                {intakeSaving ? <Loader2 size={12} className="animate-spin" /> : null}
                Save draft
              </button>
              <button
                onClick={() => {
                  if (isSubmitted) return;
                  if (!confirm("Submit your onboarding form? Your Thyleads team will be notified by email. You can still edit if needed before we kick off.")) return;
                  void saveIntake("submit");
                }}
                disabled={intakeSubmitting || isSubmitted}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50"
              >
                {intakeSubmitting ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                {isSubmitted ? "Submitted" : "Submit"}
              </button>
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto px-6 py-6">
          <IntakeForm
            clientName={intake.clientName}
            onClientNameChange={(v) => setIntake((prev) => prev ? { ...prev, clientName: v } : prev)}
            answers={intake.answers}
            onChange={(answers) => setIntake((prev) => prev ? { ...prev, answers } : prev)}
            disabled={isSubmitted}
          />
        </main>
      </div>
    );
  }

  if (!projectLoaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <PageLoader label="Loading your portal" sublabel="Setting up your workspace" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex">
      <aside className={`${navCollapsed ? "w-16" : "w-60"} shrink-0 bg-[#0a0a0a] border-r border-neutral-800 flex flex-col sticky top-0 h-screen transition-[width] duration-200`}>
        <div className={`border-b border-neutral-800 flex items-center py-4 ${navCollapsed ? "justify-center px-2" : "gap-3 px-4"}`}>
          {!navCollapsed && (
            <>
              <ClientLogo name={project?.clientName || user.name} size={36} websiteUrl={project?.websiteUrl} logoUrl={project?.logoUrl} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-white leading-tight truncate">{user.name}</p>
              </div>
            </>
          )}
          <button onClick={toggleNav} title={navCollapsed ? "Expand sidebar" : "Collapse sidebar"} className="shrink-0 p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors">
            {navCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = safeTab === item.key;
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                onClick={() => { setActiveTab(item.key); }}
                onMouseEnter={() => markMounted(item.key)}
                onFocus={() => markMounted(item.key)}
                title={navCollapsed ? item.label : undefined}
                className={`w-full rounded-lg text-sm flex items-center transition-colors ${navCollapsed ? "justify-center px-0 py-2.5" : "text-left px-3 py-2 justify-between gap-2"} ${
                  active ? "bg-[#6800FF] text-white font-semibold shadow-sm" : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon size={15} />
                  {!navCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!navCollapsed && typeof item.count === "number" && (
                  <span className={`text-[10px] tabular-nums rounded px-1.5 py-0.5 ${active ? "bg-white/20 text-white" : "bg-white/10 text-slate-300"}`}>{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="px-3 pb-3 space-y-1 border-t border-neutral-800 pt-3">
          <button
            onClick={() => setPwOpen(true)}
            title={navCollapsed ? "Change password" : undefined}
            className={`w-full inline-flex items-center gap-2 py-2 text-xs font-semibold text-slate-400 hover:text-[#a78bfa] hover:bg-white/5 rounded-lg transition-colors ${navCollapsed ? "justify-center px-0" : "px-3"}`}
          >
            <KeyRound size={13} /> {!navCollapsed && "Change password"}
          </button>
          <button onClick={logout} title={navCollapsed ? "Sign out" : undefined} className={`w-full inline-flex items-center gap-2 py-2 text-xs font-semibold text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors ${navCollapsed ? "justify-center px-0" : "px-3"}`}>
            <LogOut size={13} /> {!navCollapsed && "Sign out"}
          </button>
        </div>
      </aside>

      <div className={`relative flex-1 min-w-0 w-full ${(!memberDetail && safeTab === "inbox") ? "h-screen overflow-hidden" : "px-6 lg:px-10 py-6"}`}>
        {memberDetail && user?.orgRole === "org_admin" ? (
          <OrgMemberDetail actorEmail={user.email} memberEmail={memberDetail.email} memberName={memberDetail.name} onBack={() => setMemberDetail(null)} />
        ) : (<>
        {safeTab !== "meetings" && safeTab !== "onboarding" && safeTab !== "inbox" && safeTab !== "lookalike" && safeTab !== "intelligence" && safeTab !== "reports" && safeTab !== "accounts" && safeTab !== "leads" && safeTab !== "team" && safeTab !== "orgmembers" && safeTab !== "settings" && safeTab !== "linkedin-campaigns" && (
          <div className="mb-6 flex items-end justify-between gap-4 flex-wrap">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                {PORTAL_TAB_LABELS[safeTab] || "Dashboard"}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {safeTab === "campaigns"
                  ? "Live performance across your outbound campaigns"
                  : safeTab === "watchlist"
                        ? "Curated account shortlists from your Thyleads team"
                        : safeTab === "templates"
                          ? "Email templates used across your campaigns"
                          : safeTab === "mailboxes"
                            ? "Sending mailboxes, domains, and servers"
                            : "Periodic performance reports"}
              </p>
            </div>
          </div>
        )}

        {intake && !intakeLoading && intake.status !== "submitted" && safeTab !== "onboarding" && safeTab !== "inbox" && (
          <div className="mb-6 rounded-xl border border-[#6800FF]/30 bg-gradient-to-r from-[#f0e6ff] to-white p-4 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#6800FF] text-white flex items-center justify-center shrink-0">
              <ClipboardCheck size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-bold text-slate-900">
                {intake.status === "in_progress" ? "Pick up where you left off" : "Your onboarding form is ready"}
              </p>
              <p className="text-[12px] text-slate-600 mt-0.5">
                A short multi-section intake that lets us kick off your engagement properly. Section A is ~30 min; Sections B &amp; C can be filled over the next 1-2 weeks.
              </p>
            </div>
            <button
              onClick={() => setOnboardingTab("intake")}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg shrink-0"
            >
              {intake.status === "in_progress" ? "Continue form" : "Open form"} <ChevronRight size={13} />
            </button>
          </div>
        )}
        {intake && intake.status === "submitted" && safeTab !== "onboarding" && safeTab !== "inbox" && (
          <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center gap-2 text-[12.5px] text-emerald-800">
            <CheckCircle2 size={14} />
            <span className="font-semibold">Onboarding form submitted.</span>
            <span>Your Thyleads team is processing it.</span>
            <button onClick={() => setOnboardingTab("intake")} className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700 hover:underline">
              View answers <ChevronRight size={11} />
            </button>
          </div>
        )}

        {safeTab === "campaigns" && (
          canWrite ? (
            <EditAccessCampaigns projectId={projectId} clientName={project?.clientName || user.name} smartlead={smartlead} />
          ) : (
            <CampaignsSection smartlead={smartlead} loading={smartleadLoading} error={smartleadError} projectId={projectId} />
          )
        )}

        {safeTab === "linkedin-campaigns" && projectId && (
          <HeyReachWorkspace projectId={projectId} clientName={project?.clientName || ""} actorEmail={user.email} canManage={canWrite} />
        )}

        {safeTab === "meetings" && (
          <DashboardView
            meetings={meetings}
            upcomingMeetings={upcomingMeetings}
            onOpen={openMeeting}
            clientName={project?.clientName || ""}
            monthlyTarget={project?.monthlyTargetInternal || 0}
            showOutcome={user?.orgRole === "org_admin" || user?.orgRole === "member"}
            orgAssign={canAssignMembers ? { members: orgMembersList, overrides: assignOverride, onAssign: orgAssignMeeting, onOpenMember: (email, name) => setMemberDetail({ email, name }) } : undefined}
          />
        )}

        {safeTab === "team" && user?.orgRole === "org_admin" && (
          <OrgPerformancePanel projectId={projectId} actorEmail={user.email} onOpenMember={(email, name) => setMemberDetail({ email, name })} />
        )}
        {safeTab === "team" && user?.orgRole === "member" && (
          <OrgMemberMeetings actorEmail={user.email} />
        )}
        {safeTab === "orgmembers" && user?.orgRole === "org_admin" && (
          <OrgTeamPanel projectId={projectId} actorEmail={user.email} orgName={project?.clientName || user.name} />
        )}

        {projectId && mountedTabs.has("accounts") && (
          <div className="space-y-4" style={{ display: safeTab === "accounts" ? undefined : "none" }}>
            <div className="flex items-center gap-2">
              <h1 className="text-[20px] font-bold text-slate-900">Verified Database</h1>
              <div className="ml-auto inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                <button
                  onClick={() => setVerifiedDbView("accounts")}
                  className={`px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${verifiedDbView === "accounts" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Accounts
                </button>
                <button
                  onClick={() => setVerifiedDbView("leads")}
                  className={`px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${verifiedDbView === "leads" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Leads
                </button>
              </div>
            </div>
            <div style={{ display: verifiedDbView === "accounts" ? undefined : "none" }}>
              <LeadAccountsSection
                projectId={projectId}
                clientName={user.name}
                actorEmail={user.email}
                onOpenLead={() => {}}
                verifiedOnly
                hideStats
                readOnly={!canWrite}
              />
            </div>
            <div style={{ display: verifiedDbView === "leads" ? undefined : "none" }}>
              <ClientLeads
                projectId={projectId}
                clientName={user.name}
                actorEmail={user.email}
                verifiedOnly
                hideStats
                readOnly={!canWrite}
              />
            </div>
          </div>
        )}

        {safeTab === "inbox" && projectId && (
          hasLinkedIn && inboxChannel === "linkedin" ? (
            <div className="h-full flex flex-col">
              <div className="flex items-center gap-2.5 px-3 py-2 border-b border-slate-200 bg-white shrink-0">
                <ChannelToggle value={inboxChannel} onChange={setInboxChannel} size="sm" />
                <span className="text-[11.5px] text-slate-400">LinkedIn conversations</span>
              </div>
              <div className="flex-1 min-h-0"><LinkedInInbox projectId={projectId} clientName={project?.clientName || user.name} actorEmail={user.email} /></div>
            </div>
          ) : (
            <div className="h-full flex flex-col">
              <div className="flex-1 min-h-0"><ClientInbox projectId={projectId} readOnly={!canWrite} headerLeft={hasLinkedIn ? <ChannelToggle value={inboxChannel} onChange={setInboxChannel} size="sm" /> : undefined} /></div>
            </div>
          )
        )}

        {projectId && mountedTabs.has("leads") && (
          <div className="space-y-4" style={{ display: safeTab === "leads" ? undefined : "none" }}>
            <div className="flex items-center gap-2">
              <h1 className="text-[20px] font-bold text-slate-900">Data Building</h1>
              <div className="ml-auto inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                <button
                  onClick={() => setDataBuildingView("accounts")}
                  className={`px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${dataBuildingView === "accounts" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Accounts
                </button>
                <button
                  onClick={() => setDataBuildingView("leads")}
                  className={`px-3.5 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${dataBuildingView === "leads" ? "bg-white text-[#6800FF] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Leads
                </button>
              </div>
            </div>
            <div style={{ display: dataBuildingView === "accounts" ? undefined : "none" }}>
              <LeadAccountsSection
                projectId={projectId}
                clientName={user.name}
                actorEmail={user.email}
                onOpenLead={() => {}}
                hideStats
                readOnly={!canWrite}
              />
            </div>
            <div style={{ display: dataBuildingView === "leads" ? undefined : "none" }}>
              <ClientLeads
                projectId={projectId}
                clientName={user.name}
                actorEmail={user.email}
                hideStats
                readOnly={!canWrite}
              />
            </div>
          </div>
        )}

        {safeTab === "templates" && projectId && (
          canWrite ? (
            <ClientTemplates projectId={projectId} clientName={project?.clientName || user.name} actorEmail={user.email} />
          ) : (
            <ClientTemplatesPortal projectId={projectId} clientName={user.name} />
          )
        )}

        {safeTab === "mailboxes" && projectId && (
          <ClientMailboxes projectId={projectId} clientName={user.name} actorEmail="" />
        )}

        {safeTab === "settings" && projectId && (
          <ClientSettings projectId={projectId} actorEmail={user.email} clientName={project?.clientName || user.name} logoUrl={project?.logoUrl} websiteUrl={project?.websiteUrl} isStaff={user.role === "superadmin" || user.role === "admin"} />
        )}

        {safeTab === "onboarding" && projectId && (
          <ClientOnboardingTab
            projectId={projectId}
            clientName={project?.clientName || user.name}
            actorEmail={user.email}
            intakeStatus={intake?.status || null}
            onOpenIntake={() => { void openIntake(); }}
            intakeFlash={intakeFlash}
          />
        )}

        {safeTab === "watchlist" && projectId && (
          <PortalWatchlistView projectId={projectId} actorEmail={user.email} />
        )}

        {safeTab === "lookalike" && projectId && (
          <LookalikeSection projectId={projectId} actorEmail={user.email} />
        )}

        {safeTab === "intelligence" && projectId && (
          <AccountIntelligence projectId={projectId} actorEmail={user.email} readOnly={!canWrite} />
        )}

        {safeTab === "dialer" && projectId && (
          /* Scoped to this client. The prop narrows the view; the server independently
             refuses anything wider, so a client cannot widen it by editing a request.
             Calling is off: the calling seat is the agency's, not theirs. */
          <DialerWorkspace
            actorEmail={user.email}
            client={project?.clientName || ""}
            canCall={false}
          />
        )}

        {safeTab === "reports" && projectId && (
          <ReportsOverview
            projectId={projectId}
            actorEmail={user.email}
            title={`${project?.clientName || user.name} Report`}
            subtitle="Performance and insights for this client"
            clientName={project?.clientName || user.name}
            logoUrl={project?.logoUrl}
            websiteUrl={project?.websiteUrl}
            embedded
          />
        )}
        </>)}
      </div>

      {selected && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={() => setSelected(null)} />
          <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[85vh] overflow-hidden flex flex-col">
            <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900">{selected.companyName}</h3>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${(statusStyle[selected.meetingStatus] || statusStyle.pipeline).bg} ${(statusStyle[selected.meetingStatus] || statusStyle.pipeline).text}`}>
                    {(statusStyle[selected.meetingStatus] || statusStyle.pipeline).label}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">{fmtDate(selected.meetingDate)}</p>
              </div>
              <button onClick={() => setSelected(null)} className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase">Meeting Details</p>
                  <div className="flex items-center gap-2 text-sm text-slate-700">
                    <Calendar size={13} className="text-slate-400" />
                    {fmtDate(selected.meetingDate)} at {selected.meetingTime}
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-700">
                    <Send size={13} className="text-slate-400" />
                    <span className="text-slate-400">Source:</span>
                    <span className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded ${SOURCE_BADGE[(selected.outreachStatus ?? "email") as OutreachStatus] || SOURCE_BADGE.email}`}>{OUTREACH_STATUS_LABELS[(selected.outreachStatus ?? "email") as OutreachStatus] || "Email"}</span>
                  </div>
                  {selected.geo && (
                    <div className="flex items-center gap-2 text-sm text-slate-700">
                      <Globe size={13} className="text-slate-400" />
                      {selected.geo}
                    </div>
                  )}
                  {selected.meetingLink && (
                    <a href={selected.meetingLink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-[#6800FF] hover:text-[#5800DD]">
                      <Video size={13} /> Join Meeting
                    </a>
                  )}
                </div>

                <div className="bg-slate-50 rounded-xl p-4 space-y-2">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase">Contact</p>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <User size={13} className="text-slate-400" />
                    {selected.contactName}
                  </div>
                  {selected.contactTitle && (
                    <div className="flex items-center gap-2 text-sm text-slate-600">
                      <Building2 size={13} className="text-slate-400" />
                      {selected.contactTitle}
                    </div>
                  )}
                  {selected.contactEmail && (
                    <a href={`mailto:${selected.contactEmail}`} className="flex items-center gap-2 text-sm text-[#6800FF] hover:text-[#5800DD]">
                      <Mail size={13} /> {selected.contactEmail}
                    </a>
                  )}
                  {selected.contactNumber && (
                    <div className="flex items-center gap-2 text-sm text-slate-600">
                      <Phone size={13} className="text-slate-400" />
                      {selected.contactNumber}
                    </div>
                  )}
                </div>
              </div>

              {(selected.salesRep || selected.accountManager) && (
                <div className="bg-slate-50 rounded-xl p-4">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase mb-2">Assigned Team</p>
                  <div className="flex items-center gap-6">
                    {selected.salesRep && <div className="text-sm"><span className="text-slate-400">Campaign Owner:</span> <span className="font-medium text-slate-800">{selected.salesRep}</span></div>}
                    {selected.accountManager && <div className="text-sm"><span className="text-slate-400">{isPazoClient(selected.clientName) ? "Pazo Rep:" : "AM:"}</span> <span className="font-medium text-slate-800">{selected.accountManager}</span></div>}
                  </div>
                </div>
              )}

              {selected.meetingSummary && (
                <div className="bg-slate-50 rounded-xl p-4">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase mb-2">Meeting Summary</p>
                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{selected.meetingSummary}</p>
                </div>
              )}

              <div className="bg-[#6800FF]/5 rounded-xl p-4 border border-[#6800FF]/10">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-semibold text-[#6800FF] uppercase flex items-center gap-1.5">
                    <MessageSquare size={11} /> Remarks
                  </p>
                  {remarks[selected.meetingId]?.updatedAt && (
                    <p className="text-[10px] text-slate-400">
                      Last updated {fmtRelative(remarks[selected.meetingId].updatedAt)}
                      {remarks[selected.meetingId].updatedBy && ` by ${remarks[selected.meetingId].updatedBy}`}
                    </p>
                  )}
                </div>
                {remarks[selected.meetingId]?.remark ? (
                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed bg-white border border-slate-200 rounded-lg px-3 py-2.5">{remarks[selected.meetingId].remark}</p>
                ) : (
                  <p className="text-sm text-slate-400 italic">No remarks added by your Thyleads team yet.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {pwOpen && <ChangePasswordModal email={user.email} onClose={() => setPwOpen(false)} />}
    </div>
  );
}

function ChangePasswordModal({ email, onClose }: { email: string; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);

  const checks = useMemo(() => ({
    length: next.length >= 8,
    upper: /[A-Z]/.test(next),
    lower: /[a-z]/.test(next),
    digit: /[0-9]/.test(next),
    special: /[^A-Za-z0-9]/.test(next),
    different: !!next && next !== current,
    matches: !!next && next === confirmPw,
  }), [next, current, confirmPw]);

  const strength = useMemo(() => {
    if (!next) return { score: 0, label: "", color: "" };
    let score = 0;
    if (checks.length) score++;
    if (checks.upper) score++;
    if (checks.lower) score++;
    if (checks.digit) score++;
    if (checks.special) score++;
    if (next.length >= 12) score++;
    const norm = Math.min(4, Math.floor((score / 6) * 4));
    if (norm <= 1) return { score: 1, label: "Weak", color: "bg-rose-500", text: "text-rose-600" };
    if (norm === 2) return { score: 2, label: "Fair", color: "bg-amber-500", text: "text-amber-600" };
    if (norm === 3) return { score: 3, label: "Strong", color: "bg-emerald-500", text: "text-emerald-700" };
    return { score: 4, label: "Excellent", color: "bg-emerald-600", text: "text-emerald-700" };
  }, [next, checks]);

  const canSubmit = !!current && checks.length && checks.different && checks.matches && !busy;

  async function submit() {
    setErr("");
    if (!current) { setErr("Enter your current password."); return; }
    if (!checks.length) { setErr("New password must be at least 8 characters."); return; }
    if (!checks.different) { setErr("New password must be different from the current one."); return; }
    if (!checks.matches) { setErr("New passwords don't match."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, currentPassword: current, newPassword: next }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Failed to change password"); return; }
      setOk(true);
      setTimeout(onClose, 1800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center px-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 pt-6 pb-5 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center shrink-0">
              <KeyRound size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900 tracking-tight">Change password</h2>
              <p className="text-[11.5px] text-slate-500 mt-0.5">
                Signed in as <span className="inline-block px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10.5px] align-middle">{email}</span>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1.5 rounded-md hover:bg-slate-100 transition-colors" aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="px-6 py-5">
          {ok ? (
            <div className="text-center py-6">
              <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 mx-auto flex items-center justify-center">
                <CheckCircle2 size={26} className="text-emerald-600" />
              </div>
              <h3 className="text-[15px] font-bold text-slate-900 mt-3">Password updated</h3>
              <p className="text-[12px] text-slate-500 mt-1">Use your new password the next time you sign in.</p>
            </div>
          ) : (
            <>
              <PwField
                label="Current password"
                value={current}
                onChange={setCurrent}
                show={showCurrent}
                onToggle={() => setShowCurrent((v) => !v)}
                autoFocus
                placeholder="Enter your existing password"
              />
              <div className="mt-4">
                <PwField
                  label="New password"
                  value={next}
                  onChange={setNext}
                  show={showNext}
                  onToggle={() => setShowNext((v) => !v)}
                  placeholder="At least 8 characters"
                />
                {next.length > 0 && (
                  <div className="mt-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                    <div className="flex items-center gap-1.5 mb-2">
                      {[1, 2, 3, 4].map((i) => (
                        <span
                          key={i}
                          className={`h-1 flex-1 rounded-full transition-colors ${i <= strength.score ? strength.color : "bg-slate-200"}`}
                        />
                      ))}
                      <span className={`text-[10px] font-bold uppercase tracking-wider ml-1 ${strength.text}`}>{strength.label}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <ReqChip ok={checks.length}    label="8+ characters" />
                      <ReqChip ok={checks.upper}     label="Uppercase" />
                      <ReqChip ok={checks.lower}     label="Lowercase" />
                      <ReqChip ok={checks.digit}     label="Number" />
                      <ReqChip ok={checks.special}   label="Symbol" />
                      <ReqChip ok={checks.different} label="Different from current" />
                    </div>
                  </div>
                )}
              </div>
              <div className="mt-4">
                <PwField
                  label="Confirm new password"
                  value={confirmPw}
                  onChange={setConfirmPw}
                  show={showConfirm}
                  onToggle={() => setShowConfirm((v) => !v)}
                  onEnter={() => { if (canSubmit) void submit(); }}
                  placeholder="Re-enter the new password"
                  helper={
                    confirmPw.length === 0
                      ? null
                      : checks.matches
                        ? { tone: "ok", text: "Passwords match" }
                        : { tone: "warn", text: "Passwords don't match yet" }
                  }
                />
              </div>

              {err && (
                <div className="mt-4 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-[12px] text-rose-700 flex items-start gap-2">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>{err}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-5 mt-1 -mx-6 px-6 border-t border-slate-100 pt-4">
                <button onClick={onClose} className="px-3.5 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors">
                  Cancel
                </button>
                <button
                  onClick={submit}
                  disabled={!canSubmit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 rounded-lg shadow-sm transition-colors"
                >
                  {busy ? <><Loader2 size={13} className="animate-spin" /> Saving…</> : <>Update password</>}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PwField({ label, value, onChange, show, onToggle, autoFocus, placeholder, onEnter, helper }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
  autoFocus?: boolean;
  placeholder?: string;
  onEnter?: () => void;
  helper?: { tone: "ok" | "warn"; text: string } | null;
}) {
  return (
    <div>
      <label className="text-[11px] font-semibold text-slate-600 mb-1.5 block">{label}</label>
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && onEnter) onEnter(); }}
          autoFocus={autoFocus}
          placeholder={placeholder}
          className="w-full pl-3 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#6800FF] focus:bg-white focus:ring-2 focus:ring-[#6800FF]/15 transition-colors"
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-[#6800FF] transition-colors"
          tabIndex={-1}
          aria-label={show ? "Hide password" : "Show password"}
        >
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
      {helper && (
        <p className={`text-[11px] mt-1.5 flex items-center gap-1 font-medium ${helper.tone === "ok" ? "text-emerald-600" : "text-amber-600"}`}>
          {helper.tone === "ok" ? <Check size={11} /> : <AlertTriangle size={11} />}
          {helper.text}
        </p>
      )}
    </div>
  );
}

function ReqChip({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition-colors ${
        ok
          ? "bg-[#f0e6ff] text-[#6800FF] border-[#6800FF]/30"
          : "bg-white text-slate-400 border-slate-200"
      }`}
    >
      {ok ? <Check size={9} strokeWidth={3} /> : <span className="w-2 h-2 rounded-full bg-slate-200 shrink-0" />}
      {label}
    </span>
  );
}

type CampaignsSectionProps = {
  projectId: string;
  smartlead: {
    campaigns: Array<{
      campaign_id: number;
      name: string;
      status: string;
      created_at?: string;
      total_count?: number;
      sent_count?: number;
      reply_count?: number;
      unique_reply_count?: number;
      positive_reply_count?: number;
      bounce_count?: number;
      unsubscribed_count?: number;
    }>;
    totals: {
      sent: number; replies: number; uniqueReplies: number; positiveReplies: number; bounces: number; unsubscribes: number;
      replyRate: number; uniqueReplyRate: number; positiveReplyRate: number; bounceRate: number; unsubscribeRate: number;
    };
    configured: boolean;
    reason?: string;
  } | null;
  loading: boolean;
  error: string;
};


type CampaignDetail = {
  campaign: { id: number; name: string; status: string; created_at?: string; start_date?: string | null };
  analytics: { sent_count?: number; open_count?: number; unique_open_count?: number; click_count?: number; unique_click_count?: number; reply_count?: number; unique_reply_count?: number; positive_reply_count?: number; bounce_count?: number; unsubscribed_count?: number; total_count?: number } | null;
  sequences: Array<{
    id?: number;
    seq_number?: number;
    seq_delay_details?: { delay_in_days?: number; delayInDays?: number };
    sequence_variants?: Array<{ variant_label?: string; subject?: string; email_body?: string }>;
    seq_variants?: Array<{ variant_label?: string; subject?: string; email_body?: string }>;
    subject?: string;
    email_body?: string;
  }>;
  accounts: Array<{
    id?: number;
    from_name?: string;
    from_email?: string;
    daily_sent_count?: number;
    message_per_day?: number;
  }>;
};

type DetailEntry = { loading?: boolean; data?: CampaignDetail; error?: string };

function EditAccessCampaigns({ projectId, clientName, smartlead }: { projectId: string; clientName: string; smartlead: CampaignsSectionProps["smartlead"] }) {
  const [openLocalId, setOpenLocalId] = useState<string | null>(null);
  const [openSid, setOpenSid] = useState<number | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailEntry>({});
  useEffect(() => {
    if (openSid == null) return;
    let off = false;
    setDetail({ loading: true });
    (async () => {
      try {
        const res = await fetch(`/api/portal/campaign/${openSid}?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const json = await res.json();
        if (!off) setDetail(res.ok ? { data: json } : { error: json.error || "Failed to load" });
      } catch (e) {
        if (!off) setDetail({ error: e instanceof Error ? e.message : "Network error" });
      }
    })();
    return () => { off = true; };
  }, [openSid, projectId]);

  if (openLocalId) {
    return (
      <CampaignIntelligence
        campaignId={openLocalId}
        clientId={projectId}
        layout="page"
        onClose={() => setOpenLocalId(null)}
        onEdit={() => { setEditId(openLocalId); setOpenLocalId(null); }}
      />
    );
  }
  if (openSid != null) {
    const summary = smartlead?.campaigns.find((c) => c.campaign_id === openSid) ?? null;
    return <CampaignDetailFullView campaignSummary={summary} detail={detail} onBack={() => setOpenSid(null)} />;
  }
  return (
    <CampaignDetails
      projectId={projectId}
      clientName={clientName}
      editCampaignId={editId}
      onConsumedEditId={() => setEditId(null)}
      onOpenCampaign={(sid, localId) => { if (localId) setOpenLocalId(localId); else if (sid != null) setOpenSid(sid); }}
    />
  );
}

function CampaignsSection({ smartlead, loading, error, projectId }: CampaignsSectionProps) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailById, setDetailById] = useState<Record<number, DetailEntry>>({});
  const [statusTab, setStatusTab] = useState<"all" | "active" | "paused" | "completed" | "stopped">("all");
  const [search, setSearch] = useState<string>("");

  async function openCampaign(campaignId: number) {
    setSelectedId(campaignId);
    if (detailById[campaignId]?.data || detailById[campaignId]?.loading) return;
    setDetailById((prev) => ({ ...prev, [campaignId]: { loading: true } }));
    try {
      const res = await fetch(`/api/portal/campaign/${campaignId}?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setDetailById((prev) => ({ ...prev, [campaignId]: { error: json.error || "Failed to load" } }));
        return;
      }
      setDetailById((prev) => ({ ...prev, [campaignId]: { data: json } }));
    } catch (e) {
      setDetailById((prev) => ({ ...prev, [campaignId]: { error: e instanceof Error ? e.message : "Network error" } }));
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-3" role="status" aria-live="polite">
        <div className="skln h-4 w-40 rounded" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skln h-16 rounded-xl" />)}</div>
        <span className="sr-only">Loading campaign metrics…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-800">
        Couldn&apos;t load campaigns: {error}
      </div>
    );
  }
  if (!smartlead || !smartlead.configured) {
    const reason = smartlead?.reason;
    const isKeyMissing = reason === "no-key";
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Outbound campaigns</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {reason === "no-name-match"
              ? "No campaigns matched this account's name yet."
              : "Live campaign performance metrics"}
          </p>
        </div>
        <div className="p-6 text-sm leading-relaxed space-y-2 text-slate-600">
          {isKeyMissing ? (
            <p>Campaigns aren&apos;t connected on the server yet.</p>
          ) : reason === "no-name-match" ? (
            <p>Your Thyleads admin can attach specific campaigns to this account.</p>
          ) : (
            <p>No campaigns are showing up for this account yet.</p>
          )}
        </div>
      </div>
    );
  }
  if (smartlead.campaigns.length === 0) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 px-6 py-8 text-sm text-slate-500 text-center">
        No campaigns returned for this account.
      </div>
    );
  }

  const { campaigns } = smartlead;

  if (selectedId != null) {
    const c = campaigns.find((x) => x.campaign_id === selectedId);
    const detail = detailById[selectedId];
    return (
      <CampaignDetailFullView
        campaignSummary={c ?? null}
        detail={detail}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  const counts = {
    all: campaigns.length,
    active: campaigns.filter((c) => (c.status || "").toLowerCase() === "active").length,
    paused: campaigns.filter((c) => (c.status || "").toLowerCase() === "paused").length,
    completed: campaigns.filter((c) => (c.status || "").toLowerCase() === "completed").length,
    stopped: campaigns.filter((c) => (c.status || "").toLowerCase() === "stopped").length,
  };

  const filtered = campaigns.filter((c) => {
    if (statusTab !== "all" && (c.status || "").toLowerCase() !== statusTab) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!c.name.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const tabs: { key: typeof statusTab; label: string; count: number }[] = [
    { key: "all",       label: "ALL CAMPAIGNS", count: counts.all },
    { key: "active",    label: "ACTIVE",        count: counts.active },
    { key: "paused",    label: "PAUSED",        count: counts.paused },
    { key: "stopped",   label: "STOPPED",       count: counts.stopped },
    { key: "completed", label: "COMPLETED",     count: counts.completed },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="px-5 pt-3 flex items-center justify-between gap-4 flex-wrap border-b border-slate-200">
        <div className="flex items-center gap-5 -mb-px">
          {tabs.map((t) => {
            const active = statusTab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setStatusTab(t.key)}
                className={`pb-2.5 text-[11.5px] font-bold uppercase tracking-wider transition-colors border-b-2 ${
                  active ? "text-[#6800FF] border-[#6800FF]" : "text-slate-500 hover:text-slate-700 border-transparent"
                }`}
              >
                {t.label} <span className={active ? "text-[#6800FF]" : "text-slate-400"}>({t.count})</span>
              </button>
            );
          })}
        </div>
        <div className="relative pb-2">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaign"
            className="w-56 pl-7 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
          <thead className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="bg-slate-50/60 border-b border-slate-200 text-left px-5 py-2.5">Campaign</th>
              <ColHeader icon={<Users size={11} />} label="Leads" />
              <ColHeader icon={<Send size={11} />} label="Sent" />
              <ColHeader icon={<Sparkles size={11} />} label="Positive Reply" />
              <ColHeader icon={<Reply size={11} />} label="Reply" />
              <ColHeader icon={<Mail size={11} />} label="Unique Reply" />
              <ColHeader icon={<AlertTriangle size={11} />} label="Bounce" />
              <ColHeader icon={<MailX size={11} />} label="Unsub" last />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-6 py-10 text-center text-sm text-slate-400">
                  No campaigns match your search.
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const toNum = (v: unknown) => {
                  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
                  if (typeof v === "string") { const p = Number(v); return Number.isFinite(p) ? p : 0; }
                  return 0;
                };
                const sent = toNum(c.sent_count);
                const total = toNum(c.total_count);
                const leads = total || sent;
                const replies = toNum(c.reply_count);
                const uniqueReplies = toNum(c.unique_reply_count);
                const positiveReplies = toNum(c.positive_reply_count);
                const bounces = toNum(c.bounce_count);
                const unsubs = toNum(c.unsubscribed_count);
                const progressPct = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
                const status = (c.status || "").toLowerCase();
                const statusBadge =
                  status === "active" ? "text-emerald-700" :
                  status === "paused" ? "text-amber-700" :
                  status === "completed" ? "text-slate-600" :
                  status === "stopped" ? "text-rose-700" :
                  "text-slate-500";
                const statusDot =
                  status === "active" ? "bg-emerald-500" :
                  status === "paused" ? "bg-amber-500" :
                  status === "completed" ? "bg-slate-500" :
                  status === "stopped" ? "bg-rose-500" :
                  "bg-slate-300";
                return (
                  <tr
                    key={c.campaign_id}
                    onClick={() => openCampaign(c.campaign_id)}
                    className="hover:bg-slate-50/60 transition-colors cursor-pointer"
                  >
                    <td className="border-b border-slate-100 px-5 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ProgressRing pct={progressPct} accent={status} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-[13.5px] font-semibold text-slate-900 truncate max-w-[280px]" title={c.name}>{c.name}</p>
                            <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${statusBadge}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                              {status ? status[0].toUpperCase() + status.slice(1) : "Unknown"}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">{formatCampaignCreated(c.created_at)}</p>
                        </div>
                      </div>
                    </td>
                    <CountCell num={leads} />
                    <CountCell num={sent} />
                    <RateCell num={positiveReplies} den={sent} color="emerald" />
                    <RateCell num={replies} den={sent} color="violet" />
                    <RateCell num={uniqueReplies} den={sent} color="sky" />
                    <RateCell num={bounces} den={sent} color="amber" />
                    <RateCell num={unsubs} den={sent} color="rose" lastCol />
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function pctStr(num: number, den: number): string {
  if (!den) return "0%";
  const v = (num / den) * 100;
  return `${v.toFixed(v >= 10 ? 1 : 2)}%`;
}

function CampaignDetailFullView({
  campaignSummary,
  detail,
  onBack,
}: {
  campaignSummary: { campaign_id: number; name: string; status: string } | null;
  detail: DetailEntry | undefined;
  onBack: () => void;
}) {
  if (!detail || detail.loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <DetailHeader name={campaignSummary?.name || "Campaign"} status={campaignSummary?.status} onBack={onBack} />
        <div className="p-5 space-y-3" role="status" aria-live="polite">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skln h-16 rounded-xl" />)}</div>
          <div className="skln h-48 rounded-xl" />
          <span className="sr-only">Loading campaign report…</span>
        </div>
      </div>
    );
  }
  if (detail.error) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <DetailHeader name={campaignSummary?.name || "Campaign"} status={campaignSummary?.status} onBack={onBack} />
        <div className="p-6 text-sm text-rose-700">Could not load details: {detail.error}</div>
      </div>
    );
  }
  if (!detail.data) return null;

  const { campaign, analytics, sequences, accounts } = detail.data;
  const sent = analytics?.sent_count || 0;
  const replies = analytics?.reply_count || 0;
  const positiveReplies = analytics?.positive_reply_count || 0;
  const uniqueReplies = analytics?.unique_reply_count || 0;
  const bounces = analytics?.bounce_count || 0;
  const unsubs = analytics?.unsubscribed_count || 0;
  const total = analytics?.total_count || 0;

  return (
    <div className="space-y-5 mb-5">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <DetailHeader name={campaign.name} status={campaign.status} onBack={onBack} />

        <div className="px-6 py-5 space-y-6">
          <section>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Engagement</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <DetailMetric label="Total Leads" value={total.toLocaleString()} sub={`${sent.toLocaleString()} sent`} />
              <DetailMetric label="Positive Replies" value={positiveReplies.toLocaleString()} sub={`${pctStr(positiveReplies, sent)} rate`} accent="emerald" />
              <DetailMetric label="Unique Replies" value={uniqueReplies.toLocaleString()} sub={`${pctStr(uniqueReplies, sent)} rate`} accent="violet" />
              <DetailMetric label="Total Replies" value={replies.toLocaleString()} sub={`${pctStr(replies, sent)} rate`} accent="violet" />
              <DetailMetric label="Net Deliverable" value={(sent - bounces).toLocaleString()} sub={`${pctStr(sent - bounces, sent)} delivered`} />
            </div>
          </section>

          <section>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Deliverability</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <DetailMetric label="Bounced" value={bounces.toLocaleString()} sub={`${pctStr(bounces, sent)} bounce rate`} accent={bounces > 0 ? "rose" : undefined} />
              <DetailMetric label="Unsubscribed" value={unsubs.toLocaleString()} sub={`${pctStr(unsubs, sent)} unsub rate`} />
              <DetailMetric label="Sent" value={sent.toLocaleString()} sub={`${total ? Math.round((sent / total) * 100) : 0}% of total leads`} />
            </div>
          </section>

          <section>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Sequence ({sequences.length} {sequences.length === 1 ? "step" : "steps"})</p>
            {sequences.length === 0 ? (
              <p className="text-sm text-slate-400 italic">No sequence steps configured.</p>
            ) : (
              <div className="space-y-2">
                {sequences.map((s, idx) => {
                  const variantList = (s.sequence_variants?.length ? s.sequence_variants : s.seq_variants) || [];
                  const variants = variantList.length > 0
                    ? variantList
                    : [{ subject: s.subject, email_body: s.email_body, variant_label: "" }];
                  const delay = s.seq_delay_details?.delay_in_days ?? s.seq_delay_details?.delayInDays ?? 0;
                  return (
                    <div key={s.id ?? idx} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-3">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#f0e6ff] text-[#6800FF] text-[11px] font-bold">
                          {s.seq_number ?? idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold text-slate-900">Step {s.seq_number ?? idx + 1}</p>
                          <p className="text-[10.5px] text-slate-500">
                            {idx === 0 ? "Sent immediately" : `Delayed ${delay} day${delay === 1 ? "" : "s"} after previous step`}
                            {variants.length > 1 && ` · ${variants.length} variants`}
                          </p>
                        </div>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {variants.map((v, vi) => (
                          <div key={vi} className="px-4 py-3 space-y-1.5">
                            {variants.length > 1 && v.variant_label && (
                              <span className="inline-block text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">Variant {v.variant_label}</span>
                            )}
                            {v.subject && (
                              <p className="text-[12.5px] font-semibold text-slate-800">
                                <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wide mr-1.5">Subject:</span>
                                {v.subject}
                              </p>
                            )}
                            {v.email_body && (
                              <div
                                className="prose prose-sm max-w-none text-[12px] leading-[1.6] text-slate-700 [&_a]:text-[#6800FF] [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
                                dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(v.email_body) }}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">Email accounts ({accounts.length})</p>
            {accounts.length === 0 ? (
              <p className="text-sm text-slate-400 italic">No email accounts configured.</p>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="text-left px-4 py-2">From</th>
                      <th className="text-left px-4 py-2">Email</th>
                      <th className="text-right px-4 py-2">Daily Sent</th>
                      <th className="text-right px-4 py-2">Daily Limit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accounts.map((acc) => (
                      <tr key={acc.id || acc.from_email} className="text-[12.5px]">
                        <td className="px-4 py-2 font-medium text-slate-800">{acc.from_name || "—"}</td>
                        <td className="px-4 py-2 text-slate-600">{acc.from_email || "—"}</td>
                        <td className="px-4 py-2 text-right text-slate-900 tabular-nums">{acc.daily_sent_count ?? 0}</td>
                        <td className="px-4 py-2 text-right text-slate-600 tabular-nums">{acc.message_per_day ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function DetailHeader({ name, status, onBack }: { name: string; status?: string; onBack: () => void }) {
  const s = (status || "").toLowerCase();
  const statusColor =
    s === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
    s === "paused" ? "bg-amber-50 text-amber-700 border-amber-200" :
    s === "completed" ? "bg-slate-100 text-slate-600 border-slate-200" :
    "bg-slate-50 text-slate-500 border-slate-200";
  const dotColor =
    s === "active" ? "bg-emerald-500" :
    s === "paused" ? "bg-amber-500" :
    s === "completed" ? "bg-slate-500" :
    "bg-slate-300";
  return (
    <header className="px-6 py-4 border-b border-slate-200 flex items-center gap-3 flex-wrap">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#6800FF] bg-slate-50 hover:bg-[#f0e6ff] border border-slate-200 hover:border-[#6800FF]/30 rounded-lg transition-colors"
      >
        <ChevronRight size={13} className="rotate-180" /> Back to campaigns
      </button>
      <h2 className="text-base font-bold text-slate-900 min-w-0 truncate">{name}</h2>
      {status && (
        <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${statusColor}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
          {status}
        </span>
      )}
    </header>
  );
}

type OrgAssign = {
  members: Array<{ email: string; name: string }>;
  overrides: Record<string, string>;
  onAssign: (meetingId: string, email: string) => void;
  onOpenMember: (email: string, name: string) => void;
};

const SOURCE_BADGE: Record<OutreachStatus, string> = {
  email: "bg-violet-50 text-violet-700",
  linkedin: "bg-sky-50 text-sky-700",
  coldCall: "bg-amber-50 text-amber-700",
};

function DashboardView({
  meetings,
  upcomingMeetings,
  onOpen,
  clientName,
  monthlyTarget,
  orgAssign,
  showOutcome,
}: {
  meetings: ClientDetail[];
  upcomingMeetings: ClientDetail[];
  onOpen: (m: ClientDetail) => void;
  clientName: string;
  monthlyTarget: number;
  orgAssign?: OrgAssign;
  showOutcome?: boolean;
}) {
  const isPazo = isPazoClient(clientName);
  const isWise = isWiseClient(clientName);
  const now = new Date();
  const currentMonth = now.toLocaleDateString("en-US", { month: "long" });
  const currentYear = now.getFullYear();
  const currentMonthLabel = `${currentMonth} ${currentYear}`;
  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";

  const { user } = useAuth();
  const dashProjectId = user?.projectId || "";
  // Same resolution the internal Meeting Details uses, so a client is not told a company
  // is unknown on the very screen where we told ourselves it is known.
  const [acctByMeeting, setAcctByMeeting] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!dashProjectId || meetings.length === 0) return;
    const rows = meetings.map((m) => ({ email: m.contactEmail || "", companyName: m.companyName || "" }));
    const domains = Array.from(new Set(rows.map((m) => normalizeDomain((m.email || "").split("@")[1] || "")).filter(Boolean)));
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/accounts/exists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user?.email || "", projectId: dashProjectId, domains, meetings: rows }),
        });
        const json = await res.json();
        if (!cancelled && res.ok && json.resolved && typeof json.resolved === "object") {
          setAcctByMeeting(json.resolved as Record<string, string>);
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [meetings, dashProjectId, user?.email]);

  const [statusFilter, setStatusFilter] = useState<"all" | MeetingStatus | "thisMonth">("all");
  const [tableFlipped, setTableFlipped] = useState(false);
  const [monthFilter, setMonthFilter] = useState<string>(currentMonthLabel);
  const [search, setSearch] = useState<string>("");

  const monthScopedMeetings = useMemo(() => {
    if (monthFilter === "all") return meetings;
    return meetings.filter((m) => `${m.month} ${m.year}` === monthFilter);
  }, [meetings, monthFilter]);

  const thisMonthCount = meetings.filter((m) => m.month === currentMonth && m.year === currentYear).length;
  const doneCount = monthScopedMeetings.filter((m) => m.meetingStatus === "done").length;
  const scheduledCount = monthScopedMeetings.filter((m) => m.meetingStatus === "scheduled").length;
  const pipelineCount = monthScopedMeetings.filter((m) => m.meetingStatus === "pipeline").length;
  const notInterestedCount = monthScopedMeetings.filter((m) => m.meetingStatus === "notInterested").length;
  const noShowCount = monthScopedMeetings.filter((m) => m.meetingStatus === "noShow").length;
  const totalInScope = monthScopedMeetings.length;
  const allTimeDoneCount = meetings.filter((m) => m.meetingStatus === "done").length;
  const allTimeScheduledCount = meetings.filter((m) => m.meetingStatus === "scheduled").length;
  const allTimePipelineCount = meetings.filter((m) => m.meetingStatus === "pipeline").length;
  const signupInitiatedCount = meetings.filter((m) => m.meetingStatus === "signupInitiated").length;
  const signupCompletedCount = meetings.filter((m) => m.meetingStatus === "signupCompleted").length;
  const firstTxnCount = meetings.filter((m) => m.meetingStatus === "firstTransactionDone").length;
  const signupInitiatedScoped = monthScopedMeetings.filter((m) => m.meetingStatus === "signupInitiated").length;
  const signupCompletedScoped = monthScopedMeetings.filter((m) => m.meetingStatus === "signupCompleted").length;
  const firstTxnScoped = monthScopedMeetings.filter((m) => m.meetingStatus === "firstTransactionDone").length;
  const donePctOfTarget = monthlyTarget > 0 ? Math.round((doneCount / monthlyTarget) * 100) : 0;

  const monthOptions = Array.from(new Set(meetings
    .filter((m) => m.month && m.year)
    .map((m) => `${m.month} ${m.year}`)
  )).sort((a, b) => {
    const order = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const [am, ay] = a.split(" ");
    const [bm, by] = b.split(" ");
    return Number(by) - Number(ay) || order.indexOf(bm) - order.indexOf(am);
  });

  const dropoffFiltered = meetings.filter((m) => {
    if (m.meetingStatus !== "notInterested" && m.meetingStatus !== "noShow") return false;
    if (monthFilter !== "all" && `${m.month} ${m.year}` !== monthFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!(m.companyName.toLowerCase().includes(q)
        || m.contactName.toLowerCase().includes(q)
        || (m.meetingId || "").toLowerCase().includes(q)
        || (m.contactEmail || "").toLowerCase().includes(q))) return false;
    }
    return true;
  }).sort((a, b) => {
    const dateCmp = (b.meetingDate || "").localeCompare(a.meetingDate || "");
    if (dateCmp !== 0) return dateCmp;
    return (b.meetingTime || "").localeCompare(a.meetingTime || "");
  });

  const allFiltered = meetings.filter((m) => {
    if (m.meetingStatus === "notInterested" || m.meetingStatus === "noShow") return false;
    if (statusFilter === "thisMonth") {
      if (m.month !== currentMonth || m.year !== currentYear) return false;
    } else if (statusFilter !== "all" && m.meetingStatus !== statusFilter) {
      return false;
    }
    if (monthFilter !== "all" && `${m.month} ${m.year}` !== monthFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!(m.companyName.toLowerCase().includes(q)
        || m.contactName.toLowerCase().includes(q)
        || (m.meetingId || "").toLowerCase().includes(q)
        || (m.contactEmail || "").toLowerCase().includes(q))) return false;
    }
    return true;
  }).sort((a, b) => {
    const dateCmp = (b.meetingDate || "").localeCompare(a.meetingDate || "");
    if (dateCmp !== 0) return dateCmp;
    return (b.meetingTime || "").localeCompare(a.meetingTime || "");
  });

  const filtersAreActive = statusFilter !== "all" || monthFilter !== "all" || search.trim() !== "";

  /**
   * Take the table away as a spreadsheet.
   *
   * The columns are read off the table the client is looking at rather than declared
   * separately, so a filtered view exports what it shows and the two can never drift into
   * disagreeing about what "Source" or the rep column means. Whichever table is on screen
   * is the one that leaves — drop-offs included, since those rows are only reachable there.
   */
  function exportMeetings() {
    const rows = tableFlipped ? dropoffFiltered : allFiltered;
    const headers = [
      "Month", "Meeting Date", "Meeting Time", "Company Name", "Geo", "Thyleads Rep",
      isPazo ? "Pazo Rep" : "Account Manager", "Source", "Status", "Meeting Link",
      "Contact Name", "Contact Title", "Contact Email", "Contact Number",
    ];
    const body = rows.map((m) => [
      m.month || "",
      m.meetingDate || "",
      m.meetingTime || "",
      m.companyName || "",
      m.geo || "",
      m.salesRep || "",
      m.accountManager || "",
      OUTREACH_STATUS_LABELS[(m.outreachStatus ?? "email") as OutreachStatus] || "Email",
      (statusStyle[m.meetingStatus] || statusStyle.pipeline).label,
      m.meetingLink || "",
      m.contactName || "",
      m.contactTitle || "",
      m.contactEmail || "",
      m.contactNumber || "",
    ]);
    const stamp = new Date().toISOString().slice(0, 10);
    const what = tableFlipped ? "dropoffs" : "meetings";
    downloadCsv([headers, ...body], `${(clientName || "client").replace(/\s+/g, "_")}_${what}_${stamp}.csv`);
  }

  // ── Redesigned dashboard metrics (month-over-month) ──
  const dateMs = (m: ClientDetail) => Date.parse(m.meetingDate || "");
  const thisMonthStart = new Date(currentYear, now.getMonth(), 1).getTime();
  const nextMonthStart = new Date(currentYear, now.getMonth() + 1, 1).getTime();
  const prevMonthStart = new Date(currentYear, now.getMonth() - 1, 1).getTime();
  const countIn = (filter: (m: ClientDetail) => boolean, from: number, to: number) =>
    meetings.filter((m) => filter(m) && Number.isFinite(dateMs(m)) && dateMs(m) >= from && dateMs(m) < to).length;
  const trendPct = (filter: (m: ClientDetail) => boolean) => {
    const thisM = countIn(filter, thisMonthStart, nextMonthStart);
    const lastM = countIn(filter, prevMonthStart, thisMonthStart);
    if (lastM === 0) return thisM > 0 ? 100 : 0;
    return Math.round(((thisM - lastM) / lastM) * 1000) / 10;
  };
  const trendTotal = trendPct(() => true);
  const trendPipeline = trendPct((m) => m.meetingStatus === "pipeline");
  const trendScheduled = trendPct((m) => m.meetingStatus === "scheduled");
  const trendDone = trendPct((m) => m.meetingStatus === "done");

  const allTimeNoShow = meetings.filter((m) => m.meetingStatus === "noShow").length;
  const allTimeNotInterested = meetings.filter((m) => m.meetingStatus === "notInterested").length;
  const allTimeDealLost = meetings.filter((m) => m.meetingStatus === "dealLost").length;
  const satisfaction = Math.round((allTimeDoneCount / Math.max(1, allTimeDoneCount + allTimeNoShow + allTimeNotInterested)) * 100);
  const totalAll = meetings.length || 1;
  const happenedPct = (allTimeDoneCount / totalAll) * 100;
  const summaryScheduledPct = (allTimeScheduledCount / totalAll) * 100;
  const summaryPipelinePct = (allTimePipelineCount / totalAll) * 100;

  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthlySeries = (() => {
    const happened = new Array(12).fill(0), sched = new Array(12).fill(0), pipe = new Array(12).fill(0);
    for (const m of meetings) {
      if (m.year !== currentYear) continue;
      const i = MONTH_NAMES.indexOf(m.month || "");
      if (i < 0) continue;
      if (m.meetingStatus === "done") happened[i]++;
      else if (m.meetingStatus === "scheduled") sched[i]++;
      else if (m.meetingStatus === "pipeline") pipe[i]++;
    }
    return [
      { name: "Happened", color: "#10b981", values: happened },
      { name: "Scheduled", color: "#0ea5e9", values: sched },
      { name: "Pipeline", color: "#f59e0b", values: pipe },
    ];
  })();

  const statCards: Array<{ key: typeof statusFilter; label: string; value: number; trend: number; accent: string }> = isWise ? [
    { key: "pipeline", label: "Pipeline", value: pipelineCount, trend: trendPipeline, accent: "#f59e0b" },
    { key: "scheduled", label: "Scheduled", value: scheduledCount, trend: trendScheduled, accent: "#0ea5e9" },
    { key: "done", label: "Meeting Happened", value: doneCount, trend: trendDone, accent: "#10b981" },
    { key: "signupInitiated", label: "Signup Initiated", value: signupInitiatedScoped, trend: trendPct((m) => m.meetingStatus === "signupInitiated"), accent: "#8b5cf6" },
    { key: "signupCompleted", label: "Signup Completed", value: signupCompletedScoped, trend: trendPct((m) => m.meetingStatus === "signupCompleted"), accent: "#22c55e" },
    { key: "firstTransactionDone", label: "First Transaction", value: firstTxnScoped, trend: trendPct((m) => m.meetingStatus === "firstTransactionDone"), accent: "#ec4899" },
  ] : [
    { key: "all", label: "Total Meetings", value: totalInScope, trend: trendTotal, accent: "#6800FF" },
    { key: "pipeline", label: "Pipeline", value: pipelineCount, trend: trendPipeline, accent: "#f59e0b" },
    { key: "scheduled", label: "Scheduled", value: scheduledCount, trend: trendScheduled, accent: "#0ea5e9" },
    { key: "done", label: "Meeting Happened", value: doneCount, trend: trendDone, accent: "#10b981" },
  ];

  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{greeting}{clientName ? `, ${clientName}` : ""} 👋</h1>
          <p className="text-sm text-slate-500 mt-1">{meetings.length} meetings on your portal</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] hover:border-slate-300 min-w-[120px]"
          >
            <option value="all">All months</option>
            {monthOptions.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] hover:border-slate-300 min-w-[140px]"
          >
            <option value="all">All Statuses</option>
            {(isWise ? WISE_PIPELINE_STATUSES : (["pipeline", "scheduled", "done"] as MeetingStatus[])).map((s) => (
              <option key={s} value={s}>{MEETING_STATUS_LABELS[s]}</option>
            ))}
          </select>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              className="w-44 pl-8 pr-2 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
            />
          </div>
          {filtersAreActive && (
            <button
              onClick={() => { setStatusFilter("all"); setMonthFilter("all"); setSearch(""); }}
              className="px-2.5 py-2 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4 items-stretch">
        <div className={`lg:col-span-2 self-stretch grid grid-cols-2 ${isWise ? "lg:grid-cols-3" : "lg:grid-cols-4"} gap-3 auto-rows-fr`}>
          {statCards.map((c) => (
            <TrendStatCard
              key={c.key}
              label={c.label}
              value={c.value}
              trend={c.trend}
              accent={c.accent}
              active={statusFilter === c.key}
              onClick={() => setStatusFilter((p) => c.key === "all" ? "all" : (p === c.key ? "all" : c.key))}
            />
          ))}
        </div>
        <MeetingSatisfactionCard
          pct={satisfaction}
          sub={`${allTimeDoneCount} of ${allTimeDoneCount + allTimeNoShow + allTimeNotInterested} held`}
          breakdown={[
            { label: "Not Interested", value: allTimeNotInterested, color: "#f43f5e" },
            { label: "No Show", value: allTimeNoShow, color: "#64748b" },
            { label: "Deal Lost", value: allTimeDealLost, color: "#be123c" },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-7 h-7 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center"><BarChart3 size={15} /></span>
            <h3 className="text-[15px] font-bold text-slate-900">Meeting Summary</h3>
          </div>
          <div className="flex items-start gap-8 flex-wrap mb-4">
            <SummaryPct value={happenedPct} label="Happened Meeting" trend={trendDone} color="#10b981" />
            <SummaryPct value={summaryScheduledPct} label="Scheduled" trend={trendScheduled} color="#0ea5e9" />
            <SummaryPct value={summaryPipelinePct} label="Pipeline" trend={trendPipeline} color="#f59e0b" />
          </div>
          <MeetingSummaryChart series={monthlySeries} labels={MONTH_NAMES.map((m) => m.slice(0, 3))} />
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-bold text-slate-900">Scheduled Priorities</h3>
            <span className="text-[10.5px] tabular-nums text-slate-400">{upcomingMeetings.length}</span>
          </div>
          {upcomingMeetings.length === 0 ? (
            <p className="text-[12px] text-slate-400 py-8 text-center flex-1 flex items-center justify-center">No upcoming meetings scheduled.</p>
          ) : (
            <>
              <div className="flex-1 min-h-0 space-y-2 overflow-y-auto -mr-1 pr-1">
                {upcomingMeetings.slice(0, 10).map((m, i) => {
                  const parts = (m.meetingDate || "").split("-");
                  const mon = parts[1] ? MONTH_NAMES[Number(parts[1]) - 1]?.slice(0, 3) : "";
                  const day = parts[2] || "";
                  return (
                    <button key={m.id || m.meetingId || i} onClick={() => onOpen(m)} className="w-full text-left flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-100 hover:border-[#6800FF]/30 hover:bg-violet-50/40 transition-colors">
                      <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex flex-col items-center justify-center shrink-0 leading-none">
                        <span className="text-[8px] font-bold uppercase">{mon}</span>
                        <span className="text-[13px] font-bold">{day}</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-semibold text-slate-900 truncate">{m.companyName || "Meeting"}</p>
                        <p className="text-[10.5px] text-slate-500 truncate">{m.meetingTime || ""}{m.contactName ? ` · ${m.contactName}` : ""}</p>
                      </div>
                      {m.meetingLink ? (
                        <a href={m.meetingLink} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="shrink-0 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#6800FF] hover:underline"><Video size={11} /> Join</a>
                      ) : <ChevronRight size={14} className="text-slate-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 pt-3 border-t border-slate-100">
                <button onClick={() => { setStatusFilter("scheduled"); setMonthFilter("all"); }} className="w-full flex items-center justify-center px-3 py-2 text-[12.5px] font-semibold text-[#6800FF] bg-violet-50 hover:bg-violet-100 rounded-lg">View all upcoming meetings</button>
              </div>
            </>
          )}
        </div>
      </div>

      <section className="mb-6">
        <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-bold text-slate-900">{tableFlipped ? "Drop-offs · Not Interested & No Show" : "Meeting Details"}</h2>
            {!tableFlipped && (
              <div className="flex items-center gap-1.5">
                {(([["all", "All"], ...statCards.filter((c) => c.key !== "all").map((c) => [c.key, c.label] as [typeof statusFilter, string])]) as Array<[typeof statusFilter, string]>).map(([k, lbl]) => (
                  <button key={k} onClick={() => setStatusFilter(k)} className={`px-2.5 py-1 text-[11.5px] font-semibold rounded-lg border transition-colors ${statusFilter === k ? "bg-[#6800FF] text-white border-[#6800FF]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>{lbl}</button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 tabular-nums">
              {(tableFlipped ? dropoffFiltered.length : allFiltered.length).toLocaleString()} shown
            </span>
            <button
              type="button"
              onClick={() => setTableFlipped((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-[#6800FF] hover:border-[#6800FF]/40 shadow-sm transition-colors"
              title={tableFlipped ? "Show all meetings" : "Show Not Interested / No Show drop-offs"}
            >
              <RefreshCw size={12} /> {tableFlipped ? "All meetings" : `Drop-offs (${dropoffFiltered.length})`}
            </button>
            <button
              type="button"
              onClick={exportMeetings}
              disabled={(tableFlipped ? dropoffFiltered : allFiltered).length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-[#6800FF] hover:border-[#6800FF]/40 disabled:opacity-40 disabled:hover:text-slate-600 disabled:hover:border-slate-200 shadow-sm transition-colors"
              title="Download these rows as a CSV"
            >
              <Download size={12} /> Export
            </button>
          </div>
        </div>

        {(() => {
          const renderTableCard = (rows: typeof allFiltered, emptyText: string) => {
            if (rows.length === 0) {
              return (
                <div className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-sm text-slate-500 text-center h-full">
                  {emptyText}
                </div>
              );
            }
            return (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden h-full">
                <div className="overflow-auto max-h-[600px]">
                  <table className="w-full text-[12.5px] border-separate border-spacing-0">
                    <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <tr>
                        {orgAssign && (
                          <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-3 py-2 whitespace-nowrap text-left">Assign to</th>
                        )}
                        {[
                          { l: "#", align: "right", w: "w-12" },
                          { l: "Month" },
                          { l: "Meeting Date" },
                          { l: "Meeting Time" },
                          { l: "Company Name" },
                          { l: "Geo" },
                          { l: "Thyleads Rep" },
                          { l: isPazo ? "Pazo Rep" : "Account Manager" },
                          { l: "Source" },
                          { l: "Status" },
                          { l: "Meeting Link" },
                          { l: "Contact Name" },
                          { l: "Contact Title" },
                          { l: "Contact Email" },
                          { l: "Contact Number" },
                        ].map((c) => (
                          <th
                            key={c.l}
                            className={`sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-3 py-2 whitespace-nowrap ${c.align === "right" ? "text-right" : "text-left"} ${c.w || ""}`}
                          >
                            {c.l}
                          </th>
                        ))}
                        {showOutcome && (
                          <th className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 px-3 py-2 whitespace-nowrap text-left">Client Outcome</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m, idx) => {
                        const style = statusStyle[m.meetingStatus] || statusStyle.pipeline;
                        return (
                          <tr
                            key={m.id || m.meetingId || `row-${idx}`}
                            onClick={() => onOpen(m)}
                            className="hover:bg-slate-50/60 cursor-pointer"
                          >
                            {orgAssign && (() => {
                              const meetingId = m.id || m.meetingId || "";
                              const assignee = meetingId in orgAssign.overrides ? orgAssign.overrides[meetingId] : ((m as { orgAssignee?: string }).orgAssignee || "");
                              const name = orgAssign.members.find((x) => x.email === assignee)?.name || "";
                              return (
                                <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  {assignee ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        onClick={() => orgAssign.onOpenMember(assignee, name)}
                                        title={`Open ${name || assignee}'s companies`}
                                        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#6800FF]/8 hover:bg-[#6800FF]/15 border border-[#6800FF]/20 text-[#6800FF] text-[12px] font-semibold transition-colors max-w-[160px]"
                                      >
                                        <span className="w-5 h-5 rounded-full bg-[#6800FF] text-white flex items-center justify-center text-[9px] font-bold shrink-0">{(name || assignee).charAt(0).toUpperCase()}</span>
                                        <span className="truncate">{name || assignee}</span>
                                        <ChevronRight size={12} className="shrink-0 opacity-60" />
                                      </button>
                                      <div className="relative w-6 h-6 shrink-0">
                                        <select value={assignee} onChange={(e) => orgAssign.onAssign(meetingId, e.target.value)} title="Reassign or unassign" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                                          <option value={assignee}>Keep {name}</option>
                                          <option value="">Unassign</option>
                                          {orgAssign.members.filter((x) => x.email !== assignee).map((x) => <option key={x.email} value={x.email}>Move to {x.name}</option>)}
                                        </select>
                                        <span className="absolute inset-0 flex items-center justify-center rounded-md text-slate-400 hover:text-[#6800FF] hover:bg-slate-100 transition-colors pointer-events-none"><ChevronDown size={13} /></span>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="relative inline-block">
                                      <select value="" onChange={(e) => { if (e.target.value) orgAssign.onAssign(meetingId, e.target.value); }} className="appearance-none pl-6 pr-7 py-1 text-[11.5px] font-semibold bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-300 text-amber-700 rounded-full cursor-pointer focus:outline-none transition-colors">
                                        <option value="">Assign</option>
                                        {orgAssign.members.map((x) => <option key={x.email} value={x.email}>{x.name}</option>)}
                                      </select>
                                      <Plus size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-amber-600 pointer-events-none" />
                                      <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-500 pointer-events-none" />
                                    </div>
                                  )}
                                </td>
                              );
                            })()}
                            <td className="border-b border-slate-100 px-3 py-2 text-right text-[11px] font-semibold text-slate-400 tabular-nums">{idx + 1}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700">{m.month || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap font-semibold text-slate-900">{m.meetingDate || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700 tabular-nums">{m.meetingTime || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 max-w-[220px]" title={m.companyName}>
                              {(() => {
                                const acctDomain = acctByMeeting[meetingAccountKey({ email: m.contactEmail || "", companyName: m.companyName || "" })]
                                  || normalizeDomain((m.contactEmail || "").split("@")[1] || "");
                                const hasDetail = !!acctByMeeting[meetingAccountKey({ email: m.contactEmail || "", companyName: m.companyName || "" })];
                                return (
                                  <div className="flex items-center gap-2 min-w-0">
                                    <CompanyAvatar domain={acctDomain} company={m.companyName} size={20} />
                                    <span className={`truncate ${hasDetail ? "text-[#6800FF] font-semibold" : "text-slate-800 font-medium"}`}>{m.companyName || "—"}</span>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700">{m.geo || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700 truncate max-w-[140px]">{m.salesRep || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700 truncate max-w-[140px]">{m.accountManager || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded ${SOURCE_BADGE[(m.outreachStatus ?? "email") as OutreachStatus] || SOURCE_BADGE.email}`}>{OUTREACH_STATUS_LABELS[(m.outreachStatus ?? "email") as OutreachStatus] || "Email"}</span>
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap">
                              <span className={`inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded ${style.bg} ${style.text}`}>{style.label}</span>
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap">
                              {m.meetingLink ? (
                                <a
                                  href={m.meetingLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-[#6800FF] hover:underline"
                                >
                                  <Video size={11} /> Join
                                </a>
                              ) : <span className="text-slate-400">—</span>}
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 truncate max-w-[180px]">
                              <span className="text-slate-800">{m.contactName || "—"}</span>
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 text-slate-700 truncate max-w-[160px]">{m.contactTitle || "—"}</td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap">
                              {m.contactEmail ? (
                                <a href={`mailto:${m.contactEmail}`} onClick={(e) => e.stopPropagation()} className="text-[#6800FF] hover:underline">{m.contactEmail}</a>
                              ) : <span className="text-slate-400">—</span>}
                            </td>
                            <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap text-slate-700 tabular-nums">{m.contactNumber || "—"}</td>
                            {showOutcome && (() => {
                              const oc = (m as { orgOutcome?: string }).orgOutcome || "";
                              return (
                                <td className="border-b border-slate-100 px-3 py-2 whitespace-nowrap">
                                  <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${outcomePillClass(oc)}`}>{ORG_OUTCOME_LABEL[oc] || "Pending"}</span>
                                </td>
                              );
                            })()}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          };

          return (
            <div key={tableFlipped ? "dropoff" : "main"}>
              {tableFlipped
                ? renderTableCard(dropoffFiltered, "No Not Interested / No Show meetings yet.")
                : renderTableCard(allFiltered, "No meetings match these filters.")}
            </div>
          );
        })()}
      </section>
    </>
  );
}

function TrendStatCard({ label, value, trend, accent, active, onClick }: { label: string; value: number; trend: number; accent: string; active: boolean; onClick: () => void }) {
  const up = trend >= 0;
  return (
    <button onClick={onClick} className={`text-left bg-white border rounded-2xl shadow-sm px-4 py-3.5 flex flex-col justify-between h-full transition-all ${active ? "border-[#6800FF] ring-2 ring-[#6800FF]/15" : "border-slate-200 hover:border-slate-300"}`}>
      <p className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: accent }} /> {label}</p>
      <div className="mt-2">
        <p className="text-[26px] font-extrabold text-slate-900 leading-none tabular-nums">{value.toLocaleString()}</p>
        <p className="mt-1.5 inline-flex items-center gap-1 text-[11px]">
          <span className="text-slate-400 font-medium">vs last month</span>
          <span className={`inline-flex items-center gap-0.5 font-semibold ${up ? "text-emerald-600" : "text-rose-600"}`}>{up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{Math.abs(trend)}%</span>
        </p>
      </div>
    </button>
  );
}

function MeetingSatisfactionCard({ pct, sub, breakdown }: { pct: number; sub?: string; breakdown: Array<{ label: string; value: number; color: string }> }) {
  const [showBack, setShowBack] = useState(false);
  const lostTotal = breakdown.reduce((a, b) => a + b.value, 0);
  return (
    <div className="relative bg-white border border-slate-200 rounded-2xl shadow-sm px-5 py-4 flex flex-col justify-center overflow-hidden">
      <button
        onClick={() => setShowBack((f) => !f)}
        className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-slate-500 bg-white/90 border border-slate-200 hover:border-[#6800FF] hover:text-[#6800FF] rounded-md transition-colors"
        title={showBack ? "Show satisfaction" : "Show drop-offs"}
      >
        <RefreshCw size={10} /> {showBack ? "Score" : "Drop-offs"}
      </button>
      {showBack ? (
        <div className="flex flex-col">
          <p className="text-[13.5px] font-bold text-slate-900">Drop-offs &amp; Lost</p>
          <p className="text-[11px] text-slate-500 mt-0.5 mb-2.5">{lostTotal} total not converted</p>
          <div className="flex flex-col gap-2.5">
            {breakdown.map((b) => (
              <div key={b.label} className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-slate-700">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: b.color }} />
                  {b.label}
                </span>
                <span className="text-[16px] font-extrabold tabular-nums" style={{ color: b.color }}>{b.value.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <SatisfactionGauge pct={pct} sub={sub} />
      )}
    </div>
  );
}

function SatisfactionGauge({ pct, sub }: { pct: number; sub?: string }) {
  const size = 96, stroke = 9, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  const dash = (v / 100) * c;
  const color = v >= 80 ? "#10b981" : v >= 60 ? "#f59e0b" : "#ef4444";
  const status = v >= 80 ? "Excellent" : v >= 60 ? "Good" : "Needs attention";
  return (
    <div className="flex items-center gap-4 w-full">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} stroke="#eef2f7" strokeWidth={stroke} fill="none" />
          <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${dash} ${c}`} />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-[20px] font-extrabold text-slate-900 tabular-nums">{v}%</span>
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-[13.5px] font-bold text-slate-900">Meeting Satisfactory</p>
        {sub && <p className="text-[11px] text-slate-500 mt-0.5">{sub}</p>}
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold mt-1.5" style={{ color }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />{status}</p>
      </div>
    </div>
  );
}

function SummaryPct({ value, label, trend, color }: { value: number; label: string; trend: number; color: string }) {
  const up = trend >= 0;
  return (
    <div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-[22px] font-extrabold text-slate-900 tabular-nums">{value.toFixed(2)}%</span>
        <span className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold ${up ? "text-emerald-600" : "text-rose-600"}`}>{up ? <TrendingUp size={10} /> : <TrendingDown size={10} />}{Math.abs(trend)}%</span>
      </div>
      <p className="text-[12px] font-semibold mt-0.5" style={{ color }}>{label}</p>
    </div>
  );
}

function MeetingSummaryChart({ series, labels }: { series: Array<{ name: string; color: string; values: number[] }>; labels: string[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const w = 720, h = 220, padL = 26, padR = 12, padT = 10, padB = 22;
  const innerW = w - padL - padR, innerH = h - padT - padB;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const n = labels.length;
  const xFor = (i: number) => padL + (i / Math.max(1, n - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - (v / max) * innerH;
  const path = (arr: number[]) => arr.map((v, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");
  const areaPath = (arr: number[]) => `${path(arr)} L${xFor(n - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${xFor(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
  const ticks = 4;
  const band = innerW / Math.max(1, n - 1);
  const hasData = series.some((s) => s.values.some((v) => v > 0));
  const tw = 132, rowH = 15, th = 22 + series.length * rowH;
  const tx = hovered === null ? 0 : Math.min(Math.max(xFor(hovered) + 10, padL), w - tw - 4);
  const ty = padT + 4;
  return (
    <div>
      {hasData ? (
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" onMouseLeave={() => setHovered(null)}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.name} id={`ms-${s.name}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.18" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {Array.from({ length: ticks + 1 }, (_, i) => {
            const y = padT + (i / ticks) * innerH;
            const value = Math.round(max - (i / ticks) * max);
            return (
              <g key={i}>
                <line x1={padL} x2={padL + innerW} y1={y} y2={y} stroke="#eef2f7" strokeDasharray="2 3" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#94a3b8">{value}</text>
              </g>
            );
          })}
          {labels.map((lbl, i) => <text key={i} x={xFor(i)} y={padT + innerH + 14} fontSize="8.5" fill={hovered === i ? "#0f172a" : "#94a3b8"} fontWeight={hovered === i ? 700 : 400} textAnchor="middle">{lbl}</text>)}
          {series.map((s) => <path key={`a-${s.name}`} d={areaPath(s.values)} fill={`url(#ms-${s.name})`} stroke="none" />)}
          {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
          {series.map((s) => s.values.map((v, i) => v > 0 ? <circle key={`${s.name}-${i}`} cx={xFor(i)} cy={yFor(v)} r={2.6} fill="#fff" stroke={s.color} strokeWidth={1.6} /> : null))}
          {hovered !== null && (
            <g>
              <line x1={xFor(hovered)} x2={xFor(hovered)} y1={padT} y2={padT + innerH} stroke="#cbd5e1" strokeDasharray="3 3" />
              {series.map((s) => <circle key={`hv-${s.name}`} cx={xFor(hovered)} cy={yFor(s.values[hovered])} r={3.8} fill={s.color} stroke="#fff" strokeWidth={1.6} />)}
              <rect x={tx} y={ty} width={tw} height={th} rx={7} fill="#0f172a" opacity="0.93" />
              <text x={tx + 9} y={ty + 15} fontSize="9.5" fontWeight={700} fill="#fff">{labels[hovered]}</text>
              {series.map((s, si) => (
                <g key={`tt-${s.name}`}>
                  <circle cx={tx + 12} cy={ty + 24 + si * rowH} r={3} fill={s.color} />
                  <text x={tx + 20} y={ty + 27 + si * rowH} fontSize="9" fill="#cbd5e1">{s.name}</text>
                  <text x={tx + tw - 9} y={ty + 27 + si * rowH} fontSize="9.5" fontWeight={700} fill="#fff" textAnchor="end">{s.values[hovered]}</text>
                </g>
              ))}
            </g>
          )}
          {labels.map((_, i) => <rect key={`band-${i}`} x={xFor(i) - band / 2} y={padT} width={band} height={innerH} fill="transparent" onMouseEnter={() => setHovered(i)} />)}
        </svg>
      ) : (
        <div className="h-[200px] flex items-center justify-center text-[12px] text-slate-400">No meeting activity to chart yet.</div>
      )}
      <div className="flex items-center gap-4 mt-2 text-[10.5px]">
        {series.map((s) => <span key={s.name} className="inline-flex items-center gap-1 text-slate-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} /> {s.name}</span>)}
      </div>
    </div>
  );
}

function PortalUpcomingCard({ meetings, onOpen }: { meetings: ClientDetail[]; onOpen: (m: ClientDetail) => void }) {
  const upcoming = meetings.slice(0, 5);
  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center">
            <Calendar size={12} />
          </span>
          <h3 className="text-[13px] font-bold text-slate-900">Upcoming Meetings</h3>
        </div>
        <span className="text-[10.5px] tabular-nums text-slate-500">{upcoming.length}</span>
      </div>
      {upcoming.length === 0 ? (
        <div className="px-4 py-6 text-[12px] text-slate-500 flex items-center gap-2">
          <Calendar size={14} className="text-slate-400" /> No upcoming meetings scheduled.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {upcoming.map((m, idx) => {
            const dayName = m.meetingDate ? (() => {
              const t = new Date();
              const tStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
              if (m.meetingDate === tStr) return "Today";
              const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
              const tmrStr = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, "0")}-${String(tmr.getDate()).padStart(2, "0")}`;
              if (m.meetingDate === tmrStr) return "Tomorrow";
              const d = new Date(`${m.meetingDate}T00:00:00`);
              return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { weekday: "short" });
            })() : "";
            const dayNum = m.meetingDate ? new Date(`${m.meetingDate}T00:00:00`).getDate() : "";
            return (
              <li key={m.id || m.meetingId || `upcoming-${idx}`}>
                <button
                  onClick={() => onOpen(m)}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50/70 transition-colors flex items-start gap-3"
                >
                  <div className="shrink-0 w-11 h-11 rounded-lg bg-[#f0e6ff] border border-[#6800FF]/15 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-bold uppercase tracking-wider text-[#6800FF] leading-none">{dayName}</span>
                    <span className="text-[14px] font-bold tabular-nums text-[#6800FF] leading-tight mt-0.5">{dayNum}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-slate-900 truncate">{m.companyName || "Untitled meeting"}</p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {m.contactName || "—"}
                      {m.contactTitle && <span className="text-slate-400"> · {m.contactTitle}</span>}
                    </p>
                    <p className="text-[10.5px] text-slate-400 mt-0.5 tabular-nums">{m.meetingTime || "Time TBD"}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PortalRecentActivityCard({ meetings, onOpen }: { meetings: ClientDetail[]; onOpen: (m: ClientDetail) => void }) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const recent = [...meetings]
    .filter((m) => m.meetingDate && m.meetingDate <= todayStr)
    .sort((a, b) => (b.meetingDate || "").localeCompare(a.meetingDate || ""))
    .slice(0, 6);
  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 size={12} />
          </span>
          <h3 className="text-[13px] font-bold text-slate-900">Recent Activity</h3>
        </div>
        <span className="text-[10.5px] tabular-nums text-slate-500">{recent.length}</span>
      </div>
      {recent.length === 0 ? (
        <div className="px-4 py-6 text-[12px] text-slate-500">No recent meeting activity yet.</div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {recent.map((m, idx) => {
            const dotMap: Record<MeetingStatus, string> = {
              done: "bg-emerald-500", scheduled: "bg-amber-500", pipeline: "bg-indigo-500",
              notInterested: "bg-rose-500", noShow: "bg-slate-500",
              signupInitiated: "bg-indigo-500", signupCompleted: "bg-violet-500", demoLinkShared: "bg-cyan-500", firstTransactionDone: "bg-fuchsia-500",
              postMeetingFollowups: "bg-sky-500", opportunity: "bg-indigo-500", meetingNurture: "bg-violet-500",
              contractSent: "bg-fuchsia-500", dealWon: "bg-emerald-600", dealLost: "bg-rose-500",
              accountsReached: "bg-sky-500", prospectsReached: "bg-indigo-500", interested: "bg-emerald-500",
            };
            const dot = dotMap[m.meetingStatus] || "bg-slate-400";
            const label = MEETING_STATUS_LABELS[m.meetingStatus] || m.meetingStatus;
            const style = statusStyle[m.meetingStatus] || statusStyle.pipeline;
            const labelClass = `${style.bg} ${style.text}`;
            return (
              <li key={m.id || m.meetingId || `recent-${idx}`}>
                <button
                  onClick={() => onOpen(m)}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50/70 transition-colors flex items-start gap-2.5"
                >
                  <span className={`shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full ${dot}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-slate-900 truncate">{m.companyName || "Untitled"}</p>
                    <p className="text-[11px] text-slate-500 truncate">{m.contactName || "—"}</p>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold ${labelClass}`}>{label}</span>
                      <span className="text-[10px] text-slate-400 tabular-nums">{m.meetingDate || "—"}</span>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ColHeader({ icon, label, last }: { icon: React.ReactNode; label: string; last?: boolean }) {
  return (
    <th className={`bg-slate-50/60 border-b border-slate-200 text-right py-2.5 ${last ? "px-5" : "px-3"}`}>
      <span className="inline-flex items-center gap-1 justify-end text-slate-500">
        <span className="text-slate-400">{icon}</span>
        {label}
      </span>
    </th>
  );
}

function CountCell({ num }: { num: number }) {
  return (
    <td className="border-b border-slate-100 px-3 py-3 text-right">
      <p className={`text-sm font-semibold tabular-nums ${num > 0 ? "text-slate-900" : "text-slate-400"}`}>{num.toLocaleString()}</p>
    </td>
  );
}

function RateCell({ num, den, color, lastCol }: { num: number; den: number; color: "emerald" | "violet" | "sky" | "amber" | "rose"; lastCol?: boolean }) {
  const pct = den > 0 ? (num / den) * 100 : 0;
  const pctLabel = den > 0 ? `${Math.round(pct * 10) / 10}%` : "0%";
  const numClass = num > 0 ? {
    emerald: "text-emerald-700",
    violet: "text-[#6800FF]",
    sky: "text-sky-700",
    amber: "text-amber-700",
    rose: "text-rose-700",
  }[color] : "text-slate-400";
  return (
    <td className={`border-b border-slate-100 py-3 text-right tabular-nums ${lastCol ? "px-5" : "px-3"}`}>
      <p className={`text-sm font-semibold ${numClass}`}>{num.toLocaleString()}</p>
      <p className="text-[10px] text-slate-400 mt-0.5">{pctLabel}</p>
    </td>
  );
}

function ProgressRing({ pct, accent }: { pct: number; accent: string }) {
  const size = 36;
  const stroke = 3;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.max(0, Math.min(100, pct)) / 100) * c;
  const ringColor =
    accent === "active" ? "#10b981" :
    accent === "paused" ? "#f59e0b" :
    accent === "completed" ? "#64748b" :
    accent === "stopped" ? "#f43f5e" :
    "#6800FF";
  return (
    <div className="shrink-0 relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e2e8f0" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={ringColor} strokeWidth={stroke} fill="none"
          strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-700 tabular-nums">{pct}%</span>
    </div>
  );
}

function formatCampaignCreated(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = String(d.getDate()).padStart(2, "0");
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12; if (h === 0) h = 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `Created ${month} ${day}, ${String(h).padStart(2, "0")}:${mm} ${ampm}`;
}

function StatTile({ label, value, sub, accent, active, onClick }: { label: string; value: number; sub?: string; accent?: "emerald" | "amber" | "indigo" | "rose"; active?: boolean; onClick?: () => void }) {
  const valueColor =
    accent === "emerald" ? "text-emerald-600" :
    accent === "amber" ? "text-amber-600" :
    accent === "indigo" ? "text-indigo-600" :
    accent === "rose" ? "text-rose-600" :
    "text-slate-900";
  const ringColor =
    accent === "emerald" ? "ring-emerald-500" :
    accent === "amber" ? "ring-amber-500" :
    accent === "indigo" ? "ring-indigo-500" :
    accent === "rose" ? "ring-rose-500" :
    "ring-[#6800FF]";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      type={onClick ? "button" : undefined}
      className={`text-left bg-white border rounded-xl px-5 py-4 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] ${
        onClick ? "hover:shadow-md hover:-translate-y-px" : ""
      } ${active ? `border-transparent ring-2 ${ringColor}` : "border-slate-200"}`}
    >
      <p className={`text-[28px] font-bold leading-none tabular-nums ${valueColor}`}>{value.toLocaleString()}</p>
      <p className="text-[12px] font-semibold text-slate-800 mt-2">{label}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-0.5">{sub}</p>}
    </Tag>
  );
}

function MeetingStatTile({ label, value, sub, badge, dot, active, onClick }: {
  label: string;
  value: number;
  sub?: string;
  badge?: string;
  dot: "slate" | "amber" | "sky" | "emerald" | "rose";
  active?: boolean;
  onClick?: () => void;
}) {
  const dotColor =
    dot === "slate" ? "bg-slate-400" :
    dot === "amber" ? "bg-amber-500" :
    dot === "sky" ? "bg-sky-500" :
    dot === "rose" ? "bg-rose-500" :
    "bg-emerald-500";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      type={onClick ? "button" : undefined}
      className={`w-full text-left bg-white rounded-xl px-5 py-4 transition-all border ${
        active ? "border-slate-900 ring-1 ring-slate-900/10 shadow-sm" : "border-slate-200 hover:border-slate-300 hover:shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`} aria-hidden />
          <span className="text-[10.5px] font-bold tracking-wider uppercase text-slate-700 truncate">{label}</span>
        </div>
        {badge && (
          <span className="shrink-0 text-[10px] font-medium text-slate-400">{badge}</span>
        )}
      </div>
      <p className="text-[34px] font-bold text-slate-900 tabular-nums leading-none mt-3">{value.toLocaleString()}</p>
      {sub && <p className="text-[11.5px] text-slate-500 mt-2">{sub}</p>}
    </Tag>
  );
}

function DetailMetric({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "violet" | "amber" | "emerald" | "rose" }) {
  const colors: Record<NonNullable<typeof accent>, string> = {
    violet: "text-violet-700",
    amber: "text-amber-700",
    emerald: "text-emerald-700",
    rose: "text-rose-700",
  };
  const valueClass = accent ? colors[accent] : "text-slate-900";
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 leading-none ${valueClass}`}>{value}</p>
      {sub && <p className="text-[10.5px] text-slate-500 mt-1.5">{sub}</p>}
    </div>
  );
}

type ClientAccountColumn = {
  key: string;
  label: string;
  type: "text" | "number" | "url";
  system?: boolean;
  custom?: boolean;
};

type ClientAccountGroup = {
  rootKey: string;
  displayDomain: string;
  company: string;
  domains: { domain: string; company: string; extras?: Record<string, string> }[];
  extras?: Record<string, string>;
};

function colLetterForPortal(n: number): string {
  let s = "";
  let x = n;
  while (x >= 0) {
    s = String.fromCharCode(65 + (x % 26)) + s;
    x = Math.floor(x / 26) - 1;
  }
  return s;
}

function AccountsSection({ groups, columns, loading, error }: { groups: ClientAccountGroup[]; columns: ClientAccountColumn[]; loading: boolean; error: string }) {
  const [search, setSearch] = useState("");

  const extraCols = columns.filter((c) => !c.system);

  const flatRows = (() => {
    const out: { domain: string; company: string; rootKey: string; extras: Record<string, string>; variants: string[] }[] = [];
    for (const g of groups) {
      const primary = g.displayDomain || g.domains[0]?.domain || "";
      if (!primary) continue;
      const rep = g.domains.find((d) => d.domain === primary) || g.domains[0];
      out.push({
        domain: primary,
        company: rep?.company || g.company || "",
        rootKey: g.rootKey,
        extras: { ...(g.extras || {}), ...(rep?.extras || {}) },
        variants: g.domains.map((d) => d.domain).filter((d) => d !== primary),
      });
    }
    return out;
  })();

  const filtered = flatRows.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    if (r.domain.includes(q) || r.company.toLowerCase().includes(q) || r.rootKey.includes(q)) return true;
    if (r.variants.some((v) => v.includes(q))) return true;
    for (const v of Object.values(r.extras)) {
      if (String(v).toLowerCase().includes(q)) return true;
    }
    return false;
  });

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col" style={{ height: "calc(100vh - 140px)" }}>
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 bg-slate-50/60">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-md bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center">
            <Building2 size={14} />
          </span>
          <div>
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-slate-700">Target Account List</h2>
            <p className="text-[11px] text-slate-500">
              Showing <span className="font-semibold text-slate-700">{filtered.length.toLocaleString()}</span>
              {search.trim() && <> of <span className="font-semibold text-slate-700">{flatRows.length.toLocaleString()}</span></>}
              <span> {filtered.length === 1 ? "row" : "rows"}</span>
            </p>
          </div>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search domain or company…"
            className="w-64 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 m-3 rounded-lg border border-slate-300 bg-white overflow-hidden flex flex-col">
        <div className="flex-1 min-h-0 overflow-auto">
          {loading ? (
            <PageLoader label="Loading accounts" />
          ) : error ? (
            <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-16 text-sm text-slate-400">
              <Building2 size={22} className="text-slate-300 mx-auto mb-2" />
              {flatRows.length > 0 ? "No matches for your search." : "No accounts available yet."}
            </div>
          ) : (
            <table className="border-collapse text-[12.5px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0" style={{ minWidth: "100%" }}>
              <thead>
                <tr className="sticky top-0 z-20 bg-[#f1f3f4] text-slate-600">
                  <th className="sticky left-0 z-30 bg-[#f1f3f4] w-12 h-7 px-2 border-b border-r border-slate-300 text-[10.5px] font-semibold"></th>
                  <th className="h-7 px-3 border-b border-r border-slate-300 text-[10.5px] font-semibold text-center min-w-30">A</th>
                  <th className="h-7 px-3 border-b border-r border-slate-300 text-[10.5px] font-semibold text-center min-w-30">B</th>
                  {extraCols.map((_, idx) => (
                    <th key={`letter-${idx}`} className="h-7 px-3 border-b border-r border-slate-300 text-[10.5px] font-semibold text-center min-w-35">
                      {colLetterForPortal(idx + 2)}
                    </th>
                  ))}
                </tr>
                <tr className="sticky top-7 z-20 bg-white text-slate-700">
                  <th className="sticky left-0 z-30 bg-[#f8f9fa] w-12 h-9 px-2 border-b border-r border-slate-300 text-[10.5px] font-bold text-center">1</th>
                  <th className="h-9 px-3 border-b border-r border-slate-300 text-left text-[11.5px] font-semibold min-w-65">Domain</th>
                  <th className="h-9 px-3 border-b border-r border-slate-300 text-left text-[11.5px] font-semibold min-w-80">Company</th>
                  {extraCols.map((c) => (
                    <th key={c.key} className="h-9 px-3 border-b border-r border-slate-300 text-left text-[11.5px] font-semibold min-w-35">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, i) => (
                  <tr key={`${r.domain}-${i}`} className="hover:bg-[#f0fbff]">
                    <td className="sticky left-0 z-10 bg-[#f8f9fa] w-12 h-8 px-2 border-b border-r border-slate-200 text-[10.5px] font-semibold text-slate-500 text-center tabular-nums">{i + 2}</td>
                    <td className="px-3 py-1.5 border-b border-r border-slate-200 text-slate-900 font-medium align-top">
                      <span>{r.domain}</span>
                      {r.variants.length > 0 && (
                        <span className="block mt-0.5 text-[10.5px] font-normal text-slate-400 truncate max-w-65" title={r.variants.join(", ")}>
                          + {r.variants.length === 1 ? "1 other domain" : `${r.variants.length} other domains`}: {r.variants.join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="h-8 px-3 border-b border-r border-slate-200 text-slate-700 truncate max-w-md">{r.company || <span className="text-slate-300">—</span>}</td>
                    {extraCols.map((c) => {
                      const v = r.extras[c.key] || "";
                      if (!v) return <td key={c.key} className="h-8 px-3 border-b border-r border-slate-200 text-slate-300">—</td>;
                      if (c.type === "url") {
                        const href = v.startsWith("http") ? v : `https://${v}`;
                        return (
                          <td key={c.key} className="h-8 px-3 border-b border-r border-slate-200 text-[#6800FF] truncate max-w-65">
                            <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{v}</a>
                          </td>
                        );
                      }
                      return (
                        <td key={c.key} className={`h-8 px-3 border-b border-r border-slate-200 text-slate-700 truncate max-w-50 ${c.type === "number" ? "tabular-nums text-right" : ""}`}>{v}</td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

type WatchlistRow = { id: string; name: string; count: number; createdAt: string | null };
type PortalAcct = { domain: string; company?: string; extras?: Record<string, string>; score?: number | null };

function PortalWatchlistView({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const listKey = actorEmail ? `/api/watchlists?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}` : null;
  const { data: listData, loading: listLoading } = useCachedFetch<{ watchlists?: WatchlistRow[] }>(listKey);
  const watchlists = useMemo(() => listData?.watchlists || [], [listData?.watchlists]);
  const [activeId, setActiveId] = useState("");
  const selectedId = activeId || watchlists[0]?.id || "";

  const acctKey = selectedId && actorEmail
    ? `/api/accounts/page?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&watchlist=${encodeURIComponent(selectedId)}&withDnc=1&limit=500&cursor=0&sort=final_score_desc`
    : null;
  const { data: acctData, loading: acctLoading } = useCachedFetch<{ items?: PortalAcct[]; total?: number }>(acctKey);
  const accounts = useMemo(() => acctData?.items || [], [acctData?.items]);

  if (listLoading && watchlists.length === 0) {
    return <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>;
  }
  if (watchlists.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10">
        <div className="flex flex-col items-center text-center max-w-md mx-auto">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4"><Star size={22} /></div>
          <h2 className="text-base font-semibold text-slate-800">No watchlists yet</h2>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">Your Thyleads team will share curated account shortlists here.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-[240px_1fr] gap-5 items-start">
      <div className="bg-white border border-slate-200 rounded-xl p-2 space-y-1">
        {watchlists.map((w) => {
          const on = w.id === selectedId;
          return (
            <button key={w.id} onClick={() => setActiveId(w.id)} className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-2 transition-colors ${on ? "bg-amber-50 text-amber-800" : "text-slate-700 hover:bg-slate-50"}`}>
              <span className="inline-flex items-center gap-2 min-w-0"><Star size={13} className={on ? "text-amber-500" : "text-slate-400"} /> <span className="truncate text-[13px] font-medium">{w.name}</span></span>
              <span className={`text-[10px] tabular-nums rounded px-1.5 py-0.5 ${on ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-500"}`}>{w.count}</span>
            </button>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {acctLoading && accounts.length === 0 ? (
          <PageLoader label="Loading accounts" />
        ) : accounts.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-slate-400">No accounts in this watchlist yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <th className="px-5 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-5 py-2.5 text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {accounts.map((a) => {
                  const name = a.company || a.domain;
                  const cat = a.extras?.["category"] || a.extras?.["Category"] || a.extras?.["new_category"] || "";
                  return (
                    <tr key={a.domain} className="hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-800 truncate max-w-[360px]">{name}</div>
                        <div className="text-[12px] text-slate-400 truncate">{a.domain}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-600 truncate max-w-[200px]">{cat || "—"}</td>
                      <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-700">{typeof a.score === "number" ? Math.round(a.score) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
