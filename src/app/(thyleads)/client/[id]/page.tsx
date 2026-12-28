"use client";

import { use, useState, useMemo, useRef, useCallback, useEffect, useTransition, memo } from "react";
import { meetingAccountKey } from "@/lib/meeting-account-key";
import { useVirtualizer } from "@tanstack/react-virtual";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Search, X, Plus, Pencil, Check, Download, Calendar, Megaphone, Building2, Loader2, UploadCloud, Link2, Ban, CheckCircle2, AlertTriangle, Save, ListX, RefreshCw, ChevronDown, Settings2, Trash2, Inbox, Users, FileText, BarChart3, Mail, Eye, EyeOff, ClipboardCheck, Table as TableIcon, Sheet as SheetIcon, Filter, SlidersHorizontal, Tag, ArrowUpDown, MoreVertical, Zap, ChevronUp, MapPin, Briefcase, Target, Star, PanelLeftClose, PanelLeftOpen, BadgeCheck, ChevronRight, GripVertical, ExternalLink, RotateCcw, Lightbulb, Radar, UserPlus } from "lucide-react";
import SheetEmbed from "@/components/thyleads/client/sheet-embed";
import DeleteRowsModal from "@/components/thyleads/delete-rows-modal";
import { groupAccountRows, pickDisplayDomain, normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { useCachedFetch, prefetch } from "@/lib/use-cached-fetch";
import { meetingsKey, tabPrefetchKeys } from "@/lib/tab-endpoints";
import { ALL_PORTAL_TABS, CONFIGURABLE_PORTAL_TABS, PORTAL_TAB_LABELS, effectivePortalTabs, type PortalTab } from "@/lib/data-types";
import { ORG_OUTCOME_LABEL, outcomePillClass } from "@/lib/meeting-status";
import MultiMonthSelect from "@/components/multi-month-select";
import { useData } from "@/lib/data-context";
import { useAuth } from "@/lib/auth-context";
import { meetingMonthYear } from "@/lib/meeting-month";
import { useNotifications } from "@/lib/notification-context";
import { usePods } from "@/lib/thyleads/pod-context";
import { useSidebar } from "@/lib/sidebar-context";
import { achievedStatusFor, isZaggleClient, isWiseClient, usesDealPipeline, isLocate365Client, isPazoClient, isClevertapC4sClient, isImportOnlyClient, MEETING_STATUS_LABELS, WISE_PIPELINE_STATUSES, THYLEADS_PIPELINE_STATUSES, LOCATE365_PIPELINE_STATUSES, CLEVERTAP_PIPELINE_STATUSES, OUTREACH_STATUSES, OUTREACH_STATUS_LABELS, type ClientDetail, type MeetingStatus, type OutreachStatus } from "@/lib/client-data";
import { PipelineFunnel } from "@/components/pipeline-funnel";
import { PipelineStepper } from "@/components/pipeline-stepper";
import { canWriteClient } from "@/lib/admin-tabs";
import { HeyReachWorkspace } from "@/components/heyreach/heyreach-client-view";
import { LinkedInInbox } from "@/components/heyreach/linkedin-inbox";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { fireSideCannons } from "@/lib/confetti-side-cannons";
import ConfirmDelete from "@/components/confirm-delete";
import CampaignDetails from "@/components/client/campaign-details";
import ClientInbox from "@/components/client/client-inbox";
import ClientLeads from "@/components/client/client-leads";
import { useColumnWidths } from "@/lib/use-column-widths";
import LookalikeSection from "@/components/client/lookalike-section";
import FlipStats from "@/components/flip-stats";
import SharedManageColumnsModal, { type ManageColumn } from "@/components/thyleads/client/manage-columns-modal";
import AccountsFiltersModal, { type AccountFilterGroup, isAccountGroupApplied } from "@/components/thyleads/client/accounts-filters-modal";
import ClientTemplates from "@/components/client/client-templates";
import { PageLoader } from "@/components/page-loader";
import ClientMailboxes from "@/components/client/client-mailboxes";
import ClientOnboarding from "@/components/thyleads/client/client-onboarding";
import ClientSettings from "@/components/client/client-settings";
import SheetTemplateModal from "@/components/client/sheet-template-modal";
import EditRowModal from "@/components/thyleads/client/edit-row-modal";
import { downloadCsv as downloadCsvRows } from "@/lib/csv-download";
import CampaignSetupWizard, { type LeadInput as WizardLeadInput } from "@/components/client/campaign-setup-wizard";
import { FileSpreadsheet } from "lucide-react";
import { Settings as SettingsIcon, Phone as PhoneIcon } from "lucide-react";
import { DialerWorkspace } from "@/app/dialer/page";
import ClientOnboardingTab from "@/components/client/client-onboarding-tab";
import ReportsOverview from "@/components/reports/reports-overview";
import AccountIntelligence from "@/components/client/account-intelligence";
import TechScanner from "@/components/thyleads/client/tech-scanner";
import { NoteModal, NoteTrigger } from "@/components/notes/note-modal";
import UploadScopePicker, { fetchUploadScope, uploadLabel, type UploadScope } from "@/components/thyleads/client/upload-scope-picker";
import { EnterpriseMailboxes } from "@/components/client/enterprise-mailboxes";
import { ownerOf, useTeamMembers } from "@/lib/thyleads/team-members";
import { targetForLabel, targetForMonths } from "@/lib/monthly-target";

const inputClass = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]";

const MONTH_OPTIONS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DEFERRED_PANEL_TABS = ["campaigns", "linkedin", "lead-building", "verified-accounts", "watchlist", "look-a-like", "intelligence", "inbox", "templates", "reports", "mailboxes", "dialer", "meetings"] as const;

function MiniClientLogo({ name, size, websiteUrl, logoUrl }: { name: string; size: number; websiteUrl?: string; logoUrl?: string }) {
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
      <div className="rounded-lg bg-gradient-to-br from-[#8B2E3A] to-[#4a00b8] text-white flex items-center justify-center font-bold shrink-0" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }} title={name}>
        {initial}
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={sources[idx]} alt={name} width={size} height={size} title={name} className="rounded-lg object-contain bg-white border border-slate-200 shrink-0" onError={() => { if (idx < sources.length - 1) setIdx(idx + 1); else setFailed(true); }} />;
}

const MemoLeadAccountsSection = memo(LeadAccountsSection);
const MemoCampaignDetails = memo(CampaignDetails);
const MemoAccountIntelligence = memo(AccountIntelligence);
const MemoClientInbox = memo(ClientInbox);
const MemoClientLeads = memo(ClientLeads);
const MemoClientTemplates = memo(ClientTemplates);
const MemoReportsOverview = memo(ReportsOverview);
const MemoClientMailboxes = memo(ClientMailboxes);

function TabSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="flex items-center justify-between mb-4">
        <div className="h-5 w-48 bg-slate-200 rounded" />
        <div className="h-8 w-32 bg-slate-200 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 bg-slate-100 rounded-lg border border-slate-200" />
        ))}
      </div>
      <div className="space-y-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-10 bg-slate-100 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

const GEO_OPTIONS = ["India", "US", "UK", "UAE", "Canada", "Australia", "APAC", "EMEA", "Global"];

function formatAmount(n: number): string {
  if (!n) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

const BASE_CONTACT_COLS = [
  { label: "Company Name", short: "Company", bp: 130, w: 180 },
  { label: "Month", short: "Mon", bp: 90, w: 100 },
  { label: "Meeting Date", short: "Date", bp: 120, w: 130 },
  { label: "Meeting Time", short: "Time", bp: 120, w: 120 },
  { label: "Geo", short: "Geo", bp: 80, w: 90 },
  { label: "Harvin Rep", short: "Rep", bp: 110, w: 160 },
  { label: "Source", short: "Source", bp: 130, w: 150 },
  { label: "Meeting Status", short: "Meeting", bp: 140, w: 180 },
  { label: "Meeting Link", short: "Link", bp: 100, w: 100 },
  { label: "Contact Name", short: "Contact", bp: 120, w: 140 },
  { label: "Contact Title", short: "Title", bp: 110, w: 140 },
  { label: "Contact Email", short: "Email", bp: 120, w: 190 },
  { label: "Contact Number", short: "Phone", bp: 120, w: 150 },
];

function useResizableCols(defaults: number[]) {
  const [widths, setWidths] = useState(defaults);
  const dragRef = useRef<{ i: number; startX: number; startW: number } | null>(null);

  useEffect(() => {
    setWidths((prev) => (prev.length === defaults.length ? prev : defaults));
  }, [defaults.length]);

  const onMouseDown = useCallback((i: number, e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = { i, startX: e.clientX, startW: widths[i] };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const diff = ev.clientX - dragRef.current.startX;
      setWidths((prev) => { const next = [...prev]; next[dragRef.current!.i] = Math.max(70, dragRef.current!.startW + diff); return next; });
    };
    const onUp = () => {
      dragRef.current = null;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }, [widths]);

  return { widths, onMouseDown };
}

export default function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { user } = useAuth();
  const { pods, podMap } = usePods();
  const isEnterpriseWorkspace = user?.accountType === "enterprise";
  const canAssignMeeting = isEnterpriseWorkspace && (user?.entRole === "ent_admin" || user?.entRole === "sdr");
  const isSdrWorkspace = isEnterpriseWorkspace && user?.entRole === "sdr";
  const { projects, details, addDetail, updateDetail, deleteDetail, updateProject } = useData();
  const { addNotification } = useNotifications();

  const canWriteThis = canWriteClient(user?.clientAccess, id);
  const isPod = user?.role === "pod" || user?.role === "admin" || user?.role === "superadmin";
  const [campaignChannel, setCampaignChannel] = useState<Channel>("email");
  const [inboxChannel, setInboxChannel] = useState<Channel>("email");
  const inboxHeaderLeft = useMemo(() => (isPod ? <ChannelToggle value={inboxChannel} onChange={setInboxChannel} size="sm" /> : undefined), [isPod, inboxChannel]);
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const canEdit = isPod && canWriteThis;
  const project = projects.find((p) => p.id === id);
  const team = useTeamMembers(user?.email);
  const ownerName = project ? ownerOf(project, team)?.name || "" : "";
  const records = useMemo(() => details[id] ?? [], [details, id]);
  const clientName = project?.clientName ?? records[0]?.clientName ?? "Unknown Client";
  const isPazo = isPazoClient(clientName);
  const isClevertap = isClevertapC4sClient(clientName, id);
  const isZaggle = isZaggleClient(clientName, id);
  const contactCols = useMemo(() => {
    let cols = [...BASE_CONTACT_COLS];
    if (isClevertap) {
      const hidden = new Set(["Meeting Date", "Meeting Time", "Meeting Link"]);
      cols = cols.filter((c) => !hidden.has(c.label));
    }
    if (isPazo) {
      const repIdx = cols.findIndex((c) => c.label === "Harvin Rep");
      cols.splice(repIdx + 1, 0, { label: "Pazo Rep", short: "Pazo Rep", bp: 110, w: 140 });
    }
    if (isEnterpriseWorkspace) {
      const repIdx = cols.findIndex((c) => c.label === "Harvin Rep");
      if (repIdx >= 0) cols[repIdx] = { label: "Account Executive", short: "AE", bp: 110, w: 160 };
    }
    if (isZaggle) {
      const geoIdx = cols.findIndex((c) => c.label === "Geo");
      cols.splice(geoIdx + 1, 0, { label: "Headquarter", short: "HQ", bp: 110, w: 150 });
    }
    if (usesDealPipeline(clientName)) {
      cols.push({ label: "Amount", short: "Amt", bp: 90, w: 130 });
    }
    cols.push({ label: "Followup", short: "Followup", bp: 130, w: 200 });
    return cols;
  }, [isPazo, isClevertap, isZaggle, clientName, isEnterpriseWorkspace]);
  const contactResize = useResizableCols(contactCols.map((c) => c.w));
  const podLabel = project?.assignedPod ? (podMap[project.assignedPod]?.name ?? "") : "";

  const [companyAes, setCompanyAes] = useState<Array<{ email: string; name: string; region: string }>>([]);
  useEffect(() => {
    if (!isEnterpriseWorkspace || !user?.email) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/enterprise/aes?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && Array.isArray(json.aes)) setCompanyAes(json.aes);
      } catch {  }
    })();
    return () => { cancelled = true; };
  }, [isEnterpriseWorkspace, user?.email]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [tableFlipped, setTableFlipped] = useState(false);
  const [selectedMeetings, setSelectedMeetings] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [monthFilters, setMonthFilters] = useState<string[]>(() => [new Date().toLocaleString("en-US", { month: "long" })]);
  const [showDetailForm, setShowDetailForm] = useState(false);
  const [editingDetailId, setEditingDetailId] = useState<string | null>(null);
  const [detailForm, setDetailForm] = useState(() => ({
    month: new Date().toLocaleString("en-US", { month: "long" }),
    year: String(new Date().getFullYear()),
    geo: "India",
    headquarter: "",
    salesRep: ownerName || user?.name || "",
    assignedAe: "",
    accountManager: "",
    meetingDate: "", meetingTime: "", meetingStatus: "scheduled" as MeetingStatus, outreachStatus: "email" as OutreachStatus, meetingLink: "",
    companyName: "", contactName: "", contactTitle: "", contactEmail: "", contactNumber: "",
  }));
  const searchParams = useSearchParams();
  const resolveTab = (t: string | null) => {
    const allowed = ["meetings", "campaigns", "linkedin", "linkedin-campaigns", "inbox", "lead-building", "accounts", "leads", "verified-accounts", "watchlist", "look-a-like", "intelligence", "tech-scanner", "templates", "reports", "mailboxes", "dialer", "onboarding", "settings"] as const;
    const resolved = (allowed as readonly string[]).includes(t || "") ? (t as typeof allowed[number]) : "meetings";
    if (resolved === "linkedin-campaigns") return "linkedin" as const;
    return resolved === "accounts" || resolved === "leads" ? "lead-building" as const : resolved;
  };
  const initialTab = resolveTab(searchParams.get("tab"));
  const [activeTab, setActiveTab] = useState<"meetings" | "campaigns" | "linkedin-campaigns" | "inbox" | "lead-building" | "accounts" | "leads" | "verified-accounts" | "watchlist" | "look-a-like" | "intelligence" | "tech-scanner" | "templates" | "reports" | "mailboxes" | "dialer" | "onboarding" | "linkedin" | "settings">(initialTab);
  const urlTab = searchParams.get("tab");
  useEffect(() => {
    if (urlTab) setActiveTab(resolveTab(urlTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab]);

  const initialEditId = searchParams.get("edit") || null;
  const [pendingEditCampaignId, setPendingEditCampaignId] = useState<string | null>(initialEditId);
  const focusMeetingId = searchParams.get("meeting");
  const [highlightMeetingId, setHighlightMeetingId] = useState<string | null>(null);
  const focusMeetingHandledRef = useRef(false);
  const [focusLeadId, setFocusLeadId] = useState<string | null>(null);
  const [leadBuildingView, setLeadBuildingView] = useState<"accounts" | "leads">(() => searchParams.get("tab") === "leads" ? "leads" : "accounts");
  const [leadsSubMounted, setLeadsSubMounted] = useState<boolean>(() => searchParams.get("tab") === "leads");
  const [verifiedDbView, setVerifiedDbView] = useState<"accounts" | "leads">("accounts");
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set([initialTab]));
  const [, startTabTransition] = useTransition();
  const markTabMounted = useCallback((tab: string) => {
    startTabTransition(() => {
      setMountedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
    });
  }, []);
  const openLeadFromAccounts = useCallback((leadId: string) => {
    setFocusLeadId(leadId);
    setLeadsSubMounted(true);
    setLeadBuildingView("leads");
    setActiveTab("lead-building");
  }, []);
  const consumeFocusLead = useCallback(() => setFocusLeadId(null), []);
  const consumeEditCampaignId = useCallback(() => {
    setPendingEditCampaignId(null);
    if (typeof window !== "undefined" && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete("edit");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);
  useEffect(() => { markTabMounted(activeTab); }, [activeTab, markTabMounted]);
  useEffect(() => {
    if (!focusMeetingId || focusMeetingHandledRef.current) return;
    const rec = records.find((r) => r.id === focusMeetingId);
    if (!rec) return;
    focusMeetingHandledRef.current = true;
    if (rec.month) setMonthFilters((prev) => (prev.includes(rec.month) ? prev : [...prev, rec.month]));
    setActiveTab("meetings");
    setHighlightMeetingId(focusMeetingId);
    const scrollT = setTimeout(() => {
      document.getElementById(`meeting-row-${focusMeetingId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
    const clearT = setTimeout(() => setHighlightMeetingId(null), 4500);
    return () => { clearTimeout(scrollT); clearTimeout(clearT); };
  }, [focusMeetingId, records]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (["accounts", "verified-accounts", "watchlist"].includes(activeTab) && project?.id) {
      try { window.dispatchEvent(new CustomEvent("accounts-scores-updated", { detail: { projectId: project.id } })); } catch {  }
    }
  }, [activeTab, project?.id]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = activeTab === "lead-building" ? leadBuildingView : activeTab;
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") !== tabParam) {
      url.searchParams.set("tab", tabParam);
      window.history.replaceState(window.history.state, "", url.toString());
    }
  }, [activeTab, leadBuildingView]);
  const [acctByMeeting, setAcctByMeeting] = useState<Record<string, string>>({});
  // Meetings with no account in this project but a company in the Harvin database (master_companies).
  const [dbAcctByMeeting, setDbAcctByMeeting] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!id || records.length === 0) return;
    const meetings = records.map((r) => ({ email: r.contactEmail || "", companyName: r.companyName || "" }));
    const domains = Array.from(new Set(meetings.map((m) => normalizeDomain((m.email || "").split("@")[1] || "")).filter(Boolean)));
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/accounts/exists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user?.email || "", projectId: id, domains, meetings }),
        });
        const json = await res.json();
        if (!cancelled && res.ok && json.resolved && typeof json.resolved === "object") {
          setAcctByMeeting(json.resolved as Record<string, string>);
          setDbAcctByMeeting(json.harvest && typeof json.harvest === "object" ? json.harvest as Record<string, string> : {});
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [records, id, user?.email]);
  useEffect(() => {
    const key = `portalScroll:${id}`;
    const saved = sessionStorage.getItem(key);
    const top = saved ? parseInt(saved, 10) : 0;
    if (!top) { sessionStorage.removeItem(key); return; }
    let tries = 0;
    let raf = 0;
    const tryRestore = () => {
      const c = document.getElementById("app-scroll-main") || document.getElementById("client-scroll-root");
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
  }, [id]);
  const [subSidebarCollapsed, setSubSidebarCollapsed] = useState<boolean>(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem("client_sidebar_collapsed");
      if (v === "true") setSubSidebarCollapsed(true);
    } catch {}
  }, []);
  const toggleSubSidebar = useCallback(() => {
    setSubSidebarCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("client_sidebar_collapsed", String(next)); } catch {}
      return next;
    });
  }, []);
  const canViewOnboarding = isPod || (project?.assignedMembers || []).map((m) => m.toLowerCase()).includes((user?.email || "").toLowerCase());
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const { setCollapsed: setMainSidebarCollapsed } = useSidebar();
  useEffect(() => { setMainSidebarCollapsed(true); }, [setMainSidebarCollapsed]);
  const [clientRemarks, setClientRemarks] = useState<Record<string, { remark: string; updatedAt: string; updatedBy: string }>>({});
  const [amountPrompt, setAmountPrompt] = useState<{ id: string; company: string } | null>(null);
  const [followupFor, setFollowupFor] = useState<{ id: string; company: string; value: string; kind: "meeting" | "call" } | null>(null);
  const [followupDraft, setFollowupDraft] = useState("");
  const [followupKind, setFollowupKind] = useState<"meeting" | "call">("meeting");
  useEffect(() => { setFollowupDraft(followupFor?.value || ""); setFollowupKind(followupFor?.kind || "meeting"); }, [followupFor]);
  const [amountInput, setAmountInput] = useState("");
  const [celebration, setCelebration] = useState<string | null>(null);
  const [smartleadIdsDraft, setSmartleadIdsDraft] = useState("");
  const [smartleadSaving, setSmartleadSaving] = useState(false);
  const [smartleadSavedAt, setSmartleadSavedAt] = useState(false);
  const [smartleadPickerOpen, setSmartleadPickerOpen] = useState(false);
  const [smartleadPickerLoading, setSmartleadPickerLoading] = useState(false);
  const [smartleadPickerError, setSmartleadPickerError] = useState("");
  const [smartleadPickerQuery, setSmartleadPickerQuery] = useState("");
  const [smartleadPickerStatus, setSmartleadPickerStatus] = useState<"all" | "active" | "paused" | "completed" | "other">("all");
  const [smartleadPickerCampaigns, setSmartleadPickerCampaigns] = useState<Array<{ id: number; name: string; status: string }>>([]);

  type InstantlyPickerRow = {
    externalId: string; name: string; status: string; statusCode: number; senders: number;
    linked: boolean; linkedTo: { harvinId: string; name: string; projectId: string; client: string } | null;
  };
  const [instantlyLoading, setInstantlyLoading] = useState(false);
  const [instantlyError, setInstantlyError] = useState("");
  const [instantlyRows, setInstantlyRows] = useState<InstantlyPickerRow[]>([]);
  const [adopting, setAdopting] = useState("");

  const openInstantlyPicker = useCallback(async () => {
    setInstantlyLoading(true);
    setInstantlyError("");
    try {
      const res = await fetch(`/api/instantly/campaigns?actor=${encodeURIComponent(user?.email || "")}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) { setInstantlyError(data.error || "Couldn't load campaigns from Instantly"); return; }
      setInstantlyRows(data.campaigns || []);
    } catch (e) {
      setInstantlyError(e instanceof Error ? e.message : "Network error");
    } finally {
      setInstantlyLoading(false);
    }
  }, [user?.email]);

  const adoptInstantly = useCallback(async (externalId: string) => {
    if (!id) return;
    setAdopting(externalId);
    setInstantlyError("");
    try {
      const res = await fetch("/api/execution/adopt", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email || "", provider: "instantly", externalId, projectId: id }),
      });
      const data = await res.json();
      if (!res.ok) { setInstantlyError(data.error || "Couldn't add the campaign"); return; }
      await openInstantlyPicker();
    } catch (e) {
      setInstantlyError(e instanceof Error ? e.message : "Network error");
    } finally {
      setAdopting("");
    }
  }, [id, user?.email, openInstantlyPicker]);
  const smartleadCurrent = (project?.smartleadCampaignIds || []).join(", ");
  const [smartleadCurrentSnapshot, setSmartleadCurrentSnapshot] = useState(smartleadCurrent);
  if (smartleadCurrentSnapshot !== smartleadCurrent) {
    setSmartleadCurrentSnapshot(smartleadCurrent);
    setSmartleadIdsDraft(smartleadCurrent);
  }
  const smartleadDirty = smartleadIdsDraft.trim() !== smartleadCurrent;
  const selectedSmartleadIds = useMemo(
    () => new Set(smartleadIdsDraft.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)),
    [smartleadIdsDraft],
  );
  async function saveSmartleadIds() {
    if (!project) return;
    setSmartleadSaving(true);
    const ids = smartleadIdsDraft.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    await Promise.resolve(updateProject(project.id, { smartleadCampaignIds: ids }));
    setSmartleadSaving(false);
    setSmartleadSavedAt(true);
    setTimeout(() => setSmartleadSavedAt(false), 2500);
  }
  async function openSmartleadPicker() {
    void openInstantlyPicker();
    if (!user?.email) return;
    setSmartleadPickerOpen(true);
    setSmartleadPickerError("");
    setSmartleadPickerLoading(true);
    setSmartleadPickerQuery(project?.clientName || "");
    setSmartleadPickerStatus("all");
    try {
      const res = await fetch(`/api/smartlead/campaigns?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setSmartleadPickerError(data.error || "Failed to load campaigns");
        setSmartleadPickerCampaigns([]);
      } else {
        setSmartleadPickerCampaigns((data.campaigns || []).map((c: { id: number; name: string; status: string }) => ({ id: c.id, name: c.name, status: c.status })));
      }
    } catch (e) {
      setSmartleadPickerError(e instanceof Error ? e.message : "Network error");
    }
    setSmartleadPickerLoading(false);
  }
  function toggleSmartleadId(id: string) {
    const ids = new Set(smartleadIdsDraft.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean));
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    setSmartleadIdsDraft(Array.from(ids).join(", "));
  }
  function setSmartleadSelection(ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    setSmartleadIdsDraft(unique.join(", "));
  }

  const { data: meetingsData } = useCachedFetch<{ remarks?: Record<string, { remark: string; updatedAt: string; updatedBy: string }> }>(meetingsKey(id));
  useEffect(() => {
    const remarks = meetingsData?.remarks;
    if (!remarks) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setClientRemarks(remarks); });
    return () => { cancelled = true; };
  }, [meetingsData]);

  useEffect(() => {
    if (!project?.id) return;
    prefetch(tabPrefetchKeys(project.id, user?.email || ""));
  }, [project?.id, user?.email]);

  const filtered = useMemo(() => {
    const rows = records.filter((r) => {
      const isDrop = r.meetingStatus === "notInterested" || r.meetingStatus === "noShow" || r.meetingStatus === "dealLost" || r.meetingStatus === "disqualified";
      if (isDrop && statusFilter !== r.meetingStatus) return false;
      if (monthFilters.length > 0 && !monthFilters.includes(meetingMonthYear(r.meetingDate, r.month, r.year).month)) return false;
      if (statusFilter !== "all" && r.meetingStatus !== statusFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        return r.contactName.toLowerCase().includes(q) || r.salesRep.toLowerCase().includes(q) ||
          r.geo.toLowerCase().includes(q) || r.companyName.toLowerCase().includes(q);
      }
      return true;
    });
    return [...rows].sort((a, b) => {
      const aKey = `${a.meetingDate || "9999-12-31"} ${a.meetingTime || "23:59"}`;
      const bKey = `${b.meetingDate || "9999-12-31"} ${b.meetingTime || "23:59"}`;
      return aKey.localeCompare(bKey);
    });
  }, [records, search, monthFilters, statusFilter]);

  const dropoffFiltered = useMemo(() => {
    const rows = records.filter((r) => {
      if (r.meetingStatus !== "notInterested" && r.meetingStatus !== "noShow" && r.meetingStatus !== "disqualified") return false;
      if (monthFilters.length > 0 && !monthFilters.includes(meetingMonthYear(r.meetingDate, r.month, r.year).month)) return false;
      if (search) {
        const q = search.toLowerCase();
        return r.contactName.toLowerCase().includes(q) || r.salesRep.toLowerCase().includes(q) ||
          r.geo.toLowerCase().includes(q) || r.companyName.toLowerCase().includes(q);
      }
      return true;
    });
    return [...rows].sort((a, b) => {
      const aKey = `${a.meetingDate || "9999-12-31"} ${a.meetingTime || "23:59"}`;
      const bKey = `${b.meetingDate || "9999-12-31"} ${b.meetingTime || "23:59"}`;
      return aKey.localeCompare(bKey);
    });
  }, [records, search, monthFilters]);

  const monthCounts = useMemo(() => {
    const scope = records.filter((r) => monthFilters.length === 0 || monthFilters.includes(r.month));
    return {
      done: scope.filter((r) => r.meetingStatus === "done").length,
      scheduled: scope.filter((r) => r.meetingStatus === "scheduled").length,
      pipeline: scope.filter((r) => r.meetingStatus === "pipeline").length,
      notInterested: scope.filter((r) => r.meetingStatus === "notInterested").length,
      noShow: scope.filter((r) => r.meetingStatus === "noShow").length,
      signupInitiated: scope.filter((r) => r.meetingStatus === "signupInitiated").length,
      signupCompleted: scope.filter((r) => r.meetingStatus === "signupCompleted").length,
      demoLinkShared: scope.filter((r) => r.meetingStatus === "demoLinkShared").length,
      firstTransactionDone: scope.filter((r) => r.meetingStatus === "firstTransactionDone").length,
      postMeetingFollowups: scope.filter((r) => r.meetingStatus === "postMeetingFollowups").length,
      opportunity: scope.filter((r) => r.meetingStatus === "opportunity").length,
      meetingNurture: scope.filter((r) => r.meetingStatus === "meetingNurture").length,
      contractSent: scope.filter((r) => r.meetingStatus === "contractSent").length,
      dealWon: scope.filter((r) => r.meetingStatus === "dealWon").length,
      dealLost: scope.filter((r) => r.meetingStatus === "dealLost").length,
      accountsReached: scope.filter((r) => r.meetingStatus === "accountsReached").length,
      prospectsReached: scope.filter((r) => r.meetingStatus === "prospectsReached").length,
      interested: scope.filter((r) => r.meetingStatus === "interested").length,
      disqualified: scope.filter((r) => r.meetingStatus === "disqualified").length,
      total: scope.length,
    };
  }, [records, monthFilters]);

  const isWise = isWiseClient(clientName);
  const isThyLeads = usesDealPipeline(clientName);
  const isLocate365 = isLocate365Client(clientName);
  const isSuperadmin = user?.role === "superadmin";

  function toggleMeetingSelected(detailId: string) {
    setSelectedMeetings((prev) => {
      const next = new Set(prev);
      if (next.has(detailId)) next.delete(detailId); else next.add(detailId);
      return next;
    });
  }

  function toggleSelectAll(rows: ClientDetail[]) {
    setSelectedMeetings((prev) => {
      const next = new Set(prev);
      const allSelected = rows.length > 0 && rows.every((r) => next.has(r.id));
      if (allSelected) rows.forEach((r) => next.delete(r.id));
      else rows.forEach((r) => next.add(r.id));
      return next;
    });
  }

  async function handleBulkDeleteMeetings() {
    if (!isSuperadmin || selectedMeetings.size === 0) return;
    if (!window.confirm(`Delete ${selectedMeetings.size} selected meeting${selectedMeetings.size === 1 ? "" : "s"}? This cannot be undone.`)) return;
    setBulkDeleting(true);
    try {
      for (const detailId of selectedMeetings) {
        await deleteDetail(id, detailId);
      }
      setSelectedMeetings(new Set());
    } finally {
      setBulkDeleting(false);
    }
  }

  useEffect(() => {
    if (!ownerName || !showDetailForm || editingDetailId) return;
    setDetailForm((f) => (!f.salesRep || f.salesRep === (user?.name || "") ? { ...f, salesRep: ownerName } : f));
  }, [ownerName, showDetailForm, editingDetailId, user?.name]);

  function resetDetailForm() {
    setDetailForm({
      month: new Date().toLocaleString("en-US", { month: "long" }),
      year: String(new Date().getFullYear()),
      geo: "India",
      headquarter: "",
      salesRep: ownerName || user?.name || "",
      assignedAe: "",
      accountManager: "",
      meetingDate: "", meetingTime: "", meetingStatus: "scheduled" as MeetingStatus, outreachStatus: "email" as OutreachStatus, meetingLink: "",
      companyName: "", contactName: "", contactTitle: "", contactEmail: "", contactNumber: "",
    });
    setShowDetailForm(false);
    setEditingDetailId(null);
  }

  function handleSaveDetail() {
    const payload = {
      month: detailForm.month, year: Number(detailForm.year), clientName,
      geo: detailForm.geo, headquarter: detailForm.headquarter, salesRep: detailForm.salesRep, accountManager: detailForm.accountManager, meetingDate: detailForm.meetingDate,
      ...(isEnterpriseWorkspace ? {
        assignedAe: detailForm.assignedAe,
        assignedAeName: companyAes.find((a) => a.email === detailForm.assignedAe)?.name || "",
      } : {}),
      meetingTime: detailForm.meetingTime, meetingStatus: detailForm.meetingStatus, outreachStatus: detailForm.outreachStatus, meetingLink: detailForm.meetingLink,
      companyName: detailForm.companyName, contactName: detailForm.contactName, contactTitle: detailForm.contactTitle,
      contactEmail: detailForm.contactEmail, contactNumber: detailForm.contactNumber,
    };
    const wasNew = !editingDetailId;
    if (editingDetailId) {
      updateDetail(id, editingDetailId, payload);
    } else {
      const uuid = crypto.randomUUID();
      const newId = `d${uuid}`;
      addDetail(id, { id: newId, meetingId: "", ...payload, remarks: "", additionalInfo: "", meetingSummary: "" });
      void fetch("/api/admin/resolve-account-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: user?.email,
          projectId: id,
          detailId: newId,
          companyName: detailForm.companyName,
          email: detailForm.contactEmail,
          firstName: detailForm.contactName.split(" ")[0] || "",
          lastName: detailForm.contactName.split(" ").slice(1).join(" "),
          fullName: detailForm.contactName,
          jobTitle: detailForm.contactTitle,
          phone: detailForm.contactNumber,
        }),
      }).catch(() => undefined);
    }
    resetDetailForm();
    const canCelebrate = user?.role === "pod" || user?.role === "admin" || user?.role === "superadmin";
    if (wasNew && canCelebrate) {
      const target = project ? targetForLabel(project, `${payload.month} ${payload.year}`) : 0;
      let message: string;
      if (payload.meetingStatus === "done") {
        const newDoneCount = monthCounts.done + 1;
        const remaining = Math.max(0, target - newDoneCount);
        if (target === 0) {
          message = `${newDoneCount} done — keep going!`;
        } else if (remaining === 0) {
          message = `${newDoneCount} done · target hit! 🏆`;
        } else if (remaining === 1) {
          message = `${newDoneCount} done · just 1 more to go!`;
        } else {
          message = `${newDoneCount} done · ${remaining} more to go, keep it up!`;
        }
      } else if (payload.meetingStatus === "scheduled") {
        const upcoming = monthCounts.scheduled + 1;
        message = `${upcoming} scheduled · keep filling the calendar!`;
      } else if (payload.meetingStatus === "pipeline") {
        const pipelineNow = monthCounts.pipeline + 1;
        message = `${pipelineNow} in pipeline · keep building momentum!`;
      } else {
        message = `Meeting added — keep it up!`;
      }
      fireSideCannons(3000);
      setCelebration(message);
      setTimeout(() => setCelebration(null), 3500);
    }
  }

  function startEditDetail(d: ClientDetail) {
    setEditingDetailId(d.id);
    setDetailForm({
      month: d.month, year: String(d.year), geo: d.geo, headquarter: d.headquarter || "", salesRep: d.salesRep, assignedAe: (d as { assignedAe?: string }).assignedAe || "", accountManager: d.accountManager || "",
      meetingDate: d.meetingDate, meetingTime: d.meetingTime, meetingStatus: d.meetingStatus, outreachStatus: d.outreachStatus ?? "email", meetingLink: d.meetingLink,
      companyName: d.companyName, contactName: d.contactName, contactTitle: d.contactTitle,
      contactEmail: d.contactEmail, contactNumber: d.contactNumber,
    });
    setShowDetailForm(true);
  }

  function handleDeleteDetail(d: ClientDetail) {
    deleteDetail(id, d.id);
    if (user?.role === "pod") addNotification(`${podLabel} deleted a contact for ${clientName} (${d.contactName})`, "admin");
  }

  function escapeCsv(val: string) {
    if (!val) return "";
    if (val.includes(",") || val.includes('"') || val.includes("\n")) return '"' + val.replace(/"/g, '""') + '"';
    return val;
  }

  function downloadCsv(filename: string, headers: string[], rows: string[][]) {
    const csv = [headers.join(","), ...rows.map((r) => r.map(escapeCsv).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportMeetings() {
    const headers = ["Meeting ID", "Account ID", "Lead ID", "Month", "Year", "Client Name", "Geo", "Headquarter", "Harvin Rep", "Status", "Meeting Date", "Meeting Time", "Meeting Status", "Meeting Link", "Company Name", "Contact Name", "Contact Title", "Contact Email", "Contact Number", "Remarks", "Additional Info", "Meeting Summary", "Followup", "Followup Type"];
    const rows = filtered.map((r) => [
      r.meetingId, r.accountId || "", r.leadId || "", r.month, String(r.year), r.clientName, r.geo, r.headquarter || "", r.salesRep, OUTREACH_STATUS_LABELS[r.outreachStatus ?? "email"], r.meetingDate, r.meetingTime, r.meetingStatus, r.meetingLink, r.companyName, r.contactName, r.contactTitle, r.contactEmail, r.contactNumber, r.remarks || "", r.additionalInfo || "", r.meetingSummary || "", r.meetingFollowup || "", r.meetingFollowup ? (r.meetingFollowupKind === "call" ? "Call" : "Meeting") : "",
    ]);
    downloadCsv(`${clientName.replace(/\s+/g, "_")}_meetings.csv`, headers, rows);
  }

  return (
    <div className="h-full flex flex-col">
      {celebration && <CelebrationBanner message={celebration} onClose={() => setCelebration(null)} />}

      <div className="flex-1 min-h-0 flex">
        {!isSdrWorkspace && (
        <aside className={`${subSidebarCollapsed ? "w-14" : "w-60"} shrink-0 border-r-2 border-slate-300 bg-slate-50/60 ${subSidebarCollapsed ? "px-2" : "pl-8 pr-6"} pt-4 pb-6 shadow-[inset_-1px_0_0_rgba(15,23,42,0.04)] overflow-y-auto transition-[width] duration-200`}>
          <div>
            <div className={`flex items-center ${subSidebarCollapsed ? "justify-center" : "justify-between"} mb-3 px-2`}>
              {!subSidebarCollapsed && (
                <button onClick={() => router.push("/")} className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-[#8B2E3A] transition-colors">
                  <ArrowLeft size={12} /> Back
                </button>
              )}
              <button
                onClick={toggleSubSidebar}
                className="p-1 rounded text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-100 transition-colors"
                title={subSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-label={subSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {subSidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
              </button>
            </div>
            {subSidebarCollapsed ? (
              <div className="flex flex-col items-center gap-2 mb-2">
                <MiniClientLogo name={clientName} size={36} websiteUrl={project?.websiteUrl} logoUrl={project?.logoUrl} />
                <button
                  onClick={() => router.push("/")}
                  className="w-full p-1.5 rounded-lg text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-100 transition-colors flex items-center justify-center"
                  title="Back"
                >
                  <ArrowLeft size={13} />
                </button>
              </div>
            ) : (
              <div className="px-2 pb-3 mb-2 border-b border-slate-200">
                <h1 className="text-[16px] font-bold text-slate-900 tracking-tight truncate" title={clientName}>{clientName}</h1>
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono truncate">{project?.clientId}</p>
                {project?.assignedMembers && project.assignedMembers.length > 0 && (
                  <div className="mt-2 flex items-center gap-1 flex-wrap">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Handled by</span>
                    {project.assignedMembers.map((m) => (
                      <span key={m} className="inline-flex items-center px-1.5 py-0 bg-violet-50 border border-violet-200 text-violet-700 rounded text-[10px] font-semibold">{m}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!subSidebarCollapsed && (
              <div className="px-2 pb-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Sections</div>
            )}
            <nav className="space-y-0.5">
              {([
                { key: "meetings" as const, label: "Meeting Details", icon: Calendar, count: records.length },
                { key: "campaigns" as const, label: "Email Campaign", icon: Megaphone, count: (project?.smartleadCampaignIds || []).length || undefined },
                ...(isPod ? [{ key: "linkedin" as const, label: "LinkedIn", icon: Users }] : []),
                { key: "inbox" as const, label: "Inbox", icon: Inbox },
                { key: "lead-building" as const, label: "Data Building", icon: Building2 },
                ...(isPod ? [{ key: "verified-accounts" as const, label: "Verified Database", icon: BadgeCheck }] : []),
                { key: "watchlist" as const, label: "Watchlist", icon: Star },
                { key: "look-a-like" as const, label: "Look-a-like", icon: Target },
                { key: "intelligence" as const, label: "Account Intelligence", icon: Radar },
                ...(isPod ? [{ key: "tech-scanner" as const, label: "Tech Scanner", icon: Search }] : []),
                { key: "templates" as const, label: "Templates", icon: FileText },
                { key: "reports" as const, label: "Reports", icon: BarChart3 },
                { key: "mailboxes" as const, label: "Mailboxes", icon: Mail },
                { key: "dialer" as const, label: "Dialer", icon: PhoneIcon },
                ...(canViewOnboarding ? [{ key: "onboarding" as const, label: "Onboarding", icon: ClipboardCheck }] : []),
                { key: "settings" as const, label: "Settings", icon: SettingsIcon },
              ]).map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.key;
                if (subSidebarCollapsed) {
                  return (
                    <button
                      key={t.key}
                      onClick={() => setActiveTab(t.key)}
                    onMouseEnter={() => markTabMounted(t.key)}
                      className={`relative w-full p-2 rounded-lg flex items-center justify-center transition-colors ${
                        active ? "bg-[var(--select-fill)] text-[var(--select-ink)] shadow-sm" : "text-slate-700 hover:bg-slate-100"
                      }`}
                      title={t.label}
                    >
                      <Icon size={16} />
                      {typeof t.count === "number" && t.count > 0 && (
                        <span className={`absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 text-[9px] font-bold rounded-full flex items-center justify-center ${active ? "bg-white text-[var(--select)]" : "bg-[#8B2E3A] text-white"}`}>
                          {t.count > 99 ? "99+" : t.count}
                        </span>
                      )}
                    </button>
                  );
                }
                return (
                  <button
                    key={t.key}
                    onClick={() => setActiveTab(t.key)}
                    onMouseEnter={() => markTabMounted(t.key)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-[13px] flex items-center justify-between gap-2 transition-colors ${
                      active ? "bg-[var(--select-fill)] text-[var(--select-ink)] font-semibold shadow-sm" : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Icon size={14} className="shrink-0" />
                      <span className="truncate">{t.label}</span>
                    </span>
                    {typeof t.count === "number" && (
                      <span className={`text-[10px] tabular-nums rounded px-1.5 py-0.5 ${active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"}`}>{t.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            {isAdmin && project && !subSidebarCollapsed && (
              <div className="mt-5 pt-4 border-t border-slate-200 px-2">
                <button
                  onClick={() => setVisibilityOpen(true)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[12px] text-slate-600 hover:bg-slate-100 transition-colors"
                  title="Pick which tabs the client sees in their portal"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Settings2 size={13} className="shrink-0 text-slate-500" />
                    <span className="font-semibold">Client portal</span>
                  </span>
                  <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-violet-50 text-[#8B2E3A]">{effectivePortalTabs(project).length}/{CONFIGURABLE_PORTAL_TABS.length}</span>
                </button>
                <p className="text-[10px] text-slate-400 px-2.5 mt-1 leading-snug">
                  Client sees: <span className="text-slate-600">{effectivePortalTabs(project).map((k) => PORTAL_TAB_LABELS[k]).join(", ")}</span>
                </p>
              </div>
            )}
            {isAdmin && project && subSidebarCollapsed && (
              <button
                onClick={() => setVisibilityOpen(true)}
                className="mt-3 w-full p-2 rounded-lg text-slate-500 hover:text-[#8B2E3A] hover:bg-slate-100 transition-colors flex items-center justify-center"
                title={`Client portal (${effectivePortalTabs(project).length}/${CONFIGURABLE_PORTAL_TABS.length})`}
              >
                <Settings2 size={14} />
              </button>
            )}
          </div>
        </aside>
        )}

        <main className={`relative flex-1 min-w-0 min-h-0 ${activeTab === "inbox" ? "overflow-hidden" : "overflow-y-auto pl-8 pr-8 pt-5 pb-8 space-y-8"}`}>

        {activeTab === "campaigns" && canEdit && (
          <section className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-800">Campaigns</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">Pick the campaigns this client&apos;s portal should surface. IDs are stored under the hood.</p>
              </div>
              <div className="flex items-center gap-2 flex-1 min-w-[260px] justify-end">
                <input
                  type="text"
                  value={smartleadIdsDraft}
                  onChange={(e) => setSmartleadIdsDraft(e.target.value)}
                  placeholder="e.g. 12345, 67890"
                  className="flex-1 min-w-0 max-w-md px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]"
                />
                <button
                  onClick={openSmartleadPicker}
                  className="shrink-0 whitespace-nowrap px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors"
                >
                  Browse…
                </button>
                <button
                  onClick={saveSmartleadIds}
                  disabled={!smartleadDirty || smartleadSaving}
                  className="shrink-0 whitespace-nowrap px-3 py-1.5 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  {smartleadSaving ? "Saving…" : smartleadSavedAt ? "Saved ✓" : "Save"}
                </button>
              </div>
            </div>
          </section>
        )}

        {smartleadPickerOpen && (
          <>
            <div className="fixed inset-0 bg-slate-900/40 z-40" onClick={() => setSmartleadPickerOpen(false)} />
            <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[80vh] overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Pick campaigns</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">Live list pulled from your campaign workspace</p>
                </div>
                <button onClick={() => setSmartleadPickerOpen(false)} className="p-1.5 rounded text-slate-400 hover:bg-slate-100">
                  <X size={16} />
                </button>
              </div>
              <div className="px-5 py-3 border-b border-slate-100 space-y-2">
                <input
                  type="text"
                  value={smartleadPickerQuery}
                  onChange={(e) => setSmartleadPickerQuery(e.target.value)}
                  placeholder="Search campaigns by name or ID…"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]"
                />
                {(() => {
                  const counts = smartleadPickerCampaigns.reduce<Record<string, number>>((acc, c) => {
                    const s = (c.status || "").toLowerCase();
                    if (s === "active" || s === "paused" || s === "completed") acc[s] = (acc[s] || 0) + 1;
                    else acc.other = (acc.other || 0) + 1;
                    return acc;
                  }, {});
                  const chips: Array<{ key: typeof smartleadPickerStatus; label: string; count: number }> = [
                    { key: "all", label: "All", count: smartleadPickerCampaigns.length },
                    { key: "active", label: "Active", count: counts.active || 0 },
                    { key: "paused", label: "Paused", count: counts.paused || 0 },
                    { key: "completed", label: "Completed", count: counts.completed || 0 },
                  ];
                  if (counts.other) chips.push({ key: "other", label: "Other", count: counts.other });
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {chips.map((chip) => {
                        const active = smartleadPickerStatus === chip.key;
                        const cls = active
                          ? (chip.key === "active" ? "bg-emerald-600 text-white border-emerald-600"
                            : chip.key === "paused" ? "bg-amber-500 text-white border-amber-500"
                            : chip.key === "completed" ? "bg-slate-700 text-white border-slate-700"
                            : "bg-[#8B2E3A] text-white border-[#8B2E3A]")
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50";
                        return (
                          <button
                            key={chip.key}
                            type="button"
                            onClick={() => setSmartleadPickerStatus(chip.key)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-full border transition-colors ${cls}`}
                          >
                            {chip.label} <span className="opacity-70">· {chip.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
              {!smartleadPickerLoading && !smartleadPickerError && smartleadPickerCampaigns.length > 0 && (() => {
                const q = smartleadPickerQuery.trim().toLowerCase();
                const matchesStatus = (c: { status: string }) => {
                  if (smartleadPickerStatus === "all") return true;
                  const s = (c.status || "").toLowerCase();
                  if (smartleadPickerStatus === "other") return s !== "active" && s !== "paused" && s !== "completed";
                  return s === smartleadPickerStatus;
                };
                const filteredIds = smartleadPickerCampaigns
                  .filter(matchesStatus)
                  .filter((c) => !q || c.name?.toLowerCase().includes(q) || String(c.id).includes(q))
                  .map((c) => String(c.id));
                const visibleCount = filteredIds.length;
                const visibleSelectedCount = filteredIds.filter((id) => selectedSmartleadIds.has(id)).length;
                const allVisibleSelected = visibleCount > 0 && visibleSelectedCount === visibleCount;
                return (
                  <div className="px-5 py-2 border-b border-slate-100 flex items-center justify-between gap-3 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={() => {
                          const next = new Set(selectedSmartleadIds);
                          if (allVisibleSelected) for (const id of filteredIds) next.delete(id);
                          else for (const id of filteredIds) next.add(id);
                          setSmartleadSelection(Array.from(next));
                        }}
                        className="h-3.5 w-3.5 accent-[var(--select)]"
                      />
                      <span className="font-semibold text-slate-700">
                        {allVisibleSelected ? "Deselect all" : "Select all"}
                        {q ? ` (${visibleCount} shown)` : ` (${visibleCount})`}
                      </span>
                    </label>
                    {selectedSmartleadIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSmartleadSelection([])}
                        className="text-slate-500 hover:text-red-600 font-medium"
                      >
                        Clear ({selectedSmartleadIds.size})
                      </button>
                    )}
                  </div>
                );
              })()}
              <div className="flex-1 overflow-y-auto">
                {smartleadPickerLoading && (
                  <div className="px-5 py-10 text-sm text-slate-400 text-center">Loading campaigns…</div>
                )}
                {!smartleadPickerLoading && smartleadPickerError && (
                  <div className="px-5 py-6 text-sm text-amber-700 bg-amber-50 m-4 rounded-lg">
                    {smartleadPickerError}
                    {smartleadPickerError.toLowerCase().includes("smartlead_api_key") && (
                      <p className="mt-2 text-[11px] text-amber-700">Set <code className="px-1 py-0.5 bg-amber-100 rounded">SMARTLEAD_API_KEY</code> in <code className="px-1 py-0.5 bg-amber-100 rounded">.env.local</code> and restart the dev server.</p>
                    )}
                  </div>
                )}
                {(instantlyRows.length > 0 || instantlyLoading || instantlyError) && (() => {
                  const q = smartleadPickerQuery.trim().toLowerCase();
                  const rows = instantlyRows.filter((r) => !q || `${r.name} ${r.externalId}`.toLowerCase().includes(q));
                  return (
                    <>
                      <div className="px-5 py-2 bg-slate-50/70 border-y border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Running on Instantly
                      </div>
                      {instantlyLoading && <p className="px-5 py-3 text-[12px] text-slate-400">Loading from Instantly…</p>}
                      {instantlyError && <p className="px-5 py-3 text-[12px] text-amber-700 bg-amber-50">{instantlyError}</p>}
                      {!instantlyLoading && !instantlyError && rows.length === 0 && (
                        <p className="px-5 py-3 text-[12px] text-slate-400">No matches on Instantly.</p>
                      )}
                      <ul className="divide-y divide-slate-100">
                        {rows.map((r) => {
                          const here = r.linkedTo?.projectId === id;
                          const st = (r.status || "").toLowerCase();
                          const statusCls =
                            st === "active" ? "bg-emerald-50 text-emerald-700" :
                            st === "paused" ? "bg-amber-50 text-amber-700" :
                            st === "completed" ? "bg-slate-100 text-slate-600" :
                            "bg-slate-50 text-slate-500";
                          return (
                            <li key={r.externalId} className="px-5 py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 truncate">{r.name || r.externalId}</p>
                                <p className="text-[10px] text-slate-400 font-mono truncate">{r.externalId}</p>
                                {r.linked && !here && (
                                  <p className="text-[10px] text-slate-500 mt-0.5">already on {r.linkedTo?.client || "another client"}</p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${statusCls}`}>{r.status}</span>
                                {here ? (
                                  <span className="text-[10px] font-semibold text-emerald-700">Added ✓</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void adoptInstantly(r.externalId)}
                                    disabled={adopting === r.externalId}
                                    className="text-[10px] font-semibold text-[#8B2E3A] hover:underline disabled:text-slate-400"
                                  >
                                    {adopting === r.externalId ? "Adding…" : r.linked ? "Move here" : "+ Add"}
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  );
                })()}
                {!smartleadPickerLoading && !smartleadPickerError && (() => {
                  const q = smartleadPickerQuery.trim().toLowerCase();
                  const filtered = smartleadPickerCampaigns
                    .filter((c) => {
                      if (smartleadPickerStatus === "all") return true;
                      const s = (c.status || "").toLowerCase();
                      if (smartleadPickerStatus === "other") return s !== "active" && s !== "paused" && s !== "completed";
                      return s === smartleadPickerStatus;
                    })
                    .filter((c) => {
                      if (!q) return true;
                      return c.name?.toLowerCase().includes(q) || String(c.id).includes(q);
                    });
                  if (filtered.length === 0) {
                    return <div className="px-5 py-10 text-sm text-slate-400 text-center">{smartleadPickerCampaigns.length === 0 ? "No campaigns in this workspace yet." : "No matches"}</div>;
                  }
                  return (
                    <ul className="divide-y divide-slate-100">
                      {filtered.map((c) => {
                        const idStr = String(c.id);
                        const checked = selectedSmartleadIds.has(idStr);
                        const status = (c.status || "").toLowerCase();
                        const statusCls =
                          status === "active" ? "bg-emerald-50 text-emerald-700" :
                          status === "paused" ? "bg-amber-50 text-amber-700" :
                          status === "completed" ? "bg-slate-100 text-slate-600" :
                          "bg-slate-50 text-slate-500";
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => toggleSmartleadId(idStr)}
                              className={`w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 ${checked ? "bg-violet-50/40" : ""}`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 truncate">{c.name || `Campaign ${c.id}`}</p>
                                <p className="text-[10px] text-slate-400 font-mono">#{c.id}</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${statusCls}`}>{c.status || "unknown"}</span>
                                <span className={`text-[10px] font-semibold ${checked ? "text-[var(--select)]" : "text-slate-400"}`}>
                                  {checked ? "Selected ✓" : "+ Add"}
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()}
              </div>
              <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between">
                <p className="text-[11px] text-slate-500">{selectedSmartleadIds.size} selected</p>
                <button
                  onClick={() => setSmartleadPickerOpen(false)}
                  className="px-3 py-1.5 bg-[#8B2E3A] hover:bg-[#70232E] text-white text-xs font-semibold rounded-lg"
                >
                  Done
                </button>
              </div>
            </div>
          </>
        )}

        {project && (DEFERRED_PANEL_TABS as readonly string[]).includes(activeTab) && !mountedTabs.has(activeTab) && (
          <TabSkeleton />
        )}

        {project && mountedTabs.has("meetings") && (
        <div style={{ display: activeTab === "meetings" ? undefined : "none" }}>
        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-baseline gap-3 flex-wrap">
              <h2 className="text-base font-semibold text-slate-800">Meeting Details</h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="border border-slate-200 rounded-lg px-3 py-1.5 bg-white">
                <MultiMonthSelect selected={monthFilters} onChange={setMonthFilters} size="sm" align="right" />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]"
              >
                <option value="all">All Statuses</option>
                {(isClevertap ? CLEVERTAP_PIPELINE_STATUSES : isLocate365 ? LOCATE365_PIPELINE_STATUSES : isThyLeads ? THYLEADS_PIPELINE_STATUSES : isWise ? WISE_PIPELINE_STATUSES : (["pipeline", "scheduled", "done"] as MeetingStatus[])).map((s) => (
                  <option key={s} value={s}>{MEETING_STATUS_LABELS[s]}</option>
                ))}
              </select>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                <input
                  type="text"
                  placeholder="Search..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-40 pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]"
                />
              </div>
              <button onClick={exportMeetings} className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium rounded-lg transition-colors">
                <Download size={14} /> Export CSV
              </button>
              {canEdit && !showDetailForm && (
                <button onClick={() => { resetDetailForm(); setShowDetailForm(true); }} className="flex items-center gap-1.5 px-3 py-1.5 bg-[#8B2E3A] hover:bg-[#70232E] text-white text-sm font-medium rounded-lg transition-colors">
                  <Plus size={14} /> Add
                </button>
              )}
            </div>
          </div>

          {(() => {
            const target = project ? targetForMonths(project, monthFilters, new Date().getFullYear()) : 0;
            const achievedStatus = achievedStatusFor(clientName, id);
            const achievedCount = achievedStatus === "signupCompleted" ? monthCounts.signupCompleted : monthCounts.done;
            const remaining = Math.max(0, target - achievedCount);
            const targetPct = target > 0 ? Math.min(100, Math.round((achievedCount / target) * 100)) : 0;
            const targetSub = target === 0
              ? "No target set"
              : remaining === 0
                ? "Target hit"
                : `${targetPct}% of ${target}`;
            const doneSub = achievedStatus === "done" ? targetSub : "Meeting done";
            if (isLocate365) {
              return (
                <PipelineStepper
                  stages={[
                    { status: "accountsReached", label: "Accounts reached (campaign emails)", short: "Accounts ·✉", value: monthCounts.accountsReached },
                    { status: "prospectsReached", label: "Prospects reached (calls)", short: "Prospects ·☎", value: monthCounts.prospectsReached },
                    { status: "interested", label: "Interested / Follow-up", short: "Interested", value: monthCounts.interested },
                    { status: "notInterested", label: "Not Interested", short: "Not Int.", value: monthCounts.notInterested },
                    { status: "disqualified", label: MEETING_STATUS_LABELS.disqualified, short: "DQ", value: monthCounts.disqualified },
                    { status: "scheduled", label: "Meeting Scheduled", short: "Mtg Set", value: monthCounts.scheduled },
                    { status: "done", label: "Meeting Happened", short: "Mtg Done", value: monthCounts.done },
                  ]}
                  activeStatus={statusFilter}
                  onSelect={(s) => setStatusFilter(s)}
                  total={monthCounts.total}
                  totalSub={(monthFilters.length ? monthFilters.join(", ") : "All months")}
                />
              );
            }
            if (isThyLeads) {
              return (
                <PipelineStepper
                  stages={[
                    { status: "pipeline", label: MEETING_STATUS_LABELS.pipeline, short: "Pipeline", value: monthCounts.pipeline },
                    { status: "scheduled", label: MEETING_STATUS_LABELS.scheduled, short: "Scheduled", value: monthCounts.scheduled },
                    { status: "done", label: MEETING_STATUS_LABELS.done, short: "Happened", value: monthCounts.done },
                    { status: "opportunity", label: MEETING_STATUS_LABELS.opportunity, short: "Opp.", value: monthCounts.opportunity },
                    { status: "contractSent", label: MEETING_STATUS_LABELS.contractSent, short: "Contract", value: monthCounts.contractSent },
                    { status: "dealWon", label: MEETING_STATUS_LABELS.dealWon, short: "Won", value: monthCounts.dealWon },
                  ]}
                  branch={{ status: "meetingNurture", label: MEETING_STATUS_LABELS.meetingNurture, short: "Nurture", value: monthCounts.meetingNurture }}
                  lost={[
                    { status: "dealLost", label: MEETING_STATUS_LABELS.dealLost, short: "Lost", value: monthCounts.dealLost },
                    { status: "notInterested", label: MEETING_STATUS_LABELS.notInterested, short: "Not Int.", value: monthCounts.notInterested },
                    { status: "noShow", label: MEETING_STATUS_LABELS.noShow, short: "No Show", value: monthCounts.noShow },
                    { status: "disqualified", label: MEETING_STATUS_LABELS.disqualified, short: "DQ", value: monthCounts.disqualified },
                  ]}
                  activeStatus={statusFilter}
                  onSelect={(s) => setStatusFilter(s)}
                  total={monthCounts.total}
                  totalSub={(monthFilters.length ? monthFilters.join(", ") : "All months")}
                />
              );
            }
            if (isClevertap) {
              return (
                <PipelineFunnel
                  stages={[
                    { status: "pipeline", label: MEETING_STATUS_LABELS.pipeline, value: monthCounts.pipeline, sub: "Being qualified" },
                    { status: "done", label: "Meeting Happened", value: monthCounts.done, sub: "Meeting done" },
                    { status: "demoLinkShared", label: "Demo Link Shared", value: monthCounts.demoLinkShared, sub: "Demo sent" },
                    { status: "signupInitiated", label: "Signup Initiated", value: monthCounts.signupInitiated, sub: "Started signup" },
                    { status: "signupCompleted", label: "Signup Done", value: monthCounts.signupCompleted, sub: targetSub },
                  ]}
                  dropoffs={[
                    { status: "notInterested", label: "Not Interested", value: monthCounts.notInterested, sub: "Account dropped" },
                    { status: "noShow", label: "No Show", value: monthCounts.noShow, sub: "Did not show" },
                    { status: "disqualified", label: MEETING_STATUS_LABELS.disqualified, value: monthCounts.disqualified, sub: "Not a fit" },
                  ]}
                  activeStatus={statusFilter}
                  onSelect={(s) => setStatusFilter(s)}
                  total={monthCounts.total}
                  totalSub={(monthFilters.length ? monthFilters.join(", ") : "All months")}
                />
              );
            }
            if (isWise) {
              return (
                <PipelineFunnel
                  stages={[
                    { status: "pipeline", label: MEETING_STATUS_LABELS.pipeline, value: monthCounts.pipeline, sub: "Being qualified" },
                    { status: "scheduled", label: MEETING_STATUS_LABELS.scheduled, value: monthCounts.scheduled, sub: "Upcoming" },
                    { status: "done", label: MEETING_STATUS_LABELS.done, value: monthCounts.done, sub: doneSub },
                    { status: "signupInitiated", label: "Signup Initiated", value: monthCounts.signupInitiated, sub: "Started signup" },
                    { status: "signupCompleted", label: "Signup Completed", value: monthCounts.signupCompleted, sub: targetSub },
                    { status: "firstTransactionDone", label: "First Txn Done", value: monthCounts.firstTransactionDone, sub: "Activated" },
                  ]}
                  activeStatus={statusFilter}
                  onSelect={(s) => setStatusFilter(s)}
                  total={monthCounts.total}
                  totalSub={(monthFilters.length ? monthFilters.join(", ") : "All months")}
                />
              );
            }
            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                <MeetingFilterCard
                  label="Total"
                  value={monthCounts.total}
                  sub={(monthFilters.length ? monthFilters.join(", ") : "All months")}
                  dot="slate"
                  active={statusFilter === "all"}
                  onClick={() => setStatusFilter("all")}
                />
                <MeetingFilterCard
                  label={MEETING_STATUS_LABELS.pipeline}
                  value={monthCounts.pipeline}
                  sub="Being qualified"
                  dot="amber"
                  active={statusFilter === "pipeline"}
                  onClick={() => setStatusFilter(statusFilter === "pipeline" ? "all" : "pipeline")}
                />
                <MeetingFilterCard
                  label={MEETING_STATUS_LABELS.scheduled}
                  value={monthCounts.scheduled}
                  sub="Upcoming"
                  dot="blue"
                  active={statusFilter === "scheduled"}
                  onClick={() => setStatusFilter(statusFilter === "scheduled" ? "all" : "scheduled")}
                />
                <MeetingFilterCard
                  label={MEETING_STATUS_LABELS.done}
                  value={monthCounts.done}
                  sub={doneSub}
                  dot="emerald"
                  active={statusFilter === "done"}
                  onClick={() => setStatusFilter(statusFilter === "done" ? "all" : "done")}
                />
              </div>
            );
          })()}

          {showDetailForm && canEdit && (
            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-5 mb-3 space-y-3">
              <p className="text-sm font-semibold text-slate-700">{editingDetailId ? "Edit Record" : "New Record"}</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <select value={detailForm.month} onChange={(e) => setDetailForm({ ...detailForm, month: e.target.value })} className={inputClass}>
                  <option value="">Select Month</option>
                  {MONTH_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <select value={detailForm.year} onChange={(e) => setDetailForm({ ...detailForm, year: e.target.value })} className={inputClass}>
                  <option value="">Select Year</option>
                  {(() => {
                    const current = new Date().getFullYear();
                    const years = new Set<number>([current - 1, current, current + 1]);
                    records.forEach((r) => years.add(r.year));
                    return Array.from(years).sort((a, b) => b - a).map((y) => <option key={y} value={String(y)}>{y}</option>);
                  })()}
                </select>
                <select value={detailForm.geo} onChange={(e) => setDetailForm({ ...detailForm, geo: e.target.value })} className={inputClass}>
                  {GEO_OPTIONS.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
                {isEnterpriseWorkspace ? (
                  <select
                    value={detailForm.assignedAe}
                    onChange={(e) => setDetailForm({ ...detailForm, assignedAe: e.target.value })}
                    disabled={!canAssignMeeting}
                    title={canAssignMeeting ? "Who is taking this meeting" : "Only an SDR or the workspace admin can assign a meeting"}
                    className={inputClass}
                  >
                    <option value="">Unassigned</option>
                    {companyAes.map((a) => (
                      <option key={a.email} value={a.email}>{a.name}{a.region ? ` · ${a.region}` : ""}</option>
                    ))}
                  </select>
                ) : (
                <select value={detailForm.salesRep} onChange={(e) => setDetailForm({ ...detailForm, salesRep: e.target.value })} className={inputClass}>
                  <option value="">Select Harvin Rep</option>
                  {team.slice().sort((a, b) => a.name.localeCompare(b.name)).map((m) => <option key={m.email} value={m.name}>{m.name}{m.name === ownerName ? " (owner)" : ""}</option>)}
                  {detailForm.salesRep && !team.some((m) => m.name === detailForm.salesRep) && (
                    <option value={detailForm.salesRep}>{detailForm.salesRep} (legacy)</option>
                  )}
                </select>
                )}
                {isPazo && (
                  <input placeholder="Pazo Rep" value={detailForm.accountManager} onChange={(e) => setDetailForm({ ...detailForm, accountManager: e.target.value })} className={inputClass} />
                )}
                {isZaggle && (
                  <input placeholder="Headquarter / Region" value={detailForm.headquarter} onChange={(e) => setDetailForm({ ...detailForm, headquarter: e.target.value })} className={inputClass} />
                )}
                {!isClevertap && <input type="date" value={detailForm.meetingDate} onChange={(e) => setDetailForm({ ...detailForm, meetingDate: e.target.value })} className={inputClass} />}
                {!isClevertap && <input type="time" value={detailForm.meetingTime} onChange={(e) => setDetailForm({ ...detailForm, meetingTime: e.target.value })} className={inputClass} />}
                <select value={detailForm.meetingStatus} onChange={(e) => setDetailForm({ ...detailForm, meetingStatus: e.target.value as MeetingStatus })} className={inputClass}>
                  {(isClevertap ? CLEVERTAP_PIPELINE_STATUSES : isLocate365 ? LOCATE365_PIPELINE_STATUSES : isThyLeads ? THYLEADS_PIPELINE_STATUSES : isWise ? WISE_PIPELINE_STATUSES : (["scheduled", "done", "pipeline", "notInterested", "noShow", "disqualified"] as MeetingStatus[])).map((s) => (
                    <option key={s} value={s}>{MEETING_STATUS_LABELS[s]}</option>
                  ))}
                </select>
                <select value={detailForm.outreachStatus} onChange={(e) => setDetailForm({ ...detailForm, outreachStatus: e.target.value as OutreachStatus })} className={inputClass}>
                  {OUTREACH_STATUSES.map((s) => (
                    <option key={s} value={s}>{OUTREACH_STATUS_LABELS[s]}</option>
                  ))}
                </select>
                {!isClevertap && <input placeholder="Meeting Link" value={detailForm.meetingLink} onChange={(e) => setDetailForm({ ...detailForm, meetingLink: e.target.value })} className={inputClass} />}
                <input placeholder="Company Name" value={detailForm.companyName} onChange={(e) => setDetailForm({ ...detailForm, companyName: e.target.value })} className={inputClass} />
                <input placeholder="Contact Name" value={detailForm.contactName} onChange={(e) => setDetailForm({ ...detailForm, contactName: e.target.value })} className={inputClass} />
                <input placeholder="Contact Title" value={detailForm.contactTitle} onChange={(e) => setDetailForm({ ...detailForm, contactTitle: e.target.value })} className={inputClass} />
                <input placeholder="Contact Email" value={detailForm.contactEmail} onChange={(e) => setDetailForm({ ...detailForm, contactEmail: e.target.value })} className={inputClass} />
                <input placeholder="Contact Number" value={detailForm.contactNumber} onChange={(e) => setDetailForm({ ...detailForm, contactNumber: e.target.value })} className={inputClass} />
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={handleSaveDetail} className="flex items-center gap-1.5 px-4 py-2 bg-[#8B2E3A] hover:bg-[#70232E] text-white text-sm font-medium rounded-lg transition-colors"><Check size={14} /> {editingDetailId ? "Update" : "Save"}</button>
                <button onClick={resetDetailForm} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition-colors">Cancel</button>
              </div>
            </div>
          )}

          {(() => {
            const renderRows = (rows: ClientDetail[], emptyText: string) => (
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} id={`meeting-row-${r.id}`} className={`hover:bg-slate-50/80 transition-colors group ${highlightMeetingId === r.id ? "ring-2 ring-inset ring-[#8B2E3A] bg-[#FAEFF1]/60" : selectedMeetings.has(r.id) ? "bg-[var(--select-soft)]" : ""}`}>
                    {isSuperadmin && (
                      <td className="px-2 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedMeetings.has(r.id)}
                          onChange={() => toggleMeetingSelected(r.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#8B2E3A] focus:ring-[#8B2E3A]/30 cursor-pointer accent-[var(--select)]"
                          title="Select meeting"
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 overflow-hidden">
                      {(() => {
                        const mKey = meetingAccountKey({ email: r.contactEmail || "", companyName: r.companyName || "" });
                        const projectDomain = acctByMeeting[mKey] || "";
                        const dbDomain = projectDomain ? "" : dbAcctByMeeting[mKey] || "";
                        const acctDomain = projectDomain || dbDomain;
                        const hasDetail = !!acctDomain;
                        const href = dbDomain
                          ? `/client/${id}/accounts/${encodeURIComponent(dbDomain)}?db=1&name=${encodeURIComponent(r.companyName || "")}`
                          : `/client/${id}/accounts/${encodeURIComponent(acctDomain)}`;
                        return (
                          <div className="flex items-center gap-2 min-w-0">
                            <CompanyAvatar domain={acctDomain} company={r.companyName} size={22} />
                            <div className="min-w-0">
                              {hasDetail ? (
                                <button onClick={() => router.push(href)} className="text-[#8B2E3A] hover:text-indigo-800 hover:underline font-semibold transition-colors text-left truncate block max-w-full" title={dbDomain ? `Open ${r.companyName || dbDomain} (from the Harvin database)` : `Open ${r.companyName || acctDomain} account`}>
                                  {r.companyName || acctDomain}
                                </button>
                              ) : (
                                <span
                                  className="font-medium text-slate-900 truncate block"
                                  title={`No account in this project matches ${r.companyName || "this meeting"}${r.contactEmail ? ` or ${r.contactEmail}` : ""} — add it under Data Building to link them`}
                                >
                                  {r.companyName || "—"}
                                </span>
                              )}
                              {(() => {
                                const oc = (r as { orgOutcome?: string }).orgOutcome || "";
                                return oc ? <span className={`mt-0.5 inline-flex items-center text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${outcomePillClass(oc)}`} title="Client outcome set by the organization's team member">{ORG_OUTCOME_LABEL[oc]}</span> : null;
                              })()}
                            </div>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-slate-700 overflow-hidden truncate">{r.month}</td>
                    {!isClevertap && <td className="px-4 py-3 text-slate-700 tabular-nums overflow-hidden truncate">{r.meetingDate}</td>}
                    {!isClevertap && <td className="px-4 py-3 text-slate-700 tabular-nums overflow-hidden truncate">{r.meetingTime}</td>}
                    <td className="px-4 py-3 overflow-hidden"><span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700 truncate">{r.geo}</span></td>
                    {isZaggle && <td className="px-4 py-3 text-slate-700 overflow-hidden truncate">{r.headquarter || "—"}</td>}
                    {isEnterpriseWorkspace ? (() => {
                      const assignee = (r as { assignedAe?: string }).assignedAe || "";
                      const assignedName = (r as { assignedAeName?: string }).assignedAeName
                        || companyAes.find((a) => a.email === assignee)?.name || assignee;
                      const setAssignee = (email: string) => {
                        updateDetail(id, r.id, {
                          assignedAe: email,
                          assignedAeName: email ? (companyAes.find((a) => a.email === email)?.name || "") : "",
                        } as Partial<ClientDetail>);
                      };
                      return (
                        <td className="px-4 py-3 overflow-hidden" onClick={(e) => e.stopPropagation()}>
                          {!canAssignMeeting ? (
                            <span className="text-slate-700 truncate">{assignedName || <span className="text-slate-400 italic">Unassigned</span>}</span>
                          ) : assignee ? (
                            <div className="inline-flex items-center gap-1">
                              <span className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#8B2E3A]/8 border border-[#8B2E3A]/20 text-[#8B2E3A] text-[12px] font-semibold max-w-[150px]">
                                <span className="w-5 h-5 rounded-full bg-[#8B2E3A] text-white flex items-center justify-center text-[9px] font-bold shrink-0">{(assignedName || "?").charAt(0).toUpperCase()}</span>
                                <span className="truncate">{assignedName}</span>
                              </span>
                              <div className="relative w-6 h-6 shrink-0">
                                <select
                                  value={assignee}
                                  onChange={(e) => setAssignee(e.target.value)}
                                  title="Reassign or unassign"
                                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                >
                                  <option value={assignee}>Keep {assignedName}</option>
                                  <option value="">Unassign</option>
                                  {companyAes.filter((a) => a.email !== assignee).map((a) => (
                                    <option key={a.email} value={a.email}>Move to {a.name}</option>
                                  ))}
                                </select>
                                <span className="absolute inset-0 flex items-center justify-center rounded-md text-slate-400 pointer-events-none"><ChevronDown size={13} /></span>
                              </div>
                            </div>
                          ) : (
                            <div className="relative inline-block">
                              <select
                                value=""
                                onChange={(e) => { if (e.target.value) setAssignee(e.target.value); }}
                                title={companyAes.length === 0 ? "No account executives yet — add one from Team" : "Assign this meeting"}
                                className="appearance-none pl-6 pr-7 py-1 text-[11.5px] font-semibold bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-300 text-amber-700 rounded-full cursor-pointer focus:outline-none transition-colors"
                              >
                                <option value="">Assign</option>
                                {companyAes.map((a) => (
                                  <option key={a.email} value={a.email}>{a.name}{a.region ? ` · ${a.region}` : ""}</option>
                                ))}
                              </select>
                              <Plus size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-amber-600 pointer-events-none" />
                              <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-amber-500 pointer-events-none" />
                            </div>
                          )}
                        </td>
                      );
                    })() : (
                      <td className="px-4 py-3 text-slate-700 overflow-hidden truncate">{r.salesRep}</td>
                    )}
                    {isPazo && <td className="px-4 py-3 text-slate-700 overflow-hidden truncate">{r.accountManager || "—"}</td>}
                    <td className="px-4 py-3 overflow-hidden">
                      <div className="flex items-center justify-center">
                        {canEdit ? (
                          <select
                            value={r.outreachStatus ?? "email"}
                            onChange={(e) => updateDetail(id, r.id, { outreachStatus: e.target.value as OutreachStatus })}
                            className={`px-2 py-0.5 rounded-md text-xs font-medium border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/30 appearance-none pr-5 bg-[length:8px_8px] bg-no-repeat bg-[right_0.4rem_center] ${OUTREACH_BADGE_CLASS[r.outreachStatus ?? "email"]}`}
                            style={{ backgroundImage: "url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")" }}
                            title="Update source"
                          >
                            {OUTREACH_STATUSES.map((s) => (
                              <option key={s} value={s}>{OUTREACH_STATUS_LABELS[s]}</option>
                            ))}
                          </select>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${OUTREACH_BADGE_CLASS[r.outreachStatus ?? "email"]}`}>
                            {OUTREACH_STATUS_LABELS[r.outreachStatus ?? "email"]}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 overflow-hidden">
                      <div className="flex items-center justify-center gap-1.5">
                        {canEdit ? (
                          <select
                            value={r.meetingStatus}
                            onChange={(e) => {
                              const v = e.target.value as MeetingStatus;
                              updateDetail(id, r.id, { meetingStatus: v });
                              if (v === "opportunity" && isThyLeads) {
                                setAmountPrompt({ id: r.id, company: r.companyName });
                                setAmountInput(r.contractAmount ? String(r.contractAmount) : "");
                              }
                            }}
                            className={`px-2 py-0.5 rounded-md text-xs font-medium border-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/30 appearance-none pr-5 bg-[length:8px_8px] bg-no-repeat bg-[right_0.4rem_center] ${STATUS_BADGE_CLASS[r.meetingStatus]}`}
                            style={{ backgroundImage: "url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")" }}
                            title="Update meeting status"
                          >
                            {(isClevertap ? CLEVERTAP_PIPELINE_STATUSES : isLocate365 ? LOCATE365_PIPELINE_STATUSES : isThyLeads ? THYLEADS_PIPELINE_STATUSES : isWise ? WISE_PIPELINE_STATUSES : (["scheduled", "done", "pipeline", "notInterested", "noShow", "disqualified"] as MeetingStatus[])).map((s) => (
                              <option key={s} value={s}>{MEETING_STATUS_LABELS[s]}</option>
                            ))}
                          </select>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${STATUS_BADGE_CLASS[r.meetingStatus]}`}>
                            {MEETING_STATUS_LABELS[r.meetingStatus]}
                          </span>
                        )}
                        {clientRemarks[r.meetingId]?.remark && (
                          <span className="w-2 h-2 rounded-full bg-[#8B2E3A] shrink-0" title="Has client remark" />
                        )}
                      </div>
                    </td>
                    {!isClevertap && (
                      <td className="px-4 py-3 overflow-hidden">
                        {r.meetingLink ? <a href={r.meetingLink} target="_blank" rel="noopener noreferrer" className="text-[#8B2E3A] hover:text-indigo-800 text-xs font-medium">Join</a> : <span className="text-slate-300">—</span>}
                      </td>
                    )}
                    <td className="px-4 py-3 font-medium text-slate-900 overflow-hidden truncate">{r.contactName}</td>
                    <td className="px-4 py-3 text-slate-500 overflow-hidden truncate">{r.contactTitle}</td>
                    <td className="px-4 py-3 overflow-hidden truncate"><a href={`mailto:${r.contactEmail}`} className="text-[#8B2E3A] hover:text-indigo-800">{r.contactEmail}</a></td>
                    <td className="px-4 py-3 text-slate-700 tabular-nums overflow-hidden">
                      <span className="inline-flex items-center gap-1.5 group/dial">
                        <span className="truncate">{r.contactNumber || "—"}</span>
                        {r.contactNumber && canEdit && (
                          <MeetingCallButton
                            number={r.contactNumber}
                            name={r.contactName}
                            actorEmail={user?.email || ""}
                          />
                        )}
                      </span>
                    </td>
                    {isThyLeads && (
                      <td className="px-4 py-3 overflow-hidden truncate tabular-nums">
                        {r.contractAmount ? (
                          canEdit ? (
                            <button onClick={() => { setAmountPrompt({ id: r.id, company: r.companyName }); setAmountInput(String(r.contractAmount)); }} className="font-semibold text-slate-900 hover:text-[#8B2E3A] hover:underline">{formatAmount(r.contractAmount)}</button>
                          ) : <span className="font-semibold text-slate-900">{formatAmount(r.contractAmount)}</span>
                        ) : (
                          canEdit && (r.meetingStatus === "opportunity" || r.meetingStatus === "contractSent" || r.meetingStatus === "dealWon")
                            ? <button onClick={() => { setAmountPrompt({ id: r.id, company: r.companyName }); setAmountInput(""); }} className="text-[11px] font-semibold text-[#8B2E3A] hover:underline">+ Add</button>
                            : <span className="text-slate-300">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 overflow-hidden">
                      <NoteTrigger
                        value={r.meetingFollowup || ""}
                        at={r.meetingFollowupAt}
                        by={r.meetingFollowupBy}
                        kind={r.meetingFollowupKind === "call" ? "call" : "meeting"}
                        canEdit={canEdit}
                        emptyTitle="Add a follow-up note"
                        onOpen={() => setFollowupFor({ id: r.id, company: r.companyName, value: r.meetingFollowup || "", kind: r.meetingFollowupKind === "call" ? "call" : "meeting" })}
                      />
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => startEditDetail(r)} className="p-1.5 rounded-md text-slate-400 hover:text-[#8B2E3A] hover:bg-[#FAEFF1] transition-colors"><Pencil size={14} /></button>
                          {isAdmin && <ConfirmDelete onConfirm={() => handleDeleteDetail(r)} />}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={contactCols.length + (canEdit ? 1 : 0) + (isSuperadmin ? 1 : 0)} className="px-4 py-12 text-center text-slate-400">{emptyText}</td></tr>
                )}
              </tbody>
            );

            const renderTableCard = (rows: ClientDetail[], emptyText: string) => (
              <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden h-full">
                <div className="overflow-auto max-h-[70vh]">
                  <table className="w-full text-sm text-center" style={{ tableLayout: "fixed", minWidth: contactResize.widths.reduce((a, b) => a + b, 0) + (canEdit ? 80 : 0) + (isSuperadmin ? 44 : 0) }}>
                    <colgroup>
                      {isSuperadmin && <col style={{ width: 44 }} />}
                      {contactResize.widths.map((w, i) => <col key={i} style={{ width: w }} />)}
                      {canEdit && <col style={{ width: 80 }} />}
                    </colgroup>
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 uppercase tracking-wider">
                        {isSuperadmin && (
                          <th className="px-2 py-3 bg-slate-50 text-center">
                            <input
                              type="checkbox"
                              checked={rows.length > 0 && rows.every((r) => selectedMeetings.has(r.id))}
                              onChange={() => toggleSelectAll(rows)}
                              className="w-4 h-4 rounded border-slate-300 cursor-pointer accent-[var(--select)]"
                              title="Select all"
                            />
                          </th>
                        )}
                        {contactCols.map((col, i) => (
                          <th key={i} title={col.label} className="relative px-4 py-3 font-semibold overflow-hidden text-ellipsis whitespace-nowrap bg-slate-50 text-center">
                            {contactResize.widths[i] < col.bp ? col.short : col.label}
                            <div onMouseDown={(e) => contactResize.onMouseDown(i, e)} className="absolute right-0 top-2 bottom-2 w-0.75 cursor-col-resize rounded-full bg-slate-200 hover:bg-[#70232E] active:bg-[#8B2E3A] transition-colors" />
                          </th>
                        ))}
                        {canEdit && <th className="px-4 py-3 w-20"></th>}
                      </tr>
                    </thead>
                    {renderRows(rows, emptyText)}
                  </table>
                </div>
              </div>
            );

            return (
              <div className="relative">
                {isSuperadmin && selectedMeetings.size > 0 && (
                  <div className="absolute -top-10 left-0 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#8B2E3A] text-white shadow-md">
                    <span className="text-[12px] font-semibold tabular-nums">{selectedMeetings.size} selected</span>
                    <button
                      type="button"
                      onClick={handleBulkDeleteMeetings}
                      disabled={bulkDeleting}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-[12px] font-semibold disabled:opacity-50 transition-colors"
                    >
                      {bulkDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMeetings(new Set())}
                      className="text-[12px] font-medium text-white/80 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setTableFlipped((v) => !v)}
                  className="absolute -top-9 right-0 z-30 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-600 hover:text-[#8B2E3A] hover:border-[#8B2E3A]/40 shadow-sm transition-colors"
                  title={tableFlipped ? "Show all meetings" : "Show Not Interested / No Show drop-offs"}
                >
                  <RefreshCw size={12} /> {tableFlipped ? "All meetings" : `Drop-offs (${dropoffFiltered.length})`}
                </button>
                <div key={tableFlipped ? "dropoff" : "main"}>
                  {tableFlipped
                    ? renderTableCard(dropoffFiltered, "No Not Interested / No Show meetings yet")
                    : renderTableCard(filtered, search ? "No results" : "No records yet")}
                </div>
              </div>
            );
          })()}
        </section>
        </div>
        )}

        {project && mountedTabs.has("campaigns") && (
          <div style={{ display: activeTab === "campaigns" ? undefined : "none" }} className="space-y-4">
            <MemoCampaignDetails
              projectId={project.id}
              clientName={clientName}
              editCampaignId={pendingEditCampaignId}
              onConsumedEditId={consumeEditCampaignId}
              surfacedIds={project?.smartleadCampaignIds || []}
              onSurfacedIdsChange={(ids) => { void updateProject(project.id, { smartleadCampaignIds: ids }); }}
            />
          </div>
        )}

        {project && mountedTabs.has("lead-building") && (
          <div style={{ display: activeTab === "lead-building" ? undefined : "none" }} className="space-y-3">
            <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
              <button onClick={() => setLeadBuildingView("accounts")} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${leadBuildingView === "accounts" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-100"}`}>
                <Building2 size={14} /> Accounts
              </button>
              <button onClick={() => { setLeadsSubMounted(true); setLeadBuildingView("leads"); }} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${leadBuildingView === "leads" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-100"}`}>
                <Users size={14} /> Leads
              </button>
            </div>
            <div style={{ display: leadBuildingView === "accounts" ? undefined : "none" }}>
              <MemoLeadAccountsSection projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} onOpenLead={openLeadFromAccounts} isAdmin={isAdmin} readOnly={!canWriteThis} />
            </div>
            {leadsSubMounted && (
              <div style={{ display: leadBuildingView === "leads" ? undefined : "none" }}>
                <MemoClientLeads projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} focusLeadId={focusLeadId} onFocusConsumed={consumeFocusLead} isAdmin={isAdmin} canDnc={isPod} readOnly={!canWriteThis} />
              </div>
            )}
          </div>
        )}

        {project && isPod && mountedTabs.has("verified-accounts") && (
          <div style={{ display: activeTab === "verified-accounts" ? undefined : "none" }} className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
                <button onClick={() => setVerifiedDbView("accounts")} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${verifiedDbView === "accounts" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-100"}`}>
                  <Building2 size={14} /> Verified Accounts
                </button>
                <button onClick={() => setVerifiedDbView("leads")} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${verifiedDbView === "leads" ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-100"}`}>
                  <Users size={14} /> Verified Leads
                </button>
              </div>
              {isPod && (
                <PushToMasterButton projectId={project.id} actorEmail={user?.email || ""} kind={verifiedDbView === "leads" ? "leads" : "accounts"} />
              )}
            </div>
            <div style={{ display: verifiedDbView === "accounts" ? undefined : "none" }}>
              <MemoLeadAccountsSection projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} onOpenLead={openLeadFromAccounts} isAdmin={isAdmin} verifiedOnly hideStats readOnly={!canWriteThis} />
            </div>
            <div style={{ display: verifiedDbView === "leads" ? undefined : "none" }}>
              <MemoClientLeads projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} focusLeadId={null} onFocusConsumed={consumeFocusLead} verifiedOnly hideStats isAdmin={isAdmin} canDnc={isPod} readOnly={!canWriteThis} />
            </div>
          </div>
        )}

        {project && mountedTabs.has("watchlist") && (
          <div style={{ display: activeTab === "watchlist" ? undefined : "none" }}>
            <WatchlistSection projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} onOpenLead={openLeadFromAccounts} isAdmin={isAdmin} />
          </div>
        )}

        {project && mountedTabs.has("look-a-like") && (
          <div style={{ display: activeTab === "look-a-like" ? undefined : "none" }}>
            <LookalikeSection projectId={project.id} actorEmail={user?.email || ""} />
          </div>
        )}

        {project && mountedTabs.has("intelligence") && (
          <div style={{ display: activeTab === "intelligence" ? undefined : "none" }}>
            <MemoAccountIntelligence projectId={project.id} actorEmail={user?.email || ""} />
          </div>
        )}

        {project && mountedTabs.has("tech-scanner") && (
          <div style={{ display: activeTab === "tech-scanner" ? undefined : "none" }}>
            <TechScanner actorEmail={user?.email || ""} />
          </div>
        )}

        {project && mountedTabs.has("inbox") && (
          <div className="h-full" style={{ display: activeTab === "inbox" ? undefined : "none" }}>
            {isPod && inboxChannel === "linkedin" ? (
              <div className="h-full flex flex-col">
                <div className="flex items-center gap-2.5 px-3 py-2 border-b border-slate-200 bg-white shrink-0">
                  <ChannelToggle value={inboxChannel} onChange={setInboxChannel} size="sm" />
                  <span className="text-[11.5px] text-slate-400">LinkedIn conversations</span>
                </div>
                <div className="flex-1 min-h-0"><LinkedInInbox projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} /></div>
              </div>
            ) : (
              <div className="h-full flex flex-col">
                <div className="flex-1 min-h-0"><MemoClientInbox projectId={project.id} actorEmail={user?.email || ""} headerLeft={inboxHeaderLeft} /></div>
              </div>
            )}
          </div>
        )}

        {project && mountedTabs.has("templates") && (
          <div style={{ display: activeTab === "templates" ? undefined : "none" }}>
            <MemoClientTemplates projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} />
          </div>
        )}

        {project && mountedTabs.has("reports") && (
          <div style={{ display: activeTab === "reports" ? undefined : "none" }}>
            <MemoReportsOverview projectId={project.id} title={`${clientName} Report`} subtitle="Performance and insights for this client" clientName={clientName} logoUrl={project.logoUrl} websiteUrl={project.websiteUrl} />
          </div>
        )}

        {project && mountedTabs.has("dialer") && (
          <div style={{ display: activeTab === "dialer" ? undefined : "none" }}>
            <DialerWorkspace
              actorEmail={user?.email || ""}
              client={project?.clientName || ""}
            />
          </div>
        )}

        {project && mountedTabs.has("mailboxes") && (
          <div style={{ display: activeTab === "mailboxes" ? undefined : "none" }}>
            {isEnterpriseWorkspace
              ? <EnterpriseMailboxes actorEmail={user?.email || ""} />
              : <MemoClientMailboxes projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} />}
          </div>
        )}

        {project && isPod && mountedTabs.has("linkedin") && (
          <div style={{ display: activeTab === "linkedin" ? undefined : "none" }}>
            <HeyReachWorkspace projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} canManage={isAdmin} canCreate={isPod} />
          </div>
        )}

        {activeTab === "settings" && project && (
          <ClientSettings projectId={project.id} clientName={clientName} logoUrl={project.logoUrl} websiteUrl={project.websiteUrl} actorEmail={user?.email || ""} isStaff={user?.role === "superadmin" || user?.role === "admin"} />
        )}

        {activeTab === "onboarding" && project && canViewOnboarding && (
          <ClientOnboardingTab
            projectId={project.id}
            clientName={clientName}
            actorEmail={user?.email || ""}
            intakeStatus={null}
            formContent={<ClientOnboarding projectId={project.id} clientName={clientName} actorEmail={user?.email || ""} canEdit={isAdmin} />}
          />
        )}

        </main>
      </div>

      {amountPrompt && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={() => setAmountPrompt(null)} />
          <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-6">
            <h3 className="text-lg font-bold text-slate-900">Contract Amount</h3>
            <p className="text-[12.5px] text-slate-500 mt-0.5 mb-4">Deal value for <span className="font-semibold text-slate-700">{amountPrompt.company || "this account"}</span> moving to Opportunity.</p>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold">₹</span>
              <input
                type="number"
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { const id2 = amountPrompt.id; updateDetail(id, id2, { contractAmount: Math.max(0, Math.round(Number(amountInput) || 0)) }); setAmountPrompt(null); } }}
                placeholder="Contract amount"
                className="w-full pl-7 pr-3 py-2.5 border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/20 focus:border-[#8B2E3A]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 mt-5">
              <button onClick={() => setAmountPrompt(null)} className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
              <button onClick={() => { const id2 = amountPrompt.id; updateDetail(id, id2, { contractAmount: Math.max(0, Math.round(Number(amountInput) || 0)) }); setAmountPrompt(null); }} className="px-4 py-2 text-sm font-medium text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg">Save amount</button>
            </div>
          </div>
        </>
      )}

      {followupFor && (
        <NoteModal
          title="Meeting followup"
          subtitle={<>Notes for <span className="font-semibold text-slate-700">{followupFor.company || "this meeting"}</span> — what was agreed, and what happens next.</>}
          value={followupDraft}
          onChange={setFollowupDraft}
          onClose={() => setFollowupFor(null)}
          onSave={() => {
            updateDetail(id, followupFor.id, {
              meetingFollowup: followupDraft.trim(),
              meetingFollowupAt: new Date().toISOString(),
              meetingFollowupBy: user?.name || user?.email || "",
              meetingFollowupKind: followupKind,
            } as Partial<ClientDetail>);
            setFollowupFor(null);
          }}
          onClear={followupFor.value ? () => {
            updateDetail(id, followupFor.id, { meetingFollowup: "", meetingFollowupAt: null, meetingFollowupBy: "" } as unknown as Partial<ClientDetail>);
            setFollowupFor(null);
          } : undefined}
          meta={
            <span className="inline-flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">This follow-up is from a</span>
              <select
                value={followupKind}
                onChange={(e) => setFollowupKind(e.target.value === "call" ? "call" : "meeting")}
                className="px-2 py-1 text-[12px] font-semibold border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
              >
                <option value="meeting">Meeting</option>
                <option value="call">Call</option>
              </select>
            </span>
          }
        />
      )}

      {visibilityOpen && project && (
        <PortalVisibilityModal
          project={project}
          onClose={() => setVisibilityOpen(false)}
          onSave={(tabs) => { updateProject(project.id, { clientPortalTabs: tabs }); setVisibilityOpen(false); }}
        />
      )}
    </div>
  );
}

function MeetingCallButton({ number, name, actorEmail }: { number: string; name?: string; actorEmail: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function ring() {
    if (!actorEmail) return;
    setBusy(true); setNote("");
    try {
      const r = await fetch("/api/dialer/call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, number, name: name || "" }),
      });
      const j = await r.json().catch(() => ({}));
      setNote(r.ok ? "Calling…" : (j.error || "Couldn't place the call"));
    } catch { setNote("Network error"); } finally {
      setBusy(false);
      window.setTimeout(() => setNote(""), 4000);
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        onClick={() => void ring()}
        disabled={busy}
        title={`Call ${name || number}`}
        aria-label={`Call ${name || number}`}
        className="p-1 rounded-md text-emerald-600 opacity-0 group-hover/dial:opacity-100 hover:bg-emerald-50 transition-opacity disabled:opacity-40 focus:opacity-100"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <PhoneIcon size={13} />}
      </button>
      {note && <span className="text-[10.5px] text-slate-500 whitespace-nowrap">{note}</span>}
    </span>
  );
}

function PortalVisibilityModal({ project, onClose, onSave }: {
  project: { id: string; clientName: string; clientPortalTabs?: string[] };
  onClose: () => void;
  onSave: (tabs: PortalTab[]) => void;
}) {
  const [selected, setSelected] = useState<Set<PortalTab>>(() => new Set(effectivePortalTabs(project)));
  const TAB_DESCRIPTIONS: Record<PortalTab, string> = {
    meetings: "Scheduled meetings, contacts, and meeting summaries",
    campaigns: "Live campaign stats (Leads, Sent, Reply, Bounced)",
    "linkedin-campaigns": "LinkedIn dashboard, outreach campaigns & intelligence",
    inbox: "All replies received across campaigns, with categories",
    accounts: "Verified accounts & leads (read-only) for this client",
    leads: "Account & lead data building (read-only) for this client",
    watchlist: "Curated account shortlists shared with this client",
    lookalike: "Find look-a-like accounts similar to a seed domain",
    intelligence: "Latest news & buying-signal intelligence per account",
    templates: "Templates used across the client's campaigns, with hot/cold",
    dialer: "Calls made to this client's contacts — volume, logs and recordings",
    reports: "Periodic performance reports for the client's campaigns",
    mailboxes: "Sending mailboxes, domains, and SMTP servers",
    onboarding: "Onboarding form + project document uploads",
    team: "Org Admin dashboard — team performance (shown only to the client's Org Admin)",
    orgmembers: "Org Admin's Members tab — invite team members & manage seats (auto-shown with Dashboard)",
    settings: "DNC list management + invoice downloads (always shown to the client)",
  };

  function toggle(tab: PortalTab) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(tab)) next.delete(tab); else next.add(tab);
      return next;
    });
  }

  function save() {
    const ordered = ALL_PORTAL_TABS.filter((t) => selected.has(t));
    onSave(ordered.length > 0 ? ordered : ["meetings"]);
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center"><Settings2 size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Client portal visibility</h2>
              <p className="text-[11px] text-slate-500">Pick which tabs <span className="font-semibold">{project.clientName}</span> sees when they log into their portal</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={15} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-1.5">
          {CONFIGURABLE_PORTAL_TABS.map((tab) => {
            const on = selected.has(tab);
            return (
              <button
                key={tab}
                onClick={() => toggle(tab)}
                className={`w-full text-left px-3 py-3 rounded-lg border transition-colors flex items-start gap-3 ${on ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:bg-slate-50"}`}
              >
                <span className={`shrink-0 mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center ${on ? "border-[var(--select)] bg-[var(--select-fill)] text-[var(--select-ink)]" : "border-slate-300 bg-white"}`}>
                  {on && <Check size={12} strokeWidth={3} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className={`text-[13px] font-semibold ${on ? "text-[var(--select)]" : "text-slate-800"}`}>{PORTAL_TAB_LABELS[tab]}</p>
                    {on ? <Eye size={12} className="text-[#8B2E3A]" /> : <EyeOff size={12} className="text-slate-300" />}
                  </div>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">{TAB_DESCRIPTIONS[tab]}</p>
                </div>
              </button>
            );
          })}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500">{selected.size} of {CONFIGURABLE_PORTAL_TABS.length} tabs visible to the client</p>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg">Cancel</button>
            <button onClick={save} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg">
              <Save size={12} /> Save visibility
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const STATUS_BADGE_CLASS: Record<MeetingStatus, string> = {
  scheduled: "bg-amber-50 text-amber-700",
  done: "bg-emerald-50 text-emerald-700",
  pipeline: "bg-[#FAEFF1] text-indigo-700",
  notInterested: "bg-rose-50 text-rose-700",
  noShow: "bg-slate-100 text-slate-700",
  signupInitiated: "bg-indigo-50 text-indigo-700",
  signupCompleted: "bg-violet-50 text-violet-700",
  demoLinkShared: "bg-cyan-50 text-cyan-700",
  firstTransactionDone: "bg-fuchsia-50 text-fuchsia-700",
  postMeetingFollowups: "bg-sky-50 text-sky-700",
  opportunity: "bg-indigo-50 text-indigo-700",
  meetingNurture: "bg-violet-50 text-violet-700",
  contractSent: "bg-fuchsia-50 text-fuchsia-700",
  dealWon: "bg-emerald-100 text-emerald-800",
  dealLost: "bg-rose-50 text-rose-700",
  accountsReached: "bg-sky-50 text-sky-700",
  prospectsReached: "bg-indigo-50 text-indigo-700",
  interested: "bg-emerald-50 text-emerald-700",
  disqualified: "bg-zinc-100 text-zinc-700",
};

const OUTREACH_BADGE_CLASS: Record<OutreachStatus, string> = {
  coldCall: "bg-blue-50 text-blue-700",
  email: "bg-amber-50 text-amber-700",
  linkedin: "bg-sky-50 text-sky-700",
};

const FILTER_DOT: Record<string, string> = {
  slate: "bg-slate-900",
  amber: "bg-amber-500",
  blue: "bg-blue-500",
  emerald: "bg-emerald-500",
  indigo: "bg-indigo-500",
  violet: "bg-violet-500",
  fuchsia: "bg-fuchsia-500",
  rose: "bg-rose-500",
};

const FILTER_RING: Record<string, string> = {
  slate: "ring-slate-900/15 border-slate-900",
  amber: "ring-amber-500/15 border-amber-500",
  blue: "ring-blue-500/15 border-blue-500",
  emerald: "ring-emerald-500/15 border-emerald-500",
  indigo: "ring-indigo-500/15 border-indigo-500",
  violet: "ring-violet-500/15 border-violet-500",
  fuchsia: "ring-fuchsia-500/15 border-fuchsia-500",
  rose: "ring-rose-500/15 border-rose-500",
};

function MeetingFilterCard({ label, value, sub, dot, active, onClick }: {
  label: string;
  value: number;
  sub: string;
  dot: "slate" | "amber" | "blue" | "emerald" | "indigo" | "violet" | "fuchsia" | "rose";
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-all hover:border-slate-300 ${
        active ? `ring-2 ${FILTER_RING[dot]}` : "border-slate-200"
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${FILTER_DOT[dot]}`} />
          <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider">{label}</span>
        </div>
        {active && <span className="text-[10px] font-semibold text-slate-400">Filtered</span>}
      </div>
      <p className="text-3xl font-bold text-slate-900 tabular-nums tracking-tight leading-none mt-3">{value.toLocaleString()}</p>
      <p className="text-[11px] text-slate-500 mt-1.5">{sub}</p>
    </button>
  );
}

function CelebrationBanner({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="fixed top-8 left-1/2 -translate-x-1/2 z-[101] pointer-events-auto">
      <div onClick={onClose} className="cursor-pointer flex items-center gap-3 px-5 py-3 bg-white rounded-2xl shadow-lg ring-1 ring-slate-200/80 border border-slate-100 animate-celebration-pop">
        <span className="text-2xl">🎉</span>
        <div className="text-left">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#8B2E3A]">Congrats!</p>
          <p className="text-sm font-bold text-slate-800">{message}</p>
        </div>
      </div>
      <style jsx global>{`
        @keyframes celebration-pop {
          0% { transform: translateY(-30px) scale(0.6); opacity: 0; }
          50% { transform: translateY(8px) scale(1.05); opacity: 1; }
          70% { transform: translateY(-2px) scale(0.98); }
          100% { transform: translateY(0) scale(1); opacity: 1; }
        }
        .animate-celebration-pop { animation: celebration-pop 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
      `}</style>
    </div>
  );
}

type LeadAccountGroup = {
  rootKey: string;
  displayDomain: string;
  company: string;
  domains: { domain: string; company: string; accountCode?: string; campaignName?: string; replyStatus?: ReplyStatus | null; extras?: Record<string, string>; leadCount?: number; leadList?: LeadRef[]; tags?: string[]; score?: number | null; verified?: boolean; dnc?: boolean; junk?: boolean; leadDerived?: boolean; leadStatuses?: string[]; leadTitles?: string[]; campaigns?: string[]; addedOn?: string; addedAt?: string; createdAt?: string }[];
  extras?: Record<string, string>;
  leads?: number;
  tags?: string[];
  verified?: boolean;
  dnc?: boolean;
};

type LeadRef = { id: string; name: string; title: string; code?: string };

type LeadGoogleSheetMeta = {
  sheetUrl: string;
  spreadsheetId: string;
  tabTitle: string;
  tabSheetId: number | null;
  connectedAt: string | null;
  connectedBy: string;
  lastSyncAt: string | null;
  lastSyncError: string;
  domainColumn: string;
  companyColumn: string;
};

type LeadAccountColumn = {
  key: string;
  label: string;
  type: "text" | "number" | "url";
  needles?: string[];
  system?: boolean;
  custom?: boolean;
  sourceHeader?: string;
};

type LeadListResponse = {
  groups: LeadAccountGroup[];
  totals: { uploaded: number; net: number; uniqueDomains: number; manualDnc: number; manualDncMatched: number };
  manualDnc: string[];
  primaryDomains: string[];
  googleSheet?: LeadGoogleSheetMeta | null;
  columns?: LeadAccountColumn[];
  syncedNow?: boolean;
  syncError?: string;
  updatedAt: string | null;
  dncCount?: number;
  columnsOutsideFormat?: string[];
  hiddenDefaultKeys?: string[];
  rejectedRows?: Array<{ company: string; domain: string; missing: string[]; extras?: Record<string, string> }>;
  processing?: boolean;
};

type AccountRow = {
  domain: string;
  company: string;
  accountCode?: string;
  campaignName?: string;
  replyStatus?: ReplyStatus | null;
  rootKey: string;
  extras: Record<string, string>;
  leadCount: number;
  leadList: LeadRef[];
  tags: string[];
  score?: number | null;
  verified?: boolean;
  dnc?: boolean;
  variantDomains?: string[];
  memberDomains?: string[];
  junk?: boolean;
  leadDerived?: boolean;
  leadStatuses?: string[];
  leadTitles?: string[];
  campaigns?: string[];
  addedOn?: string;
  addedAt?: string;
  createdAt?: string;
  listOnly?: boolean;
};

type DetectedKeys = {
  industry?: string;
  employees?: string;
  location?: string;
  motion?: string;
  finalScore?: string;
  fitScore?: string;
  intentScore?: string;
  whyNewScore?: string;
  reachScore?: string;
  addedOn?: string;
  inCampaign?: string;
  tags?: string;
  technologies?: string;
};

type ClientCampaignLite = {
  id: string;
  name: string;
  smartleadCampaignId: number | null;
  status?: string;
};

type ScoreBand = "all" | "high" | "mid" | "needs" | "low";

const SCORE_BAND_OPTIONS: Array<{ value: ScoreBand; label: string }> = [
  { value: "all", label: "All" },
  { value: "high", label: "80 – 100 (High)" },
  { value: "mid", label: "60 – 79 (Mid)" },
  { value: "needs", label: "40 – 59" },
  { value: "low", label: "0 – 39 (Low)" },
];

function bandLabel(b: ScoreBand): string {
  return SCORE_BAND_OPTIONS.find((o) => o.value === b)?.label || "All";
}

function inBand(score: number | null, band: ScoreBand): boolean {
  if (band === "all") return true;
  if (score == null) return false;
  if (band === "high") return score >= 80;
  if (band === "mid") return score >= 60 && score < 80;
  if (band === "needs") return score >= 40 && score < 60;
  if (band === "low") return score < 40;
  return true;
}

function detectColumnKeys(columns: LeadAccountColumn[], sampleExtras: Record<string, string>): DetectedKeys {
  const keys = new Set<string>([...columns.map((c) => c.key), ...Object.keys(sampleExtras || {})]);
  const labels = new Map<string, string>(columns.map((c) => [c.key, c.label]));
  function find(patterns: RegExp[]): string | undefined {
    for (const k of keys) {
      const label = labels.get(k) || "";
      for (const p of patterns) {
        if (p.test(k) || p.test(label)) return k;
      }
    }
    return undefined;
  }
  return {
    industry: find([/industry/i, /sector/i, /vertical/i]),
    employees: find([/employees?$/i, /headcount/i, /^size$/i, /company.?size/i, /staff/i, /employee.?size/i]),
    location: find([/location/i, /^city$/i, /country/i, /^geo$/i, /region/i]),
    motion: find([/business.?motion/i, /^motion$/i, /gtm/i, /motion.?type/i, /business.?model/i]),
    finalScore: find([/^final.?score$/i, /^total.?score$/i, /^score$/i]),
    fitScore: find([/^fit.?score$/i, /icp.?fit/i, /^fit$/i]),
    intentScore: find([/intent.?score/i, /^intent$/i]),
    whyNewScore: find([/why.?new.?score/i, /why.?new/i, /freshness/i]),
    reachScore: find([/reach.?score/i, /reach(?:ability)?/i]),
    addedOn: find([/added.?on/i, /added.?date/i, /^added$/i, /created.?at/i]),
    inCampaign: find([/in.?campaign/i, /campaign.?status/i]),
    tags: find([/^tags?$/i, /labels?$/i]),
    technologies: find([/tech(?:nologies)?/i, /tech.?stack/i, /stack/i]),
  };
}

const TAG_PALETTE = [
  "bg-rose-100 text-rose-700",
  "bg-amber-100 text-amber-800",
  "bg-emerald-100 text-emerald-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-fuchsia-100 text-fuchsia-700",
  "bg-teal-100 text-teal-700",
  "bg-indigo-100 text-indigo-700",
];

function tagChipClass(tag: string): string {
  const t = tag.toLowerCase();
  if (/(high|urgent|hot|p0|priority|important)/.test(t)) return "bg-rose-100 text-rose-700";
  if (/(medium|mid|warm|p1)/.test(t)) return "bg-amber-100 text-amber-800";
  if (/(low|cold|later|p2|p3)/.test(t)) return "bg-slate-100 text-slate-600";
  let h = 0;
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0;
  return TAG_PALETTE[h % TAG_PALETTE.length];
}

function parseScore(v: string | undefined): number | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function scoreBand(n: number | null): { key: "high" | "good" | "needs" | "low" | "none"; label: string; bg: string; text: string; ring: string } {
  if (n == null) return { key: "none", label: "—", bg: "bg-slate-100", text: "text-slate-500", ring: "#cbd5e1" };
  if (n >= 80) return { key: "high", label: "High Priority", bg: "bg-emerald-50", text: "text-emerald-700", ring: "#10b981" };
  if (n >= 60) return { key: "good", label: "Good Fit", bg: "bg-sky-50", text: "text-sky-700", ring: "#0ea5e9" };
  if (n >= 40) return { key: "needs", label: "Needs Attention", bg: "bg-amber-50", text: "text-amber-700", ring: "#f59e0b" };
  return { key: "low", label: "Low Priority", bg: "bg-rose-50", text: "text-rose-700", ring: "#f43f5e" };
}

function ScorePill({ value }: { value: number | null }) {
  if (value == null) return <span className="text-slate-300 text-[11.5px]">—</span>;
  const cls =
    value >= 80 ? "bg-emerald-50 text-emerald-700"
    : value >= 60 ? "bg-sky-50 text-sky-700"
    : value >= 40 ? "bg-amber-50 text-amber-700"
    : "bg-rose-50 text-rose-700";
  return (
    <span className={`inline-flex items-center justify-center min-w-[34px] px-2 py-0.5 rounded-md text-[11.5px] font-bold tabular-nums ${cls}`}>
      {Math.round(value)}
    </span>
  );
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatAddedOn(raw: string | undefined | null): { primary: string; secondary: string; iso: string } | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  let d = new Date(s);
  if (!Number.isFinite(d.getTime())) {
    const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      const mm = Number(m[1]);
      const dd = Number(m[2]);
      let yy = Number(m[3]);
      if (yy < 100) yy += 2000;
      d = new Date(yy, mm - 1, dd);
    }
  }
  if (!Number.isFinite(d.getTime())) return { primary: s, secondary: "", iso: s };
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return {
    primary: `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}`,
    secondary: sameYear ? "" : String(d.getFullYear()),
    iso: d.toISOString().slice(0, 10),
  };
}

function CompanyAvatar({ domain, company, size = 32 }: { domain: string; company?: string; size?: number }) {
  const [errored, setErrored] = useState(false);
  const initials = (company || domain || "?").trim().slice(0, 2).toUpperCase();
  const cleanDomain = (domain || "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].trim();
  const src = cleanDomain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(cleanDomain)}&sz=64` : "";

  if (!src || errored) {
    return (
      <span
        className="shrink-0 rounded-md bg-gradient-to-br from-violet-100 to-indigo-100 text-violet-700 inline-flex items-center justify-center font-bold"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
      >
        {initials}
      </span>
    );
  }

  return (
    <span
      className="shrink-0 rounded-md bg-white border border-slate-200 inline-flex items-center justify-center overflow-hidden"
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt={company || cleanDomain}
        width={Math.round(size * 0.7)}
        height={Math.round(size * 0.7)}
        loading="lazy"
        onError={() => setErrored(true)}
        className="object-contain"
      />
    </span>
  );
}

function FinalScoreGauge({ value }: { value: number | null }) {
  if (value == null) return <span className="text-slate-300 text-[11px]">—</span>;
  const v = Math.max(0, Math.min(100, value));
  const r = 14;
  const c = 2 * Math.PI * r;
  const offset = c - (v / 100) * c;
  const band = scoreBand(v);
  return (
    <div className="inline-flex items-center gap-2">
      <svg width="34" height="34" viewBox="0 0 34 34" className="-rotate-90">
        <circle cx="17" cy="17" r={r} stroke="#e2e8f0" strokeWidth="3.5" fill="none" />
        <circle cx="17" cy="17" r={r} stroke={band.ring} strokeWidth="3.5" fill="none" strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" />
      </svg>
      <span className={`text-[12px] tabular-nums font-bold ${band.text}`}>{Math.round(v)}</span>
    </div>
  );
}

function StatusBadge({ value }: { value: number | null }) {
  const band = scoreBand(value);
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tracking-wide whitespace-nowrap ${band.bg} ${band.text}`}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: band.ring }} />
      {band.label}
    </span>
  );
}

function StatCard({ label, value, pct, accent, icon: Icon, active, onClick, sub }: {
  label: string;
  value: number | string;
  pct?: number;
  accent: "violet" | "emerald" | "sky" | "amber" | "rose" | "indigo" | "slate";
  icon: React.ComponentType<{ size?: number; className?: string }>;
  active?: boolean;
  onClick?: () => void;
  sub?: string;
}) {
  const accentMap: Record<string, { chip: string; bar: string }> = {
    violet: { chip: "bg-violet-100 text-violet-700", bar: "bg-violet-500" },
    emerald: { chip: "bg-emerald-100 text-emerald-700", bar: "bg-emerald-500" },
    sky: { chip: "bg-sky-100 text-sky-700", bar: "bg-sky-500" },
    amber: { chip: "bg-amber-100 text-amber-700", bar: "bg-amber-500" },
    rose: { chip: "bg-rose-100 text-rose-700", bar: "bg-rose-500" },
    indigo: { chip: "bg-indigo-100 text-indigo-700", bar: "bg-indigo-500" },
    slate: { chip: "bg-slate-200 text-slate-700", bar: "bg-slate-500" },
  };
  const a = accentMap[accent];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group text-left bg-white border rounded-2xl p-3.5 transition-all ${active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)] shadow-sm" : "border-slate-200 hover:border-slate-300 hover:shadow-sm"}`}
    >
      <div className="flex items-center justify-between">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${a.chip}`}><Icon size={13} /></span>
        {typeof pct === "number" && <span className="text-[10.5px] font-bold text-slate-400 tabular-nums">{pct}%</span>}
      </div>
      <p className="text-[26px] font-extrabold text-slate-900 tabular-nums leading-none mt-2.5">{typeof value === "number" ? value.toLocaleString() : value}</p>
      <p className="text-[11px] font-semibold text-slate-500 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-slate-400 mt-0.5">{sub}</p>}
      {typeof pct === "number" && (
        <div className="mt-2.5 h-1 rounded-full bg-slate-100 overflow-hidden">
          <div className={`h-full rounded-full ${a.bar} transition-all`} style={{ width: `${Math.min(100, pct > 0 ? Math.max(4, pct) : 0)}%` }} />
        </div>
      )}
    </button>
  );
}

type ReplyStatus = { key: string; label: string; tone: string; repliedAt?: string | null };

const STATUS_TONE: Record<string, string> = {
  emerald: "bg-emerald-100 text-emerald-700",
  violet: "bg-violet-100 text-violet-700",
  sky: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-800",
  slate: "bg-slate-100 text-slate-600",
  rose: "bg-rose-100 text-rose-700",
};

type PagedAccount = {
  domain: string;
  company?: string;
  accountCode?: string;
  campaignIds?: string[];
  campaignNames?: Record<string, string>;
  replyStatus?: ReplyStatus | null;
  rootKey?: string;
  extras?: Record<string, string>;
  tags?: string[];
  leadCount?: number;
  leadList?: LeadRef[];
  score?: number | null;
  addedOn?: string;
  addedAt?: string;
  createdAt?: string;
  verified?: boolean;
  dnc?: boolean;
  junk?: boolean;
  leadDerived?: boolean;
  leadStatuses?: string[];
  leadTitles?: string[];
};

function buildAccountsData(items: PagedAccount[], meta: Record<string, unknown> | null): LeadListResponse {
  const m = (meta || {}) as { columns?: LeadAccountColumn[]; googleSheet?: LeadGoogleSheetMeta | null; updatedAt?: string | null; totals?: { uploaded?: number; net?: number; uniqueDomains?: number }; manualDnc?: string[]; primaryDomains?: string[]; stats?: { dnc?: number }; hiddenDefaultKeys?: string[]; columnsOutsideFormat?: string[]; rejectedRows?: Array<{ company?: string; domain: string; missing?: string[]; extras?: Record<string, string> }> };
  const primaryDomains = (m.primaryDomains || []).map((d) => d.toLowerCase()).filter(Boolean);
  const pinned = new Set(primaryDomains);
  const groups: LeadAccountGroup[] = groupAccountRows(items).map((members) => {
    const entries = [...members]
      .sort((a, b) => a.domain.localeCompare(b.domain))
      .map((r) => ({ domain: r.domain, company: r.company || "", accountCode: r.accountCode || "", campaignName: (r.campaignIds && r.campaignIds.length > 0) ? (Object.values(r.campaignNames || {})[0] || "Campaign") : "", replyStatus: r.replyStatus || null, extras: r.extras || {}, leadCount: r.leadCount || 0, leadList: r.leadList || [], tags: r.tags || [], score: r.score ?? null, verified: r.verified || false, dnc: r.dnc || false, junk: r.junk || false, leadDerived: r.leadDerived || false, leadStatuses: r.leadStatuses || [], leadTitles: r.leadTitles || [], addedAt: r.addedAt || r.createdAt || "", campaigns: (Object.values(r.campaignNames || {}) as string[]).map((c) => String(c || "").trim()).filter(Boolean) }));
    const extras: Record<string, string> = {};
    const tags: string[] = [];
    let company = "";
    let leads = 0;
    let verified = false;
    let dnc = false;
    for (const e of entries) {
      if (!company && e.company) company = e.company;
      for (const [k, v] of Object.entries(e.extras)) if (!extras[k] && v) extras[k] = v;
      for (const t of e.tags) if (!tags.includes(t)) tags.push(t);
      leads += e.leadCount;
      if (e.verified) verified = true;
      if (e.dnc) dnc = true;
    }
    const displayDomain = pickDisplayDomain(entries.map((e) => e.domain), pinned);
    const rep = members.find((r) => r.domain === displayDomain) || members[0];
    return { rootKey: rep.rootKey || displayDomain, displayDomain, company, domains: entries, extras, leads, tags, verified, dnc };
  });
  return {
    groups,
    totals: { uploaded: m.totals?.uploaded ?? items.length, net: m.totals?.net ?? items.length, uniqueDomains: groups.length, manualDnc: (m.manualDnc || []).length, manualDncMatched: 0 },
    manualDnc: m.manualDnc || [],
    primaryDomains,
    googleSheet: m.googleSheet || null,
    columns: m.columns || [],
    updatedAt: m.updatedAt ?? null,
    dncCount: m.stats?.dnc || 0,
    hiddenDefaultKeys: m.hiddenDefaultKeys || [],
    columnsOutsideFormat: m.columnsOutsideFormat || [],
    rejectedRows: (m.rejectedRows || []).map((r) => ({ company: r.company || r.domain, domain: r.domain, missing: Array.isArray(r.missing) ? r.missing : [], extras: r.extras || {} })),
    syncError: "",
    processing: !!(m as { processing?: boolean }).processing,
  };
}

const ACCOUNTS_CACHE = new Map<string, LeadListResponse>();
const ACCOUNTS_LOADED_AT = new Map<string, number>();
const ACCOUNTS_REFRESH_WINDOW_MS = 30_000;

function useAccountsPaged(projectId: string, actorEmail: string, verifiedOnly = false, watchlistId = "") {
  const cacheKey = watchlistId ? `${projectId}:wl:${watchlistId}` : verifiedOnly ? `${projectId}:verified` : projectId;
  const [data, setData] = useState<LeadListResponse | null>(() => ACCOUNTS_CACHE.get(cacheKey) ?? null);
  const [loading, setLoading] = useState<boolean>(() => !ACCOUNTS_CACHE.has(cacheKey));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const reqId = useRef(0);
  const load = useCallback(async () => {
    if (!actorEmail) { setLoading(false); return; }
    const my = ++reqId.current;
    const cached = ACCOUNTS_CACHE.get(cacheKey);
    if (cached) setData(cached);
    if (!cached) setLoading(true);
    setRefreshing(true);
    setError("");
    try {
      const PAGE = 5000;
      let cursor: number | null = 0;
      const acc: PagedAccount[] = [];
      let meta: Record<string, unknown> | null = null;
      let completed = true;
      const verifiedParam = watchlistId ? `&watchlist=${encodeURIComponent(watchlistId)}&withDnc=1` : verifiedOnly ? "&verified=true" : "&withDnc=1";
      while (cursor != null) {
        const res: Response = await fetch(`/api/accounts/page?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&limit=${PAGE}&cursor=${cursor}&sort=final_score_desc${verifiedParam}`, { cache: "no-store" });
        const json: { items?: PagedAccount[]; nextCursor?: number | null; error?: string } & Record<string, unknown> = await res.json();
        if (my !== reqId.current) return;
        if (!res.ok) { if (!cached) setError(json.error || "Failed to load accounts"); completed = false; break; }
        for (const it of (json.items || [])) acc.push(it);
        if (cursor === 0) meta = json;
        cursor = typeof json.nextCursor === "number" ? json.nextCursor : null;
        if (!cached) {
          const built = buildAccountsData(acc, meta);
          setData(built);
          ACCOUNTS_CACHE.set(cacheKey, built);
          setLoading(false);
        }
      }
      if (completed) {
        const built = buildAccountsData(acc, meta);
        setData(built);
        ACCOUNTS_CACHE.set(cacheKey, built);
        ACCOUNTS_LOADED_AT.set(cacheKey, Date.now());
        setLoading(false);
      }
    } catch (e) {
      if (my === reqId.current && !cached) setError(e instanceof Error ? e.message : "Network error");
    } finally {
      if (my === reqId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [projectId, actorEmail, cacheKey, verifiedOnly, watchlistId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const last = ACCOUNTS_LOADED_AT.get(cacheKey) || 0;
      if (Date.now() - last < ACCOUNTS_REFRESH_WINDOW_MS) return;
      void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load, cacheKey]);
  useEffect(() => {
    const onScores = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      if (detail.projectId && detail.projectId !== projectId) return;
      if (detail.hard) ACCOUNTS_CACHE.delete(cacheKey);
      void load();
    };
    window.addEventListener("accounts-scores-updated", onScores as EventListener);
    return () => window.removeEventListener("accounts-scores-updated", onScores as EventListener);
  }, [load, cacheKey, projectId]);
  useEffect(() => {
    if (!data?.processing) return;
    let cancelled = false;
    let tries = 0;
    const probeParam = watchlistId ? `&watchlist=${encodeURIComponent(watchlistId)}&withDnc=1` : verifiedOnly ? "&verified=true" : "&withDnc=1";
    const t = setInterval(async () => {
      if (cancelled || ++tries > 150) { clearInterval(t); return; }
      try {
        const res = await fetch(`/api/accounts/page?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&limit=1&cursor=0${probeParam}`, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const json: { processing?: boolean } = await res.json();
        if (cancelled || json.processing) return;
        clearInterval(t);
        void load();
      } catch {  }
    }, 4000);
    return () => { cancelled = true; clearInterval(t); };
  }, [data?.processing, load, projectId, actorEmail, verifiedOnly, watchlistId]);
  return { data, loading, refreshing, error, refresh: load, setData };
}

export function LeadAccountsSection({ projectId, clientName, actorEmail, onOpenLead, isAdmin = false, verifiedOnly = false, watchlistId = "", onWatchlistMutated, hideStats = false, readOnly = false }: { projectId: string; clientName: string; actorEmail: string; onOpenLead: (leadId: string) => void; isAdmin?: boolean; verifiedOnly?: boolean; watchlistId?: string; onWatchlistMutated?: () => void; hideStats?: boolean; readOnly?: boolean }) {
  const scoped = verifiedOnly || !!watchlistId;
  const importOnly = isImportOnlyClient(clientName, projectId);
  const { user: authUser } = useAuth();
  const isSuperadmin = authUser?.role === "superadmin";
  const canVerify = ["pod", "admin", "superadmin"].includes(authUser?.role || "") && !readOnly;
  const canRemoveVerified = isSuperadmin;
  const canManage = ["pod", "admin", "superadmin"].includes(authUser?.role || "") && !readOnly;
  const accountsRouter = useRouter();
  const accountsScrollRef = useRef<HTMLDivElement | null>(null);
  const acctScrollKey = `acctScroll:${projectId}:${verifiedOnly ? "v" : "a"}:${watchlistId || ""}`;
  const openAccountDetail = useCallback((domain: string) => {
    try {
      const el = accountsScrollRef.current;
      if (el) sessionStorage.setItem(acctScrollKey, String(el.scrollTop || 0));
    } catch {}
    accountsRouter.push(`/client/${projectId}/accounts/${encodeURIComponent(domain)}`);
  }, [accountsRouter, projectId, acctScrollKey]);
  const { data, loading, refreshing, error, refresh: fetchData, setData } = useAccountsPaged(projectId, actorEmail, verifiedOnly, watchlistId);
  const [watchlistPickerOpen, setWatchlistPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFlash, setUploadFlash] = useState("");
  type UploadRow = {
    batchId: string; fileName: string; uploadedBy: string; uploadedAt: string | null;
    rowsInFile: number; added: number; updated: number; headers: string[];
    undoneAt: string | null; undoneBy: string; undoneRemoved: number; undoneRestored: number;
    legacy?: boolean;
  };
  const [uploadsOpen, setUploadsOpen] = useState(false);
  const [uploadsRows, setUploadsRows] = useState<UploadRow[]>([]);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [undoing, setUndoing] = useState("");
  const [rejectedRows, setRejectedRows] = useState<Array<{ company: string; domain: string; missing: string[]; extras?: Record<string, string> }>>([]);
  const [filtersInitialKey, setFiltersInitialKey] = useState<string | undefined>(undefined);
  const openRejected = useCallback(() => { setFiltersInitialKey("__rejected__"); setFiltersModalOpen(true); }, []);
  const dataRejected = data?.rejectedRows;
  useEffect(() => { if (Array.isArray(dataRejected)) setRejectedRows(dataRejected); }, [dataRejected]);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<{ domain: string; company?: string; extras?: Record<string, string> } | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetsRefreshKey, setSheetsRefreshKey] = useState(0);
  const [dncModalOpen, setDncModalOpen] = useState(false);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"table" | "sheet">("table");
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [scoreBandFilter, setScoreBandFilter] = useState<ScoreBand[]>([]);
  const [fitBand, setFitBand] = useState<ScoreBand[]>([]);
  const [intentBand, setIntentBand] = useState<ScoreBand[]>([]);
  const [whyNewBand, setWhyNewBand] = useState<ScoreBand[]>([]);
  const [reachBand, setReachBand] = useState<ScoreBand[]>([]);
  const [sort, setSort] = useState<string>("final_score_desc");
  const [filtersModalOpen, setFiltersModalOpen] = useState(false);
  const [colSearch, setColSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "net_new" | "verified" | "high" | "in_campaign" | "dnc" | "junk">("all");
  const [jobRoleFilter, setJobRoleFilter] = useState<string[]>([]);
  const [leadStatusFilter, setLeadStatusFilter] = useState<string[]>([]);
  const [hasEmailFilter, setHasEmailFilter] = useState<string[]>([]);
  const [companyLinkedinFilter, setCompanyLinkedinFilter] = useState<string[]>([]);
  const [campaignFilter, setCampaignFilter] = useState<string[]>([]);
  const defaultSourceFilter: "all" | "uploaded" | "leads" = scoped ? "all" : "uploaded";
  const [sourceFilter, setSourceFilter] = useState<"all" | "uploaded" | "leads">(defaultSourceFilter);
  const [leadCoverage, setLeadCoverage] = useState<"all" | "with" | "without">("all");
  const [addAccountsMenuOpen, setAddAccountsMenuOpen] = useState(false);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [accountColOrder, setAccountColOrder] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(window.localStorage.getItem(`acctcolorder:${projectId}`) || "[]"); } catch { return []; }
  });
  const acctDragColIdx = useRef<number | null>(null);
  const [acctDragOverIdx, setAcctDragOverIdx] = useState<number | null>(null);
  const [rowMenuDomain, setRowMenuDomain] = useState<string | null>(null);
  const [rowMenuPos, setRowMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [numFilters, setNumFilters] = useState<Record<string, { min: string; max: string }>>({});
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagTargets, setTagTargets] = useState<string[]>([]);
  const [addedFrom, setAddedFrom] = useState("");
  const [uploadScope, setUploadScopeRaw] = useState<UploadScope | null>(null);
  const [scopeLoading, setScopeLoading] = useState("");
  const [addedTo, setAddedTo] = useState("");

  const handleUpload = useCallback(async (file: File, columnsJson?: string, mappingJson?: string) => {
    if (!actorEmail) return;
    setUploading(true);
    setUploadError("");
    setUploadFlash("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("actor", actorEmail);
      fd.append("projectId", projectId);
      if (columnsJson) fd.append("columnsJson", columnsJson);
      if (mappingJson) fd.append("mappingJson", mappingJson);
      const res = await fetch("/api/accounts/upload", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) { setUploadError(json.error || "Upload failed"); return; }
      {
        const rej = Number(json.rejectedMandatory || 0);
        const dup = Number(json.duplicateInFile || 0);
        const seenBefore = Number(json.alreadyExisted || 0);
        const noDomain = Number(json.skippedNoDomain || 0);
        const parts = [`${json.rowsInFile ?? json.uploaded} rows read`];
        parts.push(`${json.added ?? json.uploaded} new account${(json.added ?? json.uploaded) === 1 ? "" : "s"}`);
        if (seenBefore > 0) parts.push(`${seenBefore} already existed (updated)`);
        if (dup > 0) parts.push(`${dup} duplicate row${dup === 1 ? "" : "s"} in the file (merged)`);
        if (noDomain > 0) parts.push(`${noDomain} without a domain (listed under Filters → incomplete)`);
        const dnc = Number(json.dncMatched || 0);
        if (dnc > 0) parts.push(`${dnc} on your DNC list (shown under the DNC filter)`);
        if (rej > 0) parts.push(`${rej} rejected (missing ${(json.mandatoryColumns || []).join(", ")})`);
        setRejectedRows(Array.isArray(json.rejectedSample) ? json.rejectedSample : []);
        setUploadFlash(parts.join(" · "));
      }
      await fetchData();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Network error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [actorEmail, projectId, fetchData]);

  const loadUploads = useCallback(async () => {
    setUploadsLoading(true);
    try {
      const res = await fetch(`/api/uploads?projectId=${encodeURIComponent(projectId)}&kind=accounts`, { cache: "no-store" });
      const json = await res.json();
      setUploadsRows(Array.isArray(json.uploads) ? json.uploads : []);
    } catch { setUploadsRows([]); }
    finally { setUploadsLoading(false); }
  }, [projectId]);

  const undoUpload = useCallback(async (batchId: string, fileName: string) => {
    setUndoing(batchId);
    try {
      const dry = await fetch("/api/uploads/undo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, batchId }),
      }).then((r) => r.json());
      if (dry.error) { alert(dry.error); return; }
      const label = fileName || (dry.legacy ? "this earlier import" : batchId);
      const ok = window.confirm(
        `Undo "${label}"?\n\n` +
        (dry.legacy ? `This upload is from before uploads were tracked, so it is matched by the time its accounts first appeared. Accounts it changed cannot be put back.\n\n` : "") +
        `${dry.wouldRemove} account(s) this upload added will be removed.\n` +
        `${dry.wouldRestore} account(s) it changed will go back to how they were.\n\n` +
        `This client would go from ${dry.rowsNow} to ${dry.rowsAfter} accounts.`,
      );
      if (!ok) return;
      const res = await fetch("/api/uploads/undo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, batchId, apply: true }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Undo failed"); return; }
      setUploadFlash(`Undid "${json.fileName || (batchId.startsWith("legacy_") ? "earlier import" : batchId)}" — ${json.removed} removed, ${json.restored} restored. You can upload the corrected file now.`);
      setUploadError("");
      await Promise.all([loadUploads(), fetchData()]);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    } finally {
      setUndoing("");
    }
  }, [actorEmail, loadUploads, fetchData]);

  const applyTags = useCallback(async (domains: string[], add: string[], remove: string[]) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0 || (add.length === 0 && remove.length === 0)) return;
    try {
      const res = await fetch("/api/accounts/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, domains: targets, add, remove }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to update tags"); return; }
      const map: Record<string, string[]> = json.accountTags || {};
      const targetSet = new Set(targets);
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          groups: prev.groups.map((g) => {
            if (!g.domains.some((d) => targetSet.has(d.domain))) return g;
            const nextDomains = g.domains.map((d) => targetSet.has(d.domain) ? { ...d, tags: map[d.domain] || [] } : d);
            const union: string[] = [];
            for (const d of nextDomains) for (const t of (d.tags || [])) if (!union.includes(t)) union.push(t);
            return { ...g, domains: nextDomains, tags: union };
          }),
        };
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId]);

  const verifyAccounts = useCallback(async (domains: string[], verified: boolean) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    try {
      const res = await fetch("/api/accounts/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, domains: targets, verified }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to update verification"); return; }
      const targetSet = new Set(targets);
      if (verifiedOnly && !verified) {
        setData((prev) => prev ? { ...prev, groups: prev.groups.map((g) => ({ ...g, domains: g.domains.filter((d) => !targetSet.has(d.domain)) })).filter((g) => g.domains.length > 0) } : prev);
      } else {
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            groups: prev.groups.map((g) => {
              if (!g.domains.some((d) => targetSet.has(d.domain))) return g;
              const nextDomains = g.domains.map((d) => targetSet.has(d.domain) ? { ...d, verified } : d);
              return { ...g, domains: nextDomains, verified: nextDomains.some((d) => d.verified) };
            }),
          };
        });
      }
      setSelected(new Set());
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, verifiedOnly, setData]);

  const junkAccounts = useCallback(async (domains: string[], junk: boolean) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    try {
      const res = await fetch("/api/accounts/junk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, domains: targets, junk }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to update junk"); return; }
      const targetSet = new Set(targets);
      setData((prev) => prev ? {
        ...prev,
        groups: prev.groups.map((g) => {
          if (!g.domains.some((d) => targetSet.has(d.domain))) return g;
          const nextDomains = g.domains.map((d) => targetSet.has(d.domain) ? { ...d, junk } : d);
          return { ...g, domains: nextDomains };
        }),
      } : prev);
      setSelected(new Set());
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, setData]);

  const [deleteAsk, setDeleteAsk] = useState<{ domains: string[]; leads: number | null } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const askDeleteAccounts = useCallback((domains: string[]) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    setDeleteAsk({ domains: targets, leads: null });
    fetch("/api/accounts/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, domains: targets, preview: true }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && typeof j.leads === "number") setDeleteAsk((a) => (a ? { ...a, leads: j.leads } : a)); })
      .catch(() => undefined);
  }, [actorEmail, projectId]);
  const confirmDeleteAccounts = useCallback(async (alsoLeads: boolean) => {
    if (!deleteAsk) return;
    setDeleteBusy(true);
    try {
      const res = await fetch("/api/accounts/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, domains: deleteAsk.domains, alsoLeads }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { alert(json.error || "Couldn't delete these accounts"); return; }
      const gone = new Set(deleteAsk.domains);
      setData((prev) => prev ? {
        ...prev,
        groups: prev.groups
          .map((g) => ({ ...g, domains: g.domains.filter((d) => !gone.has(d.domain)) }))
          .filter((g) => g.domains.length > 0),
      } : prev);
      setSelected(new Set());
      setDeleteAsk(null);
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
      void fetchData();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    } finally { setDeleteBusy(false); }
  }, [deleteAsk, actorEmail, projectId, setData, fetchData]);

  const addToDnc = useCallback(async (domains: string[]) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    if (!confirm(`Add ${targets.length} account${targets.length === 1 ? "" : "s"} to the Do-Not-Contact list? They will be removed from the active accounts list.`)) return;
    try {
      const res = await fetch("/api/accounts/dnc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, add: targets }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to add to DNC"); return; }
      setSelected(new Set());
      setRowMenuDomain(null);
      await fetchData();
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, fetchData]);

  const removeFromDnc = useCallback(async (domains: string[]) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    if (!confirm(`Remove ${targets.length} account${targets.length === 1 ? "" : "s"} from the Do-Not-Contact list?`)) return;
    try {
      const res = await fetch("/api/accounts/dnc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, remove: targets }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to remove from DNC"); return; }
      setSelected(new Set());
      setRowMenuDomain(null);
      await fetchData();
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, fetchData]);

  const removeFromWatchlist = useCallback(async (domains: string[]) => {
    if (!watchlistId) return;
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    try {
      const res = await fetch("/api/watchlists/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, watchlistId, domains: targets, action: "remove" }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); alert(j.error || "Failed to remove from watchlist"); return; }
      setSelected(new Set());
      void fetchData();
      onWatchlistMutated?.();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, watchlistId, fetchData, onWatchlistMutated]);

  const hiddenKeysSig = (data?.hiddenDefaultKeys || []).join(",");
  useEffect(() => {
    setHiddenCols(new Set(hiddenKeysSig ? hiddenKeysSig.split(",") : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenKeysSig]);
  const persistHiddenCols = useCallback(async (next: Set<string>) => {
    try {
      await fetch("/api/accounts/columns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, hiddenDefaultKeys: Array.from(next) }),
      });
    } catch {  }
  }, [actorEmail, projectId]);

  const openTagModal = useCallback((domains: string[]) => {
    const targets = Array.from(new Set(domains.filter(Boolean)));
    if (targets.length === 0) return;
    setTagTargets(targets);
    setTagModalOpen(true);
  }, []);

  const setPrimary = useCallback(async (domain: string) => {
    try {
      const res = await fetch("/api/accounts/primary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, domain, primary: true }),
      });
      const json = await res.json();
      if (!res.ok) { alert(json.error || "Failed to set primary domain"); return; }
      const next: string[] = (json.primaryDomains || []).map((d: string) => d.toLowerCase());
      const pinned = new Set(next);
      setData((prev) => prev ? {
        ...prev,
        primaryDomains: next,
        groups: prev.groups.map((g) => ({ ...g, displayDomain: pickDisplayDomain(g.domains.map((d) => d.domain), pinned) })),
      } : prev);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    }
  }, [actorEmail, projectId, setData]);

  const groups = useMemo(() => data?.groups || [], [data?.groups]);
  const updatedAt = data?.updatedAt || null;
  const columns = useMemo<LeadAccountColumn[]>(() => (data?.columns || []).filter((c) => !c.system), [data?.columns]);

  const flatRows = useMemo<AccountRow[]>(() => {
    const rows: AccountRow[] = [];
    for (const g of groups) {
      const members = g.domains;
      if (members.length === 0) continue;
      const primary = g.displayDomain || members[0].domain;
      const rep = members.find((d) => d.domain === primary) || members[0];
      const leadList: LeadRef[] = [];
      const tags: string[] = [];
      const leadStatusesSet = new Set<string>();
      const leadTitlesSet = new Set<string>();
      const campaignsSet = new Set<string>();
      let leadCount = 0;
      let verified = false;
      let dnc = false;
      let junk = false;
      let leadDerived = true;
      let score: number | null = null;
      let addedOnDb = "";
      let createdAtDb = "";
      let addedAtDb = "";
      for (const d of members) {
        leadCount += d.leadCount ?? 0;
        if (d.leadList) leadList.push(...d.leadList);
        const dAdded = String(d.addedOn || "").trim();
        if (dAdded && (!addedOnDb || dAdded < addedOnDb)) addedOnDb = dAdded;
        const dCreated = String(d.createdAt || "").trim();
        if (dCreated && (!createdAtDb || dCreated < createdAtDb)) createdAtDb = dCreated;
        const dAt = String(d.addedAt || "").trim();
        if (dAt && (!addedAtDb || dAt < addedAtDb)) addedAtDb = dAt;
        for (const t of (d.tags || [])) if (!tags.includes(t)) tags.push(t);
        for (const s of (d.leadStatuses || [])) leadStatusesSet.add(s);
        for (const t of (d.leadTitles || [])) leadTitlesSet.add(t);
        for (const c of (d.campaigns || [])) campaignsSet.add(c);
        if (d.verified) verified = true;
        if (d.dnc) dnc = true;
        if (d.junk) junk = true;
        if (!d.leadDerived) leadDerived = false;
        if (typeof d.score === "number") score = Math.max(score ?? 0, d.score);
      }
      for (const l of leadList) { const t = String(l.title || "").trim(); if (t) leadTitlesSet.add(t); }
      rows.push({
        domain: primary,
        company: rep.company || g.company,
        accountCode: rep.accountCode || members.find((d) => d.accountCode)?.accountCode || "",
        campaignName: rep.campaignName || members.find((d) => d.campaignName)?.campaignName || "",
        replyStatus: rep.replyStatus || members.find((d) => d.replyStatus)?.replyStatus || null,
        rootKey: g.rootKey,
        extras: { ...(g.extras || {}), ...(rep.extras || {}) },
        leadCount,
        leadList,
        tags,
        score,
        verified,
        dnc,
        junk,
        leadDerived,
        variantDomains: members.map((d) => d.domain).filter((d) => d !== primary),
        memberDomains: members.map((d) => d.domain),
        leadStatuses: Array.from(leadStatusesSet),
        leadTitles: Array.from(leadTitlesSet),
        campaigns: Array.from(campaignsSet),
        addedOn: addedOnDb,
        createdAt: createdAtDb,
        addedAt: addedAtDb,
      });
    }
    return rows;
  }, [groups]);

  const membersByPrimary = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of flatRows) m.set(r.domain, r.memberDomains || [r.domain]);
    return m;
  }, [flatRows]);
  const expandToMembers = useCallback((primaries: string[]): string[] => {
    const out = new Set<string>();
    for (const p of primaries) for (const d of (membersByPrimary.get(p) || [p])) out.add(d);
    return Array.from(out);
  }, [membersByPrimary]);

  const detected = useMemo<DetectedKeys>(() => detectColumnKeys(columns, flatRows[0]?.extras || {}), [columns, flatRows]);

  const distinctValuesFor = useCallback((key: string | undefined): string[] => {
    if (!key) return [];
    const set = new Set<string>();
    for (const r of flatRows) {
      const v = r.extras[key];
      if (v) set.add(String(v).trim());
    }
    return Array.from(set).sort();
  }, [flatRows]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const r of flatRows) for (const t of r.tags || []) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [flatRows]);

  const allLeadTitles = useMemo(() => {
    const set = new Set<string>();
    for (const r of flatRows) for (const t of (r.leadTitles || [])) set.add(t);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [flatRows]);
  const allLeadStatuses = useMemo(() => {
    const set = new Set<string>();
    for (const r of flatRows) for (const k of (r.leadStatuses || [])) set.add(k);
    return Array.from(set);
  }, [flatRows]);
  const allCampaigns = useMemo(() => {
    const set = new Set<string>();
    for (const r of flatRows) for (const c of (r.campaigns || [])) set.add(c);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [flatRows]);
  const humanizeStatus = (k: string): string => k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  const demoKeys = useMemo(() => {
    const candidates = new Set<string>(columns.map((c) => c.key));
    for (const c of (data?.columns || [])) candidates.add(c.key);
    for (const r of flatRows) for (const k of Object.keys(r.extras || {})) candidates.add(k);
    const labels = new Map<string, string>((data?.columns || []).map((c) => [c.key, c.label]));
    const find = (re: RegExp): string | undefined => {
      for (const k of candidates) { if (re.test(k) || re.test(labels.get(k) || "")) return k; }
      return undefined;
    };
    const category = (() => {
      for (const k of candidates) { if (/^category$/i.test(k) || /^category$/i.test(labels.get(k) || "")) return k; }
      return undefined;
    })();
    return { mau: find(/\bmau\b|monthly.?active|active.?users|website.?traffic/i), subCategory: find(/sub.?categor/i), category };
  }, [columns, flatRows, data?.columns]);

  const enriched = useMemo(() => flatRows.map((r) => {
    const finalScore = typeof r.score === "number" ? r.score : null;
    const sheetAdded = detected.addedOn ? (r.extras[detected.addedOn] || "") : "";
    const resolvedAdded = r.addedAt || sheetAdded || r.addedOn || r.createdAt || "";
    let addedTs = Date.parse(resolvedAdded);
    if (!Number.isFinite(addedTs)) { const f = formatAddedOn(resolvedAdded); addedTs = f ? Date.parse(f.iso) : NaN; }
    if (!Number.isFinite(addedTs)) addedTs = 0;
    return {
      ...r,
      finalScore,
      fitScore: parseScore(detected.fitScore ? r.extras[detected.fitScore] : undefined),
      intentScore: parseScore(detected.intentScore ? r.extras[detected.intentScore] : undefined),
      whyNewScore: parseScore(detected.whyNewScore ? r.extras[detected.whyNewScore] : undefined),
      reachScore: parseScore(detected.reachScore ? r.extras[detected.reachScore] : undefined),
      band: scoreBand(finalScore).key,
      inCampaign: (detected.inCampaign ? Boolean((r.extras[detected.inCampaign] || "").trim()) : false) || !!r.campaignName,
      addedOn: resolvedAdded,
      addedTs,
      industry: detected.industry ? r.extras[detected.industry] : "",
      employees: detected.employees ? r.extras[detected.employees] : "",
      location: detected.location ? r.extras[detected.location] : "",
      motion: detected.motion ? r.extras[detected.motion] : "",
      technologies: detected.technologies ? r.extras[detected.technologies] : "",
    };
  }), [flatRows, detected]);

  function getFilterValues(key: string | undefined): string[] {
    if (!key) return [];
    return filters[key] || [];
  }

  function toggleFilterValue(key: string | undefined, value: string) {
    if (!key) return;
    setFilters((prev) => {
      const cur = prev[key] || [];
      return { ...prev, [key]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] };
    });
  }

  function clearFilterKey(key: string | undefined) {
    if (!key) return;
    setFilters((prev) => { const next = { ...prev }; delete next[key]; return next; });
  }

  const toggleBand = (setter: React.Dispatch<React.SetStateAction<ScoreBand[]>>, v: ScoreBand) =>
    setter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));

  const selVerify = useMemo(() => {
    let anyVerified = false, anyUnverified = false, anyDnc = false, anyNonDnc = false;
    for (const r of flatRows) {
      if (selected.has(r.domain) || (r.memberDomains || []).some((d) => selected.has(d))) {
        if (r.verified) anyVerified = true; else anyUnverified = true;
        if (r.dnc) anyDnc = true; else anyNonDnc = true;
      }
    }
    return { anyVerified, anyUnverified, anyDnc, anyNonDnc };
  }, [flatRows, selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTs = addedFrom ? new Date(`${addedFrom}T00:00:00`).getTime() : null;
    const toTs = addedTo ? new Date(`${addedTo}T23:59:59.999`).getTime() : null;
    return enriched.filter((r) => {
      if (uploadScope && !uploadScope.ids.has(r.domain) && !(r.variantDomains || []).some((d) => uploadScope.ids.has(d))) return false;
      if (fromTs !== null || toTs !== null) {
        const ts = r.addedTs || 0;
        if (!ts) return false;
        if (fromTs !== null && ts < fromTs) return false;
        if (toTs !== null && ts > toTs) return false;
      }
      if (q) {
        const hay = [r.domain, ...(r.variantDomains || []), r.company, r.rootKey, ...(r.tags || []), ...Object.values(r.extras)].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (tagFilter.length && !tagFilter.some((t) => (r.tags || []).includes(t))) return false;
      if (jobRoleFilter.length && !(r.leadTitles || []).some((t) => jobRoleFilter.includes(t))) return false;
      if (leadStatusFilter.length) {
        const ls = r.leadStatuses || [];
        const matchesNone = leadStatusFilter.includes("none") && ls.length === 0;
        if (!matchesNone && !ls.some((s) => leadStatusFilter.includes(s))) return false;
      }
      if (hasEmailFilter.length) {
        const RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        const has = Object.values(r.extras || {}).some((v) => RE.test(String(v || "").trim()));
        if (!((hasEmailFilter.includes("has") && has) || (hasEmailFilter.includes("none") && !has))) return false;
      }
      if (companyLinkedinFilter.length) {
        const has = Object.values(r.extras || {}).some((v) => /linkedin\.com\/(company|school|showcase|org)/i.test(String(v || "").trim()));
        if (!((companyLinkedinFilter.includes("has") && has) || (companyLinkedinFilter.includes("none") && !has))) return false;
      }
      if (campaignFilter.length) {
        const cs = r.campaigns || [];
        const matchesNone = campaignFilter.includes("__none") && cs.length === 0;
        if (!matchesNone && !cs.some((c) => campaignFilter.includes(c))) return false;
      }
      if (sourceFilter === "uploaded" && r.leadDerived) return false;
      if (sourceFilter === "leads" && !r.leadDerived) return false;
      if (leadCoverage === "with" && (r.leadCount || 0) === 0) return false;
      if (leadCoverage === "without" && (r.leadCount || 0) > 0) return false;
      for (const [k, vals] of Object.entries(filters)) {
        if (!vals || !vals.length) continue;
        if (!vals.includes(String(r.extras[k] || "").trim())) return false;
      }
      for (const [k, range] of Object.entries(numFilters)) {
        if (!range || (!range.min && !range.max)) continue;
        const n = Number(String(r.extras[k] ?? "").replace(/[^0-9.-]/g, ""));
        if (!Number.isFinite(n)) return false;
        if (range.min && n < Number(range.min)) return false;
        if (range.max && n > Number(range.max)) return false;
      }
      const inBands = (score: number | null, bands: ScoreBand[]) => bands.length === 0 || bands.some((b) => inBand(score, b));
      if (!inBands(r.finalScore, scoreBandFilter)) return false;
      if (!inBands(r.fitScore, fitBand)) return false;
      if (!inBands(r.intentScore, intentBand)) return false;
      if (!inBands(r.whyNewScore, whyNewBand)) return false;
      if (!inBands(r.reachScore, reachBand)) return false;
      if (statusFilter === "dnc") {
        if (!r.dnc) return false;
      } else if (statusFilter === "junk") {
        if (!r.junk) return false;
      } else {
        if (r.dnc || r.junk) return false;
        if (statusFilter === "in_campaign") {
          if (!r.inCampaign) return false;
        } else if (statusFilter === "verified") {
          if (!r.verified) return false;
        } else if (statusFilter === "net_new") {
          if (r.verified) return false;
        } else if (statusFilter === "high") {
          if (r.band !== "high") return false;
        }
      }
      return true;
    });
  }, [enriched, search, filters, numFilters, tagFilter, scoreBandFilter, fitBand, intentBand, whyNewBand, reachBand, statusFilter, jobRoleFilter, leadStatusFilter, hasEmailFilter, companyLinkedinFilter, campaignFilter, sourceFilter, leadCoverage, addedFrom, addedTo, uploadScope]);

  const dncListRows = useMemo<typeof enriched>(() => {
    const entries = (data?.manualDnc || []).map((e) => normalizeDomain(String(e || ""))).filter(Boolean);
    if (entries.length === 0) return [];
    const held = new Set<string>();
    for (const r of flatRows) {
      for (const d of (r.memberDomains && r.memberDomains.length > 0 ? r.memberDomains : [r.domain])) {
        const nd = normalizeDomain(d);
        if (nd) { held.add(nd); held.add(rootKeyFor(nd)); }
      }
    }
    const seen = new Set<string>();
    const out: typeof enriched = [];
    for (const e of entries) {
      if (seen.has(e)) continue;
      seen.add(e);
      if (held.has(e) || held.has(rootKeyFor(e))) continue;
      out.push({
        domain: e,
        company: "",
        rootKey: rootKeyFor(e),
        extras: {},
        leadCount: 0,
        leadList: [],
        tags: [],
        score: null,
        verified: false,
        dnc: true,
        junk: false,
        leadDerived: false,
        listOnly: true,
        finalScore: null,
        fitScore: null,
        intentScore: null,
        whyNewScore: null,
        reachScore: null,
        band: scoreBand(null).key,
        inCampaign: false,
        addedOn: "",
        addedTs: 0,
        industry: "",
        employees: "",
        location: "",
        motion: "",
        technologies: "",
      });
    }
    return out;
  }, [data?.manualDnc, flatRows]);


  const sorted = useMemo(() => {
    const out = statusFilter === "dnc" ? [...filtered, ...dncListRows] : [...filtered];
    const mauKey = demoKeys.mau;
    const mauNum = (v: string | undefined): number | null => {
      if (!v || !String(v).trim()) return null;
      const n = Number(String(v).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) ? n : null;
    };
    switch (sort) {
      case "final_score_desc":
        out.sort((a, b) => (b.finalScore ?? -1) - (a.finalScore ?? -1));
        break;
      case "mau_desc":
        if (mauKey) out.sort((a, b) => (mauNum(b.extras[mauKey]) ?? -1) - (mauNum(a.extras[mauKey]) ?? -1));
        break;
      case "mau_asc":
        if (mauKey) out.sort((a, b) => (mauNum(a.extras[mauKey]) ?? Number.MAX_SAFE_INTEGER) - (mauNum(b.extras[mauKey]) ?? Number.MAX_SAFE_INTEGER));
        break;
      case "final_score_asc":
        out.sort((a, b) => (a.finalScore ?? 1e9) - (b.finalScore ?? 1e9));
        break;
      case "domain_asc":
        out.sort((a, b) => a.domain.localeCompare(b.domain));
        break;
      case "domain_desc":
        out.sort((a, b) => b.domain.localeCompare(a.domain));
        break;
      case "company_asc":
        out.sort((a, b) => (a.company || "").localeCompare(b.company || ""));
        break;
      case "added_desc":
        out.sort((a, b) => (b.addedTs || 0) - (a.addedTs || 0) || a.domain.localeCompare(b.domain));
        break;
      case "added_asc":
        out.sort((a, b) => (a.addedTs || 0) - (b.addedTs || 0) || a.domain.localeCompare(b.domain));
        break;
      case "leads_desc":
        out.sort((a, b) => (b.leadCount || 0) - (a.leadCount || 0));
        break;
    }
    return out;
  }, [filtered, sort, demoKeys.mau, statusFilter, dncListRows]);

  const rowVirtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => accountsScrollRef.current,
    estimateSize: () => 58,
    overscan: 12,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const virtualTotal = rowVirtualizer.getTotalSize();
  const acctScrollTarget = useRef<number | null>(null);
  useEffect(() => {
    const saved = sessionStorage.getItem(acctScrollKey);
    acctScrollTarget.current = saved ? (parseInt(saved, 10) || null) : null;
    if (saved) sessionStorage.removeItem(acctScrollKey);
  }, [acctScrollKey]);
  useEffect(() => {
    if (loading || refreshing) return;
    const target = acctScrollTarget.current;
    if (target == null) return;
    let tries = 0;
    let raf = 0;
    const apply = () => {
      const c = accountsScrollRef.current;
      if (c && c.scrollHeight - c.clientHeight >= target - 4) {
        c.scrollTop = target;
        acctScrollTarget.current = null;
        return;
      }
      if (tries++ < 90) raf = requestAnimationFrame(apply);
      else acctScrollTarget.current = null;
    };
    raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [loading, refreshing, sorted.length]);
  const virtualPadTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const virtualPadBottom = virtualRows.length > 0 ? virtualTotal - virtualRows[virtualRows.length - 1].end : virtualTotal;

  const stats = useMemo(() => {
    let total = 0, high = 0, good = 0, needs = 0, low = 0, inCampaign = 0, verified = 0, dnc = 0, junk = 0, leadDerived = 0;
    let withLeads = 0, withoutLeads = 0;
    for (const r of enriched) {
      if (r.dnc) { dnc++; continue; }
      if (r.junk) { junk++; continue; }
      total++;
      if (r.leadDerived) leadDerived++;
      if (r.band === "high") high++;
      else if (r.band === "good") good++;
      else if (r.band === "needs") needs++;
      else if (r.band === "low") low++;
      if (r.inCampaign) inCampaign++;
      if (r.verified) verified++;
      const inSource = sourceFilter === "all" || (sourceFilter === "uploaded" ? !r.leadDerived : !!r.leadDerived);
      if (inSource) { if ((r.leadCount || 0) > 0) withLeads++; else withoutLeads++; }
    }
    const netNew = Math.max(0, total - verified);
    return { total, high, good, needs, low, inCampaign, verified, netNew, dnc, junk, leadDerived, uploaded: Math.max(0, total - leadDerived), withLeads, withoutLeads };
  }, [enriched, sourceFilter]);

  const everyAccount = stats.total + stats.dnc + stats.junk;

  const filteredKeys = useMemo(() => sorted.map((r) => r.domain), [sorted]);
  const selectedVisibleCount = filteredKeys.filter((k) => selected.has(k)).length;
  const allVisibleSelected = filteredKeys.length > 0 && selectedVisibleCount === filteredKeys.length;
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected;

  function toggleAccountRow(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  function toggleAllAccountsVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) for (const k of filteredKeys) next.delete(k);
      else for (const k of filteredKeys) next.add(k);
      return next;
    });
  }
  function clearAccountSelection() { setSelected(new Set()); }
  function setUploadScope(scope: UploadScope | null) {
    setUploadScopeRaw(scope);
    setSelected(new Set());
    if (scope) setStatusFilter("all");
  }
  async function showUpload(batchId: string, label: string) {
    setScopeLoading(batchId);
    try {
      setUploadScope(await fetchUploadScope(projectId, actorEmail, batchId, label));
      setUploadsOpen(false);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Could not load that upload");
    } finally {
      setScopeLoading("");
    }
  }
  function clearAllFilters() {
    setSearch("");
    setLeadCoverage("all");
    setFilters({});
    setNumFilters({});
    setTagFilter([]);
    setScoreBandFilter([]);
    setFitBand([]);
    setIntentBand([]);
    setWhyNewBand([]);
    setReachBand([]);
    setStatusFilter("all");
    setJobRoleFilter([]);
    setLeadStatusFilter([]);
    setHasEmailFilter([]);
    setCampaignFilter([]);
    setSourceFilter(defaultSourceFilter);
  }

  function exportAccounts(scope: "selected" | "all") {
    const source = scope === "selected" ? sorted.filter((r) => selected.has(r.domain)) : sorted;
    if (source.length === 0) return;
    const statusOf = (r: typeof source[number]) => [
      r.verified ? "Verified" : "",
      r.dnc ? "DNC" : "",
      r.junk ? "Junk" : "",
      r.leadDerived ? "From lead" : "",
      r.inCampaign ? (r.campaignName ? `In campaign: ${r.campaignName}` : "In campaign") : "",
      r.replyStatus?.label || "",
    ].filter(Boolean).join(" · ");

    const exportCols = visibleDynamicCols;
    const scoreCols: Array<{ label: string; value: (r: typeof source[number]) => string }> = [];
    if (hasSubScores) {
      const shown = new Set(exportCols.map((c) => c.key));
      const add = (key: string | undefined, label: string, pick: (r: typeof source[number]) => number | null | undefined) => {
        if (!key || shown.has(key)) return;
        scoreCols.push({ label, value: (r) => { const v = pick(r); return v != null ? String(v) : ""; } });
      };
      add(detected.fitScore, "Fit Score", (r) => r.fitScore);
      add(detected.intentScore, "Intent Score", (r) => r.intentScore);
      add(detected.whyNewScore, "Why New Score", (r) => r.whyNewScore);
      add(detected.reachScore, "Reach Score", (r) => r.reachScore);
    }

    const headerRow = ["Domain", "Company", "Tags", ...exportCols.map((c) => c.label),
      ...(hasLeadCounts ? ["Total Leads"] : []), ...scoreCols.map((c) => c.label),
      ...(hasFinal ? [isDemoScore ? "Score" : "Final Score"] : []),
      "Status", "Date Imported"];
    const dataRows = source.map((r) => [
      r.domain,
      r.company || "",
      (r.tags || []).join(", "),
      ...exportCols.map((c) => r.extras?.[c.key] || ""),
      ...(hasLeadCounts ? [String(r.leadCount || 0)] : []),
      ...scoreCols.map((c) => c.value(r)),
      ...(hasFinal ? [r.finalScore != null ? String(r.finalScore) : ""] : []),
      statusOf(r),
      formatAddedOn(r.addedOn)?.iso || "",
    ]);
    const csv = [headerRow, ...dataRows].map((row) =>
      row.map((cell) => {
        const s = String(cell ?? "");
        if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
      }).join(",")
    ).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safe = (clientName || "accounts").replace(/\s+/g, "_");
    a.download = `${safe}_accounts_${scope === "selected" ? `${source.length}_selected` : `${source.length}`}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function valueOrDash(v: string | undefined | null): React.ReactNode {
    const s = (v || "").trim();
    return s ? s : <span className="text-slate-300">—</span>;
  }

  const HUMAN_LABELS_DC: Record<string, string> = {
    category: "Category", sub_category: "Sub Category", geography: "Geography",
    industry: "Industry", sub_industry: "Sub-Industry", employee_size: "Employee Size",
    employees: "Employees", location: "Location", company_linkedin: "Company LinkedIn",
    mau: "Website Traffic", store_count: "Store Count",
  };
  const humanizeDC = (k: string) => HUMAN_LABELS_DC[k] || k.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()).trim();
  const SYSTEM_LIKE_DC = useMemo(() => new Set(["domain", "company", "dnc", "rootKey"]), []);

  const allDynamicCols = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ key: string; label: string; type: "text" | "number" | "url" }> = [];
    for (const c of data?.columns || []) {
      if (c.system) continue;
      if (seen.has(c.key)) continue;
      seen.add(c.key);
      out.push({ key: c.key, label: c.label, type: c.type });
    }
    const observed = new Map<string, number>();
    for (const r of flatRows) {
      for (const [k, v] of Object.entries(r.extras || {})) {
        if (!v || !String(v).trim()) continue;
        if (SYSTEM_LIKE_DC.has(k)) continue;
        observed.set(k, (observed.get(k) || 0) + 1);
      }
    }
    for (const [k] of Array.from(observed.entries()).sort((a, b) => b[1] - a[1])) {
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ key: k, label: humanizeDC(k), type: "text" });
      if (out.length >= 40) break;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.columns, flatRows]);

  const orderedDynamicCols = useMemo(() => {
    if (accountColOrder.length === 0) return allDynamicCols;
    const idx = new Map(accountColOrder.map((k, i) => [k, i]));
    return [...allDynamicCols].sort((a, b) => (idx.get(a.key) ?? 9999) - (idx.get(b.key) ?? 9999));
  }, [allDynamicCols, accountColOrder]);
  const visibleDynamicCols = useMemo(() => orderedDynamicCols.filter((c) => !hiddenCols.has(c.key)), [orderedDynamicCols, hiddenCols]);

  const rejectedColumns = useMemo(() => {
    const out = [{ key: "company", label: "Company" }, { key: "domain", label: "Domain" }, ...allDynamicCols.map((c) => ({ key: c.key, label: c.label }))];
    const seen = new Set(out.map((c) => c.key));
    for (const r of rejectedRows) {
      for (const k of Object.keys(r.extras || {})) {
        if (seen.has(k) || SYSTEM_LIKE_DC.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: humanizeDC(k) });
      }
    }
    return out;
  }, [allDynamicCols, rejectedRows]);
  const rejectedPaneRows = useMemo(
    () => rejectedRows.map((r) => ({
      values: { company: r.company || "", domain: r.domain, ...(r.extras || {}) } as Record<string, string>,
      missing: r.missing || [],
    })),
    [rejectedRows],
  );
  const exportRejected = useCallback((rows: Array<{ values: Record<string, string>; missing: string[] }>) => {
    if (rows.length === 0) return;
    const headerRow = ["Missing columns", ...rejectedColumns.map((c) => c.label)];
    const dataRows = rows.map((r) => [r.missing.join(", "), ...rejectedColumns.map((c) => r.values[c.key] || "")]);
    downloadCsvRows([headerRow, ...dataRows], `${(clientName || "accounts").replace(/\s+/g, "_")}_rejected_accounts_${rows.length}_${new Date().toISOString().slice(0, 10)}.csv`);
  }, [rejectedColumns, clientName]);

  const reorderAccountCols = useCallback((from: number, to: number) => {
    if (from === to) return;
    const visible = orderedDynamicCols.filter((c) => !hiddenCols.has(c.key)).map((c) => c.key);
    const moved = visible.splice(from, 1)[0];
    if (moved === undefined) return;
    visible.splice(to, 0, moved);
    const hidden = orderedDynamicCols.filter((c) => hiddenCols.has(c.key)).map((c) => c.key);
    const next = [...visible, ...hidden];
    setAccountColOrder(next);
    try { window.localStorage.setItem(`acctcolorder:${projectId}`, JSON.stringify(next)); } catch {  }
  }, [orderedDynamicCols, hiddenCols, projectId]);

  const CATEGORICAL_NAME = /country|state|province|city|region|geo|location|market|category|industry|sector|vertical|platform|segment|tier|model|stage|status|\btype\b|currency|language|owner|source/i;
  const NUMERIC_NAME = /employee|headcount|head ?count|\bcount\b|\bsize\b|\bmau\b|users|revenue|funding|amount|store|outlet|\bage\b|score|salary|budget|\bcr\b|\barr\b|\bmrr\b/i;
  const colFilterKind = (c: { key: string; label: string; type: string }): "cat" | "num" | "skip" => {
    const s = `${c.label} ${c.key}`;
    if (/linkedin|url|website|domain/i.test(s)) return "skip";
    if (CATEGORICAL_NAME.test(s)) return "cat";
    if (c.type === "number" || NUMERIC_NAME.test(s)) return "num";
    return "cat";
  };
  const categoricalFilters: Array<{ label: string; detectedKey: string | undefined }> = visibleDynamicCols
    .filter((c) => colFilterKind(c) === "cat")
    .map((c) => ({ label: c.label, detectedKey: c.key }));
  const numericFilters: Array<{ label: string; key: string }> = visibleDynamicCols
    .filter((c) => colFilterKind(c) === "num")
    .map((c) => ({ label: c.label, key: c.key }));
  const hasSubScores = !!(detected.fitScore || detected.intentScore || detected.whyNewScore || detected.reachScore);
  const hasFinal = true;
  const isDemoScore = false;
  const hasLeadCounts = true;
  const hasAdded = true;

  const { widths: acctColWidths, startResize: startAcctColResize, isResizing: isAcctColResizing } = useColumnWidths(`acct-col-w:${projectId}`);
  const colWidths = useMemo(() => {
    const w: number[] = [44, 240, 160];
    for (let i = 0; i < visibleDynamicCols.length; i++) w.push(acctColWidths[visibleDynamicCols[i].key] || 160);
    if (hasLeadCounts) w.push(110);
    if (hasSubScores) w.push(72, 72, 72, 72);
    if (hasFinal) w.push(96, 120);
    if (hasAdded) w.push(120);
    w.push(48);
    return w;
  }, [visibleDynamicCols, acctColWidths, hasLeadCounts, hasSubScores, hasFinal, hasAdded]);
  const tableMinWidth = useMemo(() => colWidths.reduce((a, b) => a + b, 0), [colWidths]);

  const row2Filters: Array<{ label: string; type: "score" | "categorical"; bands?: ScoreBand[]; setBands?: React.Dispatch<React.SetStateAction<ScoreBand[]>>; detectedKey?: string }> = [];
  if (detected.intentScore) row2Filters.push({ label: "Intent Score", type: "score", bands: intentBand, setBands: setIntentBand });
  if (detected.fitScore) row2Filters.push({ label: "Fit Score", type: "score", bands: fitBand, setBands: setFitBand });
  if (detected.whyNewScore) row2Filters.push({ label: "Why New Score", type: "score", bands: whyNewBand, setBands: setWhyNewBand });
  if (detected.reachScore) row2Filters.push({ label: "Reachability", type: "score", bands: reachBand, setBands: setReachBand });

  const SCORE_OPTS = SCORE_BAND_OPTIONS.filter((o) => o.value !== "all").map((o) => ({ value: o.value, label: o.label }));
  const filterGroups: AccountFilterGroup[] = [];
  if (hasFinal) filterGroups.push({ key: "score", label: "Score", kind: "score", icon: "score", values: scoreBandFilter, options: SCORE_OPTS, onToggle: (v) => toggleBand(setScoreBandFilter, v as ScoreBand), onClear: () => setScoreBandFilter([]) });
  if (allTags.length > 0) filterGroups.push({ key: "tag", label: "Tag", kind: "select", icon: "tag", values: tagFilter, options: allTags.map((t) => ({ value: t, label: t })), onToggle: (v) => setTagFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setTagFilter([]) });
  if (allLeadTitles.length > 0) filterGroups.push({ key: "leadrole", label: "Job Role", kind: "select", icon: "text", values: jobRoleFilter, options: allLeadTitles.map((t) => ({ value: t, label: t })), onToggle: (v) => setJobRoleFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setJobRoleFilter([]) });
  if (allLeadStatuses.length > 0) filterGroups.push({ key: "leadstatus", label: "Status", kind: "select", icon: "tag", values: leadStatusFilter, options: [...allLeadStatuses.map((k) => ({ value: k, label: humanizeStatus(k) })), { value: "none", label: "No reply" }], onToggle: (v) => setLeadStatusFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setLeadStatusFilter([]) });
  filterGroups.push({ key: "has_email", label: "Email", kind: "select", icon: "text", values: hasEmailFilter, options: [{ value: "has", label: "Has email" }, { value: "none", label: "No email" }], onToggle: (v) => setHasEmailFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setHasEmailFilter([]) });
  filterGroups.push({ key: "has_company_linkedin", label: "Company LinkedIn", kind: "select", icon: "text", values: companyLinkedinFilter, options: [{ value: "has", label: "Has LinkedIn" }, { value: "none", label: "No LinkedIn" }], onToggle: (v) => setCompanyLinkedinFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setCompanyLinkedinFilter([]) });
  if (allCampaigns.length > 0) filterGroups.push({ key: "campaign", label: "Campaign", kind: "select", icon: "tag", values: campaignFilter, options: [...allCampaigns.map((c) => ({ value: c, label: c })), { value: "__none", label: "Not in a campaign" }], onToggle: (v) => setCampaignFilter((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v])), onClear: () => setCampaignFilter([]) });
  for (const fc of categoricalFilters) {
    filterGroups.push({ key: `cat:${fc.detectedKey}`, label: fc.label, kind: "select", icon: "text", values: getFilterValues(fc.detectedKey), options: distinctValuesFor(fc.detectedKey).map((v) => ({ value: v, label: v })), onToggle: (v) => toggleFilterValue(fc.detectedKey, v), onClear: () => clearFilterKey(fc.detectedKey) });
  }
  for (const nf of numericFilters) {
    const range = numFilters[nf.key] || { min: "", max: "" };
    filterGroups.push({ key: `num:${nf.key}`, label: nf.label, kind: "range", icon: "number", min: range.min, max: range.max, onRange: (p) => setNumFilters((prev) => ({ ...prev, [nf.key]: { min: range.min, max: range.max, ...p } })) });
  }
  for (const fc of row2Filters) {
    if (fc.type === "score") filterGroups.push({ key: `sub:${fc.label}`, label: fc.label, kind: "score", icon: "score", values: fc.bands || [], options: SCORE_OPTS, onToggle: (v) => fc.setBands && toggleBand(fc.setBands, v as ScoreBand), onClear: () => fc.setBands?.([]) });
  }
  const appliedFilterCount = filterGroups.filter(isAccountGroupApplied).length;

  return (
    <div className="space-y-4">
      <section>
        {(data?.columnsOutsideFormat?.length || 0) > 0 && (
          <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-900">
            <b>{data!.columnsOutsideFormat!.length}</b> column{data!.columnsOutsideFormat!.length === 1 ? "" : "s"} in the uploaded file {data!.columnsOutsideFormat!.length === 1 ? "was" : "were"} not imported — not part of the required format:{" "}
            <span className="font-semibold">{data!.columnsOutsideFormat!.join(", ")}</span>.
            <span className="text-amber-700"> Add them in Required Format if they belong, then re-sync.</span>
          </div>
        )}

        <div className="flex items-end justify-between gap-3 flex-wrap mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {verifiedOnly ? <BadgeCheck size={18} className="text-emerald-600" /> : <Building2 size={18} className="text-[#8B2E3A]" />}
              <h2 className="text-[18px] font-bold text-slate-900">{verifiedOnly ? "Verified Accounts" : "Accounts"}</h2>
              <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 rounded">{stats.total.toLocaleString()}</span>
            </div>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              {!importOnly && data?.googleSheet && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#8B2E3A]">
                  <Link2 size={9} /> {data.googleSheet.tabTitle}
                </span>
              )}
              {data?.syncError && (
                <span className="ml-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-700">
                  <AlertTriangle size={9} /> {data.syncError}
                </span>
              )}
              {updatedAt && <span className="ml-2 text-slate-400">· synced {new Date(updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-nowrap flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search account, domain, industry…" className="w-full h-9 pl-8 pr-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
            </div>
            <div className="inline-flex items-center gap-1 h-9 px-2.5 bg-white border border-slate-200 rounded-lg shrink-0" title="Filter by the date accounts were added">
              <Calendar size={13} className="text-slate-400 shrink-0" />
              <input type="date" value={addedFrom} onChange={(e) => setAddedFrom(e.target.value)} className="w-[108px] text-xs bg-transparent focus:outline-none text-slate-600" title="Date imported from" />
              <span className="text-slate-300 text-xs">–</span>
              <input type="date" value={addedTo} onChange={(e) => setAddedTo(e.target.value)} className="w-[108px] text-xs bg-transparent focus:outline-none text-slate-600" title="Date imported to" />
              {(addedFrom || addedTo) && (
                <button onClick={() => { setAddedFrom(""); setAddedTo(""); }} className="text-slate-400 hover:text-rose-600 shrink-0" title="Clear date filter"><X size={12} /></button>
              )}
            </div>
            {!scoped && (
              <UploadScopePicker projectId={projectId} actorEmail={actorEmail} kind="accounts" value={uploadScope} onChange={setUploadScope} />
            )}
            <button onClick={fetchData} disabled={refreshing} className="inline-flex items-center justify-center w-9 h-9 shrink-0 text-slate-500 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg" title="Refresh">
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            </button>
            <button
              onClick={() => exportAccounts(selected.size > 0 ? "selected" : "all")}
              disabled={stats.total === 0}
              title={selected.size > 0 ? `Export ${selected.size} selected` : "Export all visible accounts as CSV"}
              className="inline-flex items-center gap-1.5 h-9 px-3 shrink-0 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-60"
            >
              <Download size={12} /> {selected.size > 0 ? `Export ${selected.size}` : "Export"}
            </button>
            {!scoped && !readOnly && (
            <div className="relative shrink-0">
              <button onClick={() => setAddAccountsMenuOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg">
                <Plus size={12} /> Add Accounts <ChevronDown size={11} />
              </button>
              {addAccountsMenuOpen && (
                <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-lg min-w-[240px] py-1">
                  <button onClick={() => { setTemplateOpen(true); setAddAccountsMenuOpen(false); }} disabled={uploading} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-60">
                    <FileText size={12} className="text-slate-500" /> {verifiedOnly ? "Import to Verified" : "Import (required format)"}
                  </button>
                  {canManage && (
                  <button onClick={() => { setDncModalOpen(true); setAddAccountsMenuOpen(false); }} className="w-full text-left px-3 py-2 text-[12px] text-rose-700 hover:bg-rose-50 inline-flex items-center gap-2">
                    <Ban size={12} /> Do-not-contact ({data?.totals?.manualDnc ?? 0})
                  </button>
                  )}
                  <div className="border-t border-slate-100 my-1" />
                  <button
                    onClick={() => { setAddAccountsMenuOpen(false); setUploadsOpen(true); void loadUploads(); }}
                    className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"
                  >
                    <RotateCcw size={12} /> Recent uploads / undo…
                  </button>
                  {isSuperadmin && (
                  <>
                  <div className="border-t border-slate-100 my-1" />
                  <button
                    onClick={async () => {
                      setAddAccountsMenuOpen(false);
                      const total = data?.totals?.uploaded ?? 0;
                      const typed = window.prompt(`This will permanently remove all ${total.toLocaleString()} accounts for this client, disconnect any linked Google Sheet, and clear all column mappings. Meeting records are NOT affected.\n\nType DELETE to confirm:`);
                      if (typed !== "DELETE") return;
                      const res = await fetch("/api/accounts/reset", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ actor: actorEmail, projectId }),
                      });
                      const j = await res.json().catch(() => ({}));
                      if (!res.ok) { alert(j.error || "Reset failed"); return; }
                      setUploadFlash(`Removed all data for this client${j.sheetDeleted ? " (Google Sheet disconnected)" : ""}. Connect a sheet or upload a file to start over.`);
                      setUploadError("");
                      await fetchData();
                    }}
                    className="w-full text-left px-3 py-2 text-[12px] text-rose-700 hover:bg-rose-50 inline-flex items-center gap-2 font-semibold"
                  >
                    <Trash2 size={12} /> Remove all data…
                  </button>
                  </>
                  )}
                </div>
              )}
            </div>
            )}
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); }} />
          </div>
        </div>

        {uploadsOpen && (
          <>
            <div className="fixed inset-0 bg-slate-900/40 z-40" onClick={() => setUploadsOpen(false)} />
            <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[80vh] overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Recent uploads</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">Undo an upload that went in with the wrong format, then upload the corrected file.</p>
                </div>
                <button onClick={() => setUploadsOpen(false)} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><X size={16} /></button>
              </div>
              <div className="flex-1 overflow-y-auto">
                {uploadsLoading ? (
                  <p className="px-5 py-10 text-center text-sm text-slate-400">Loading…</p>
                ) : uploadsRows.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-slate-400">No uploads found for this client yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {uploadsRows.map((u) => (
                      <li key={u.batchId} className="px-5 py-3 flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-slate-900 truncate">
                            {u.fileName || (u.legacy ? "Earlier import" : u.batchId)}
                            {u.legacy && <span className="ml-2 align-middle text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">before tracking</span>}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {u.uploadedAt ? new Date(u.uploadedAt).toLocaleString() : ""}
                            {u.uploadedBy ? ` · ${u.uploadedBy}` : ""}
                          </p>
                          {u.legacy ? (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {u.added} account{u.added === 1 ? "" : "s"} first appeared at this time · file name and uploader were not recorded
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {u.rowsInFile} row{u.rowsInFile === 1 ? "" : "s"} read · {u.added} added · {u.updated} updated
                            </p>
                          )}
                          {u.headers.length > 0 && (
                            <p className="text-[10.5px] text-slate-400 mt-0.5 truncate" title={u.headers.join(", ")}>
                              columns: {u.headers.join(", ")}
                            </p>
                          )}
                          {u.undoneAt && (
                            <p className="text-[11px] text-slate-500 mt-1">
                              Undone {new Date(u.undoneAt).toLocaleString()} — {u.undoneRemoved} removed, {u.undoneRestored} restored
                            </p>
                          )}
                        </div>
                        {!u.undoneAt && (
                          <button
                            onClick={() => void showUpload(u.batchId, uploadLabel(u))}
                            disabled={scopeLoading === u.batchId}
                            className="shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-semibold text-[#8B2E3A] bg-white border border-[#8B2E3A]/30 hover:bg-[#FAEFF1] disabled:opacity-50 rounded-lg"
                          >
                            {scopeLoading === u.batchId ? "Loading…" : "Show these"}
                          </button>
                        )}
                        {u.undoneAt ? (
                          <span className="text-[10.5px] font-bold uppercase px-2 py-1 rounded bg-slate-100 text-slate-500 shrink-0">Undone</span>
                        ) : (
                          <button
                            onClick={() => void undoUpload(u.batchId, u.fileName)}
                            disabled={undoing === u.batchId}
                            className="shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-50 rounded-lg"
                          >
                            {undoing === u.batchId ? "Undoing…" : "Undo"}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}

        {uploadScope && (
          <div className="mb-3 text-xs px-3 py-2 rounded-lg border border-[#8B2E3A]/25 bg-[#FAEFF1] text-slate-700 flex items-center justify-between gap-3 flex-wrap">
            <span>
              Showing <b>{filteredKeys.length.toLocaleString()}</b> of {uploadScope.ids.size.toLocaleString()} account{uploadScope.ids.size === 1 ? "" : "s"} from <b>{uploadScope.label}</b>
              {filteredKeys.length < uploadScope.ids.size ? " (the rest are hidden by other filters, DNC or junk)" : ""}.
              {canVerify && !verifiedOnly ? " Select them and press Verify to move them to the Verified Database." : ""}
            </span>
            <span className="flex items-center gap-2 shrink-0">
              {filteredKeys.length > 0 && !allVisibleSelected && (
                <button onClick={toggleAllAccountsVisible} className="px-2.5 py-1 font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-md">Select all {filteredKeys.length.toLocaleString()}</button>
              )}
              <button onClick={() => setUploadScope(null)} className="px-2.5 py-1 font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md">Show every upload</button>
            </span>
          </div>
        )}

        {(uploadError || uploadFlash) && (
          <div className={`mb-3 text-xs px-3 py-2 rounded-lg border flex items-center justify-between gap-3 ${uploadError ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
            <span>{uploadError || uploadFlash}</span>
            {!uploadError && rejectedRows.length > 0 && (
              <button onClick={openRejected} className="shrink-0 inline-flex items-center gap-1 font-semibold text-rose-700 hover:text-rose-800 underline">
                View {rejectedRows.length} rejected
              </button>
            )}
          </div>
        )}

        {!hideStats && (
        <FlipStats kind="accounts" projectId={projectId} actor={actorEmail}>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <StatCard label="Total Accounts" value={everyAccount} pct={100} accent="violet" icon={Building2} active={statusFilter === "all"} onClick={() => setStatusFilter("all")} />
            <StatCard label="Net New Accounts" value={stats.netNew} sub={stats.verified > 0 ? `${stats.verified.toLocaleString()} verified` : ""} pct={everyAccount ? Math.round((stats.netNew / everyAccount) * 100) : 0} accent="amber" icon={UserPlus} active={statusFilter === "net_new"} onClick={() => setStatusFilter(statusFilter === "net_new" ? "all" : "net_new")} />
            <StatCard
              label="DNC"
              value={stats.dnc + dncListRows.length}
              sub={dncListRows.length > 0 ? `${stats.dnc.toLocaleString()} imported · ${dncListRows.length.toLocaleString()} on the list only` : `${(data?.totals?.manualDnc ?? 0).toLocaleString()} domains on the DNC list`}
              pct={everyAccount ? Math.round((stats.dnc / everyAccount) * 100) : 0}
              accent="rose"
              icon={Ban}
              active={statusFilter === "dnc"}
              onClick={() => setStatusFilter(statusFilter === "dnc" ? "all" : "dnc")}
            />
            <StatCard label="Junk" value={stats.junk} pct={everyAccount ? Math.round((stats.junk / everyAccount) * 100) : 0} accent="slate" icon={Trash2} active={statusFilter === "junk"} onClick={() => setStatusFilter(statusFilter === "junk" ? "all" : "junk")} />
          </div>
        </FlipStats>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 flex-nowrap">
            <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
              <button onClick={() => setFiltersModalOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                <Filter size={12} /> Filters
                {appliedFilterCount > 0 && <span className="ml-0.5 text-[10px] font-bold text-white bg-[#8B2E3A] px-1.5 py-0.5 rounded-full leading-none">{appliedFilterCount}</span>}
              </button>
              {stats.leadDerived > 0 && (
                <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white p-0.5" title="Accounts created from a lead have no uploaded account details — switch to Uploaded to see only the accounts you imported">
                  {([
                    { key: "all", label: "All", count: stats.total },
                    { key: "uploaded", label: "Uploaded", count: stats.uploaded },
                    { key: "leads", label: "From leads", count: stats.leadDerived },
                  ] as const).map((o) => (
                    <button
                      key={o.key}
                      onClick={() => setSourceFilter(o.key)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-semibold rounded-md transition-colors ${sourceFilter === o.key ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-50"}`}
                    >
                      {o.label}
                      <span className={`text-[10px] font-bold ${sourceFilter === o.key ? "text-white/80" : "text-slate-400"}`}>{o.count.toLocaleString()}</span>
                    </button>
                  ))}
                </div>
              )}
              {(stats.withLeads > 0 || stats.withoutLeads > 0) && (
                <div className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white p-0.5" title="Split the list by whether the account has any leads against it">
                  {([
                    { key: "all", label: "Any leads", count: stats.withLeads + stats.withoutLeads },
                    { key: "with", label: "With leads", count: stats.withLeads },
                    { key: "without", label: "No leads", count: stats.withoutLeads },
                  ] as const).map((o) => (
                    <button
                      key={o.key}
                      onClick={() => setLeadCoverage(o.key)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-semibold rounded-md transition-colors ${leadCoverage === o.key ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "text-slate-600 hover:bg-slate-50"}`}
                      title={o.key === "with" ? "Only accounts that have at least one lead" : o.key === "without" ? "Only accounts with no leads yet" : "Every account, with leads or not"}
                    >
                      {o.label}
                      <span className={`text-[10px] font-bold ${leadCoverage === o.key ? "text-white/80" : "text-slate-400"}`}>{o.count.toLocaleString()}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-[11.5px] text-slate-500 mr-1 hidden sm:inline whitespace-nowrap">Showing <span className="font-semibold text-slate-700">{sorted.length.toLocaleString()}</span> of {(leadCoverage === "with" ? stats.withLeads : leadCoverage === "without" ? stats.withoutLeads : sourceFilter === "uploaded" ? stats.uploaded : sourceFilter === "leads" ? stats.leadDerived : stats.total).toLocaleString()}</span>
              <div className="inline-flex items-center gap-1">
                <ArrowUpDown size={11} className="text-slate-400" />
                <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Sort by</label>
                <select value={sort} onChange={(e) => setSort(e.target.value)} className="px-2 py-1 text-[11.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A]">
                  <option value="final_score_desc">Final Score (High to Low)</option>
                  <option value="final_score_asc">Final Score (Low to High)</option>
                  <option value="domain_asc">Domain (A–Z)</option>
                  <option value="domain_desc">Domain (Z–A)</option>
                  <option value="company_asc">Company (A–Z)</option>
                  {hasLeadCounts && <option value="leads_desc">Total Leads (High to Low)</option>}
                  {demoKeys.mau && <option value="mau_desc">Website traffic (High to Low)</option>}
                  {demoKeys.mau && <option value="mau_asc">Website traffic (Low to High)</option>}
                  <option value="added_desc">Date Imported (Newest)</option>
                  <option value="added_asc">Date Imported (Oldest)</option>
                </select>
              </div>
            </div>
          </div>

          {!importOnly && viewMode === "sheet" && data?.googleSheet ? (
            <div className="p-4">
              <SheetEmbed sheetUrl={data.googleSheet.sheetUrl} spreadsheetId={data.googleSheet.spreadsheetId} tabSheetId={data.googleSheet.tabSheetId} tabTitle={data.googleSheet.tabTitle} />
            </div>
          ) : (
            <div ref={accountsScrollRef} className="overflow-auto" style={{ maxHeight: hideStats ? "calc(100vh - 210px)" : "calc(100vh - 300px)" }}>
              {loading && flatRows.length === 0 ? (
                <PageLoader label="Loading accounts" />
              ) : error ? (
                <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
              ) : sorted.length === 0 ? (
                <div className="text-center py-16 text-sm text-slate-400">
                  <Building2 size={22} className="text-slate-300 mx-auto mb-2" />
                  {stats.total > 0 ? "No accounts match the current filters." : "No accounts available yet for this client."}
                </div>
              ) : (
                <table className="w-full text-[12.5px] border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0" style={{ tableLayout: "fixed", minWidth: tableMinWidth }}>
                  <colgroup>
                    {colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
                  </colgroup>
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                    <tr>
                      <th rowSpan={hasSubScores ? 2 : 1} className="w-10 px-3 py-2.5 text-center align-bottom border-b border-slate-200">
                        {!readOnly && <input type="checkbox" checked={allVisibleSelected} ref={(el) => { if (el) el.indeterminate = someVisibleSelected; }} onChange={toggleAllAccountsVisible} className="w-3.5 h-3.5 cursor-pointer accent-[var(--select)]" />}
                      </th>
                      <th rowSpan={hasSubScores ? 2 : 1} className="px-3 py-2.5 text-left align-bottom border-b border-slate-200 w-[240px] min-w-[200px] max-w-[240px]">Account</th>
                      <th rowSpan={hasSubScores ? 2 : 1} className="px-3 py-2.5 text-left align-bottom border-b border-slate-200 whitespace-nowrap min-w-[150px]">Tags</th>
                      {visibleDynamicCols.map((c, idx) => (
                        <th
                          key={c.key}
                          rowSpan={hasSubScores ? 2 : 1}
                          draggable={!isAcctColResizing}
                          onDragStart={(e) => { acctDragColIdx.current = idx; e.dataTransfer.effectAllowed = "move"; }}
                          onDragOver={(e) => { e.preventDefault(); if (acctDragOverIdx !== idx) setAcctDragOverIdx(idx); }}
                          onDragLeave={() => setAcctDragOverIdx((v) => (v === idx ? null : v))}
                          onDrop={() => { const from = acctDragColIdx.current; acctDragColIdx.current = null; setAcctDragOverIdx(null); if (from !== null) reorderAccountCols(from, idx); }}
                          onDragEnd={() => { acctDragColIdx.current = null; setAcctDragOverIdx(null); }}
                          title="Drag to reorder column"
                          className={`relative px-3 py-2.5 text-left align-bottom border-b border-slate-200 whitespace-nowrap cursor-move select-none ${acctDragOverIdx === idx ? "bg-violet-50 border-l-2 border-l-[#8B2E3A]" : ""}`}
                        >
                          <span className="inline-flex items-center gap-1"><GripVertical size={11} className="text-slate-300 shrink-0" />{c.label}</span>
                          <span
                            onMouseDown={startAcctColResize(c.key, acctColWidths[c.key] || 160)}
                            onClick={(e) => e.stopPropagation()}
                            draggable={false}
                            onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                            title="Drag to resize column"
                            className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-[#8B2E3A]/40 z-10"
                          />
                        </th>
                      ))}
                      {hasLeadCounts && (
                        <th rowSpan={hasSubScores ? 2 : 1} className="px-3 py-2.5 text-right align-bottom border-b border-slate-200 whitespace-nowrap min-w-[100px]">Total Leads</th>
                      )}
                      {hasSubScores && (
                        <th colSpan={4} className="px-3 pt-2.5 pb-1 text-center text-[9.5px] text-slate-400 border-b border-slate-200/60 border-l border-slate-200">Scores</th>
                      )}
                      {hasFinal && (
                        <>
                          <th rowSpan={hasSubScores ? 2 : 1} className="px-4 py-2.5 text-center align-bottom border-b border-slate-200 border-l border-slate-200">{isDemoScore ? "Score" : "Final"}</th>
                          <th rowSpan={hasSubScores ? 2 : 1} className="px-3 py-2.5 text-left align-bottom border-b border-slate-200">Status</th>
                        </>
                      )}
                      {hasAdded && (
                        <th rowSpan={hasSubScores ? 2 : 1} className="px-3 py-2.5 text-left align-bottom border-b border-slate-200" title="When this account was first imported into Data Building">Date Imported</th>
                      )}
                      <th rowSpan={hasSubScores ? 2 : 1} className="w-10 px-2 py-2.5 text-center align-bottom border-b border-slate-200"></th>
                    </tr>
                    {hasSubScores && (
                      <tr>
                        <th className="px-2 pb-2 pt-1 text-center text-[9.5px] border-b border-slate-200 border-l border-slate-200">Fit</th>
                        <th className="px-2 pb-2 pt-1 text-center text-[9.5px] border-b border-slate-200">Intent</th>
                        <th className="px-2 pb-2 pt-1 text-center text-[9.5px] border-b border-slate-200">Why New</th>
                        <th className="px-2 pb-2 pt-1 text-center text-[9.5px] border-b border-slate-200">Reach</th>
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {virtualPadTop > 0 && (
                      <tr aria-hidden><td colSpan={99} style={{ height: virtualPadTop, padding: 0, border: 0 }} /></tr>
                    )}
                    {virtualRows.map((vrow) => {
                      const r = sorted[vrow.index];
                      const isSelected = selected.has(r.domain);
                      const dt = formatAddedOn(r.addedOn);
                      return (
                        <tr key={r.domain} data-index={vrow.index} ref={rowVirtualizer.measureElement} className={`group transition-colors ${isSelected ? "bg-violet-50/40" : "hover:bg-slate-50/70"}`}>
                          <td className={`relative px-3 py-3 text-center border-b border-slate-100 ${isSelected ? "before:absolute before:left-0 before:top-0 before:bottom-0 before:w-0.5 before:bg-[#8B2E3A]" : ""}`}>
                            {!readOnly && !r.listOnly && <input type="checkbox" checked={isSelected} onChange={() => toggleAccountRow(r.domain)} className="w-3.5 h-3.5 cursor-pointer accent-[var(--select)]" />}
                          </td>
                          <td className="px-3 py-3 border-b border-slate-100 w-[260px] max-w-[260px]">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <CompanyAvatar domain={r.domain} company={r.company} size={34} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap cursor-pointer group/acct" onClick={() => openAccountDetail(r.domain)} title="View account detail">
                                  <p className="text-[13px] font-semibold text-slate-900 truncate group-hover/acct:text-[#8B2E3A]">{r.company || r.domain}</p>
                                  {hasFinal && r.band === "high" && <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800"><Lightbulb size={8} /> Hot</span>}
                                  {r.inCampaign && <span title={r.campaignName ? `In campaign: ${r.campaignName}` : "In a campaign"} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-indigo-100 text-indigo-700"><Zap size={8} /> {r.campaignName || "Active"}</span>}
                                  {r.replyStatus && <span title={r.replyStatus.repliedAt ? `Replied ${new Date(r.replyStatus.repliedAt).toLocaleDateString()}` : "Replied"} className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${STATUS_TONE[r.replyStatus.tone] || STATUS_TONE.sky}`}><Mail size={8} /> {r.replyStatus.label}</span>}
                                  {r.verified && <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700"><BadgeCheck size={8} /> Verified</span>}
                                  {r.dnc && <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-rose-100 text-rose-700"><Ban size={8} /> DNC</span>}
                                  {r.leadDerived && <span title="Created from a lead — no account row was uploaded for this domain, so account columns are empty" className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600"><Users size={8} /> From lead</span>}
                                  {r.listOnly && <span title="On the do-not-contact list. Nothing has been imported for this name, so there is no account behind it — it is here so you know it is off-limits." className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">Not imported</span>}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <a href={`https://${r.domain}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-[10.5px] text-slate-500 truncate cursor-pointer hover:text-[#8B2E3A] hover:underline">{r.domain}</a>
                                  {(r.variantDomains?.length ?? 0) > 0 && (
                                    <button
                                      onClick={() => setExpandedGroups((prev) => { const n = new Set(prev); if (n.has(r.domain)) n.delete(r.domain); else n.add(r.domain); return n; })}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold text-[#8B2E3A] bg-violet-50 hover:bg-violet-100 whitespace-nowrap"
                                      title="Show grouped domains"
                                    >
                                      +{r.variantDomains!.length} domain{r.variantDomains!.length === 1 ? "" : "s"}
                                      {expandedGroups.has(r.domain) ? <ChevronUp size={9} /> : <ChevronDown size={9} />}
                                    </button>
                                  )}
                                </div>
                                {(r.variantDomains?.length ?? 0) > 0 && expandedGroups.has(r.domain) && (
                                  <div className="mt-1.5 flex flex-col gap-1">
                                    {(r.memberDomains || []).map((md) => {
                                      const isPrimary = md === r.domain;
                                      return (
                                        <div key={md} className="flex items-center gap-1.5 group/var">
                                          <button
                                            onClick={() => { if (!isPrimary && !readOnly) void setPrimary(md); }}
                                            disabled={isPrimary || readOnly}
                                            className={`inline-flex items-center gap-0.5 ${isPrimary ? "text-amber-500" : "text-slate-300 hover:text-amber-500"}`}
                                            title={isPrimary ? "Primary domain" : "Set as primary"}
                                          >
                                            <Star size={11} fill={isPrimary ? "currentColor" : "none"} />
                                          </button>
                                          <span className={`text-[10.5px] truncate ${isPrimary ? "font-semibold text-slate-700" : "text-slate-500"}`}>{md}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 border-b border-slate-100 align-middle min-w-[150px]">
                            <div className="flex items-center gap-1 flex-wrap">
                              {(r.tags || []).map((t) => (
                                <span key={t} className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[10px] font-bold ${tagChipClass(t)}`}>
                                  {t}
                                  {!readOnly && <button onClick={() => applyTags(r.memberDomains || [r.domain], [], [t])} className="opacity-60 hover:opacity-100" title={`Remove "${t}"`}><X size={9} /></button>}
                                </span>
                              ))}
                              {!readOnly ? (
                              <button onClick={() => openTagModal(r.memberDomains || [r.domain])} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold text-slate-400 hover:text-[#8B2E3A] hover:bg-violet-50 border border-dashed border-slate-200" title="Add tag">
                                <Plus size={9} />{(r.tags || []).length === 0 ? "Tag" : ""}
                              </button>
                              ) : ((r.tags || []).length === 0 && <span className="text-slate-300 text-[11.5px]">—</span>)}
                            </div>
                          </td>
                          {visibleDynamicCols.map((c) => {
                            const v = String(r.extras?.[c.key] ?? "").trim();
                            return (
                              <td key={c.key} className="px-3 py-3 border-b border-slate-100 text-slate-700 max-w-[280px] truncate min-w-[140px]" title={v}>
                                {v ? v : <span className="text-slate-300 text-[11.5px]">—</span>}
                              </td>
                            );
                          })}
                          {hasLeadCounts && (
                            <td className="px-3 py-3 text-right border-b border-slate-100 tabular-nums">
                              <LeadsCell count={r.leadCount} leads={r.leadList || []} onOpenLead={onOpenLead} />
                            </td>
                          )}
                          {hasSubScores && (
                            <>
                              <td className="px-2 py-3 text-center border-b border-slate-100 border-l border-slate-100"><ScorePill value={r.fitScore} /></td>
                              <td className="px-2 py-3 text-center border-b border-slate-100"><ScorePill value={r.intentScore} /></td>
                              <td className="px-2 py-3 text-center border-b border-slate-100"><ScorePill value={r.whyNewScore} /></td>
                              <td className="px-2 py-3 text-center border-b border-slate-100"><ScorePill value={r.reachScore} /></td>
                            </>
                          )}
                          {hasFinal && (
                            <>
                              <td className="px-4 py-3 text-center border-b border-slate-100 border-l border-slate-100"><div className="inline-flex justify-center"><FinalScoreGauge value={r.finalScore} /></div></td>
                              <td className="px-3 py-3 border-b border-slate-100"><StatusBadge value={r.finalScore} /></td>
                            </>
                          )}
                          {hasAdded && (
                            <td className="px-3 py-3 border-b border-slate-100 text-slate-600 text-[11.5px] whitespace-nowrap" title={dt?.iso}>
                              {dt ? (
                                <span className="inline-flex items-baseline gap-1">
                                  <span className="font-medium text-slate-700">{dt.primary}</span>
                                  {dt.secondary && <span className="text-slate-400 text-[10px]">{dt.secondary}</span>}
                                </span>
                              ) : <span className="text-slate-300">—</span>}
                            </td>
                          )}
                          <td className="px-2 py-3 text-center border-b border-slate-100">
                            {!readOnly && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (rowMenuDomain === r.domain) { setRowMenuDomain(null); return; }
                                const rect = e.currentTarget.getBoundingClientRect();
                                const MENU_W = 176, MENU_H = 220;
                                const openUp = window.innerHeight - rect.bottom < MENU_H + 12;
                                setRowMenuPos({
                                  top: openUp ? rect.top - 6 - MENU_H : rect.bottom + 6,
                                  left: Math.max(8, rect.right - MENU_W),
                                });
                                setRowMenuDomain(r.domain);
                              }}
                              className="p-1.5 rounded-md text-slate-400 hover:text-[#8B2E3A] hover:bg-violet-50 transition-colors"
                              title="Row actions"
                            >
                              <MoreVertical size={14} />
                            </button>
                            )}
                            {!readOnly && rowMenuDomain === r.domain && rowMenuPos && createPortal(
                              <>
                                <div className="fixed inset-0 z-[60]" onClick={() => setRowMenuDomain(null)} />
                                <div className="fixed z-[61] w-44 bg-white border border-slate-200 rounded-lg shadow-xl py-1 text-left" style={{ top: rowMenuPos.top, left: rowMenuPos.left }}>
                                  <button onClick={() => { setRowMenuDomain(null); openAccountDetail(r.domain); }} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><Eye size={12} className="text-slate-400" /> View detail</button>
                                  {canManage && (
                                    <button onClick={() => { setRowMenuDomain(null); setEditAccount(r); }} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><Pencil size={12} className="text-[#8B2E3A]" /> Edit fields</button>
                                  )}
                                  {!verifiedOnly && ((!r.verified && canVerify) || (r.verified && canRemoveVerified)) && (
                                    <button onClick={() => { setRowMenuDomain(null); verifyAccounts(expandToMembers([r.domain]), !r.verified); }} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><BadgeCheck size={12} className="text-emerald-500" /> {r.verified ? "Unverify" : "Verify"}</button>
                                  )}
                                  {!verifiedOnly && (
                                    <button onClick={() => { setRowMenuDomain(null); junkAccounts(expandToMembers([r.domain]), !r.junk); }} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2"><Trash2 size={12} className="text-slate-400" /> {r.junk ? "Remove from Junk" : "Send to Junk"}</button>
                                  )}
                                  {!watchlistId && (
                                    <button onClick={() => { setRowMenuDomain(null); addToDnc(expandToMembers([r.domain])); }} className="w-full text-left px-3 py-2 text-[12px] text-rose-700 hover:bg-rose-50 inline-flex items-center gap-2"><Ban size={12} className="text-rose-400" /> Add to DNC</button>
                                  )}
                                </div>
                              </>,
                              document.body,
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {virtualPadBottom > 0 && (
                      <tr aria-hidden><td colSpan={99} style={{ height: virtualPadBottom, padding: 0, border: 0 }} /></tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </section>

      {!readOnly && selected.size > 0 && (
        <div className="sticky bottom-4 z-30 mt-4">
          <div className="w-full bg-white/95 backdrop-blur border border-slate-200 rounded-2xl shadow-xl ring-1 ring-black/5 px-4 py-2.5 flex items-center gap-x-4 gap-y-2 flex-wrap justify-between">
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-lg bg-[#8B2E3A] text-white text-[11px] font-bold tabular-nums shrink-0">{selected.size.toLocaleString()}</span>
              <span className="text-[12.5px] font-semibold text-slate-800">account{selected.size === 1 ? "" : "s"} selected</span>
              <button onClick={clearAccountSelection} className="text-[11.5px] font-semibold text-slate-400 hover:text-slate-700 border-l border-slate-200 pl-2.5">Clear</button>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {!watchlistId && (
              <>
                <button onClick={() => openTagModal(expandToMembers(Array.from(selected)))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                  <Tag size={12} /> Add Tag
                </button>
                {!verifiedOnly && (canVerify || canRemoveVerified) && (
                  <>
                    {canVerify && selVerify.anyUnverified && (
                      <button onClick={() => verifyAccounts(expandToMembers(Array.from(selected)), true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg">
                        <BadgeCheck size={12} /> Verify
                      </button>
                    )}
                    {canRemoveVerified && selVerify.anyVerified && (
                      <button onClick={() => verifyAccounts(expandToMembers(Array.from(selected)), false)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                        Unverify
                      </button>
                    )}
                  </>
                )}
                {canRemoveVerified && verifiedOnly && (
                  <button onClick={() => verifyAccounts(expandToMembers(Array.from(selected)), false)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg">
                    <X size={12} /> Remove from Verified
                  </button>
                )}
                {!verifiedOnly && (
                  statusFilter === "junk" ? (
                    <button onClick={() => junkAccounts(expandToMembers(Array.from(selected)), false)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                      <X size={12} /> Remove from Junk
                    </button>
                  ) : (
                    <button onClick={() => junkAccounts(expandToMembers(Array.from(selected)), true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                      <Trash2 size={12} /> Send to Junk
                    </button>
                  )
                )}
                {selVerify.anyNonDnc && (
                  <button onClick={() => addToDnc(expandToMembers(Array.from(selected)))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg">
                    <Ban size={12} /> Add to DNC
                  </button>
                )}
                {selVerify.anyDnc && (
                  <button onClick={() => removeFromDnc(expandToMembers(Array.from(selected)))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
                    <X size={12} /> Remove from DNC
                  </button>
                )}
                <button onClick={() => setWatchlistPickerOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-amber-700 bg-white border border-amber-200 hover:bg-amber-50 rounded-lg">
                  <Star size={12} /> Add to Watchlist
                </button>
              </>
            )}
            {watchlistId && (
              <button onClick={() => removeFromWatchlist(expandToMembers(Array.from(selected)))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg">
                <X size={12} /> Remove from Watchlist
              </button>
            )}
            <button onClick={() => exportAccounts("selected")} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
              <Download size={12} /> Export CSV
            </button>
            {isSuperadmin && (
              <button onClick={() => askDeleteAccounts(expandToMembers(Array.from(selected)))} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg">
                <Trash2 size={12} /> Delete
              </button>
            )}
            </div>
          </div>
        </div>
      )}

      <p className="hidden">{bandLabel(scoreBandFilter[0] || "all")}</p>

      {deleteAsk && (
        <DeleteRowsModal kind="accounts" count={deleteAsk.domains.length} linkedLeads={deleteAsk.leads} busy={deleteBusy}
          onCancel={() => setDeleteAsk(null)} onConfirm={(alsoLeads) => void confirmDeleteAccounts(alsoLeads)} />
      )}

      {tagModalOpen && (
        <AccountTagModal
          targetCount={tagTargets.length}
          suggestions={allTags}
          onApply={async (tag) => { await applyTags(tagTargets, [tag], []); }}
          onClose={() => setTagModalOpen(false)}
        />
      )}

      {watchlistPickerOpen && (
        <WatchlistPickerModal
          actor={actorEmail}
          projectId={projectId}
          targetDomains={expandToMembers(Array.from(selected))}
          onClose={() => setWatchlistPickerOpen(false)}
          onAdded={() => { setWatchlistPickerOpen(false); clearAccountSelection(); onWatchlistMutated?.(); }}
        />
      )}

      {sheetModalOpen && !importOnly && (
        <LeadConnectSheetModal
          actor={actorEmail}
          projectId={projectId}
          current={data?.googleSheet || null}
          onClose={() => setSheetModalOpen(false)}
          onConnected={async () => { setSheetModalOpen(false); setSheetsRefreshKey((k) => k + 1); await fetchData(); }}
        />
      )}

      {dncModalOpen && (
        <LeadDncModal
          actor={actorEmail}
          projectId={projectId}
          initial={data?.manualDnc || []}
          totalsOnList={data?.totals?.manualDnc || 0}
          totalsMatched={data?.totals?.manualDncMatched || 0}
          onClose={() => setDncModalOpen(false)}
          onSaved={async () => { await fetchData(); }}
        />
      )}

      {templateOpen && (
        <SheetTemplateModal
          kind="accounts"
          projectId={projectId}
          actorEmail={actorEmail}
          clientName={clientName}
          onUpload={handleUpload}
          uploading={uploading}
          uploadFlash={uploadFlash}
          uploadError={uploadError}
          toVerified={verifiedOnly}
          rejectedCount={rejectedRows.length}
          onViewRejected={openRejected}
          onClose={() => setTemplateOpen(false)}
        />
      )}

      {editAccount && (
        <EditRowModal
          title="Edit account"
          subtitle={editAccount.company || editAccount.domain}
          fields={[
            { key: "domain", label: "Domain", readOnly: true },
            { key: "company", label: "Company" },
            ...allDynamicCols.map((c) => ({ key: c.key, label: c.label, type: c.type })),
          ]}
          values={{ domain: editAccount.domain, company: editAccount.company || "", ...(editAccount.extras || {}) }}
          onSave={async (updates) => {
            const res = await fetch("/api/accounts/edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, domain: editAccount.domain, updates }) });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(j.error || "Save failed");
            await fetchData();
          }}
          onClose={() => setEditAccount(null)}
        />
      )}

      {columnsModalOpen && (
        <SharedManageColumnsModal
          apiPath="/api/accounts/columns"
          scopeLabel="Accounts"
          allowNumber
          persistAllColumns
          actor={actorEmail}
          projectId={projectId}
          current={(data?.columns || []).filter((c) => !c.system) as ManageColumn[]}
          initialHidden={data?.hiddenDefaultKeys || []}
          onClose={() => setColumnsModalOpen(false)}
          onSaved={async () => { setColumnsModalOpen(false); await fetchData(); }}
        />
      )}
      {filtersModalOpen && (
        <AccountsFiltersModal
          viewLabel={verifiedOnly ? "Verified accounts" : "All accounts"}
          groups={filterGroups}
          resultCount={sorted.length}
          initialKey={filtersInitialKey}
          rejected={rejectedRows.length > 0 ? {
            label: "Rejected accounts",
            emptyHint: "Not imported — missing one or more mandatory columns. Fill these in and re-upload.",
            columns: rejectedColumns,
            rows: rejectedPaneRows,
            onExport: exportRejected,
          } : undefined}
          onClearAll={clearAllFilters}
          onClose={() => { setFiltersModalOpen(false); setFiltersInitialKey(undefined); }}
        />
      )}
    </div>
  );
}

function AccountsAddToCampaignModal({
  projectId,
  actorEmail,
  selectedDomains,
  selectedEmails,
  onClose,
  onSuccess,
}: {
  projectId: string;
  actorEmail: string;
  selectedDomains: string[];
  selectedEmails?: string[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [campaigns, setCampaigns] = useState<ClientCampaignLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [pushing, setPushing] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        const list: ClientCampaignLite[] = (data?.campaigns || []) as ClientCampaignLite[];
        setCampaigns(list.filter((c) => c.smartleadCampaignId));
      } catch {}
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [projectId]);

  async function push() {
    if (picked == null) return;
    setPushing(true);
    setResult("");
    try {
      const res = await fetch("/api/accounts/add-to-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail,
          projectId,
          smartleadCampaignId: picked,
          campaignName: campaigns.find((c) => c.smartleadCampaignId === picked)?.name || "",
          domains: selectedDomains,
          ...(selectedEmails && selectedEmails.length > 0 ? { emails: selectedEmails } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult(data.error || "Push failed");
        return;
      }
      const r = data.result || {};
      const added = r.upload_count ?? r.total_leads ?? data.pushed ?? 0;
      const dupes = r.already_added_to_campaign ?? r.duplicate_count ?? 0;
      setResult(`Matched ${data.matchedDomains}/${data.requestedDomains} domains · pushed ${data.pushed} leads (${added} new, ${dupes} duplicates).`);
      onSuccess();
    } catch (e) {
      setResult(e instanceof Error ? e.message : "Failed");
    } finally {
      setPushing(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Add accounts to campaign</h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">{selectedDomains.length} account{selectedDomains.length === 1 ? "" : "s"} · leads matched by email domain from this client&apos;s leads list.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="p-5">
          {loading ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : campaigns.length === 0 ? (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-[12px] text-slate-500">No linked campaigns for this client yet. Create one from the Campaigns tab first.</div>
          ) : (
            <ul className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <label className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer ${picked === c.smartleadCampaignId ? "bg-violet-50" : "hover:bg-slate-50"}`}>
                    <input type="radio" name="campaign" checked={picked === c.smartleadCampaignId} onChange={() => setPicked(c.smartleadCampaignId)} className="accent-[var(--select)]" />
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-slate-900 truncate">{c.name}</p>
                      <p className="text-[10.5px] text-slate-500">Campaign #{c.smartleadCampaignId} {c.status && `· ${c.status}`}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {result && <div className={`mt-3 px-3 py-2 rounded-lg text-[12px] ${result.includes("pushed") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>{result}</div>}
        </div>
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
          <button onClick={push} disabled={picked == null || pushing || campaigns.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-lg">
            {pushing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
            {pushing ? "Pushing…" : "Push to Campaign"}
          </button>
        </div>
      </div>
    </>
  );
}
type DailyGrowthSeries = {
  date: string;
  totalRows: number;
  uniqueDomains: number;
  newRows: number;
  newDomains: number;
  newDomainsList: string[];
  newRowsList: string[];
  listAvailable?: boolean;
  isFilled?: boolean;
};

function DailyGrowthPanel({ projectId, refreshKey }: { projectId: string; refreshKey: string | null }) {
  const [series, setSeries] = useState<DailyGrowthSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [days, setDays] = useState<7 | 14 | 30>(14);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/portal/accounts/daily?projectId=${encodeURIComponent(projectId)}&days=${days}`, { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) { setError(json.error || "Failed to load daily growth"); return; }
        setSeries(json.series || []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, days, refreshKey]);

  const today = series[series.length - 1];
  const yesterday = series[series.length - 2];
  const sumWindow = series.reduce((s, d) => s + d.newDomains, 0);
  const maxDelta = Math.max(1, ...series.map((d) => d.newDomains));

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <UploadCloud size={14} />
          </span>
          <div>
            <h2 className="text-[14px] font-semibold text-slate-800">Daily Growth</h2>
            <p className="text-[11px] text-slate-500">
              New unique domains added since the previous day.
            </p>
          </div>
        </div>
        <div className="inline-flex items-center bg-slate-100 rounded-md p-0.5">
          {([7, 14, 30] as const).map((d) => {
            const active = days === d;
            return (
              <button
                key={d}
                onClick={() => setDays(d)}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all ${
                  active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {d}d
              </button>
            );
          })}
        </div>
      </div>

      <div className={`px-4 py-3 grid grid-cols-3 gap-3 ${sumWindow > 0 || error || series.length === 0 ? "border-b border-slate-100" : ""}`}>
        <GrowthStat label="Added today"   value={today?.newDomains ?? 0} accent="violet" />
        <GrowthStat label="Yesterday"     value={yesterday?.newDomains ?? 0} />
        <GrowthStat label={`Last ${days}d`} value={sumWindow} accent="emerald" />
      </div>

      {(error || (loading && series.length === 0) || series.length === 0 || sumWindow > 0) && (
        <div className="px-4 py-3">
          {error ? (
            <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
          ) : loading && series.length === 0 ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-400">
              <Loader2 size={12} className="animate-spin mr-1.5" /> Loading…
            </div>
          ) : series.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No history yet. Upload or sync a sheet to start tracking daily growth.</p>
          ) : (
            <>
              <div className="flex items-end gap-1 h-24 mb-2">
                {series.map((d) => {
                  const h = Math.round((d.newDomains / maxDelta) * 100);
                  const isToday = d === today;
                  return (
                    <div key={d.date} className="flex-1 min-w-0 flex flex-col items-center justify-end group">
                      <div
                        className={`w-full rounded-t transition-all ${
                          d.newDomains === 0 ? "bg-slate-200" : isToday ? "bg-[#8B2E3A]" : "bg-violet-300 group-hover:bg-violet-400"
                        }`}
                        style={{ height: `${Math.max(4, h)}%` }}
                        title={`${d.date} · +${d.newDomains} new (total ${d.uniqueDomains})`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-7 gap-1 text-[9px] text-slate-400 tabular-nums text-center">
                {series.filter((_, i, arr) => i === 0 || i === arr.length - 1 || i % Math.max(1, Math.floor(arr.length / 6)) === 0).slice(0, 7).map((d) => (
                  <span key={d.date}>{d.date.slice(5)}</span>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <NewEntriesList series={series} />
    </section>
  );
}

function NewEntriesList({ series }: { series: DailyGrowthSeries[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const daysWithAdds = useMemo(
    () => series.filter((d) => d.newDomains > 0).slice().reverse(),
    [series],
  );
  if (daysWithAdds.length === 0) return null;
  const anyMissingList = daysWithAdds.some((d) => !d.listAvailable && d.newDomains > 0);

  function toggle(date: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }

  return (
    <div className="border-t border-slate-100">
      <div className="px-4 pt-3 pb-1.5 flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">New Entries</p>
        <span className="text-[10px] text-slate-400 tabular-nums">{daysWithAdds.length} {daysWithAdds.length === 1 ? "day" : "days"} with additions</span>
      </div>
      {anyMissingList && (
        <p className="px-4 pb-2 text-[10.5px] text-amber-700 bg-amber-50/70 border-y border-amber-100 mb-1 pt-2">
          Per-domain tracking started after the first baseline sync. Counts are accurate, but individual entries from earlier days aren&apos;t listed.
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {daysWithAdds.map((d) => {
          const isOpen = expanded.has(d.date);
          const items = d.newDomainsList.length > 0 ? d.newDomainsList : d.newRowsList;
          const preview = items.slice(0, 3).join(", ");
          const extra = items.length > 3 ? items.length - 3 : 0;
          return (
            <li key={d.date}>
              <button
                onClick={() => toggle(d.date)}
                className="w-full text-left px-4 py-2.5 flex items-start gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="shrink-0 w-12 text-center">
                  <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 leading-none">{new Date(`${d.date}T00:00:00`).toLocaleDateString("en-US", { month: "short" })}</p>
                  <p className="text-[14px] font-bold tabular-nums text-slate-900 leading-tight mt-0.5">{new Date(`${d.date}T00:00:00`).getDate()}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-slate-900">
                    <span className="text-[#8B2E3A]">+{d.newDomains}</span> new {d.newDomains === 1 ? "domain" : "domains"}
                    {d.newRows !== d.newDomains && <span className="text-slate-500 font-normal"> · {d.newRows} {d.newRows === 1 ? "row" : "rows"}</span>}
                    {!d.listAvailable && d.newDomains > 0 && (
                      <span className="ml-2 text-[9.5px] font-normal text-amber-600">names not tracked</span>
                    )}
                  </p>
                  {items.length > 0 && (
                    <p className="text-[10.5px] text-slate-500 mt-0.5 truncate font-mono">
                      {preview}
                      {extra > 0 && <span className="text-slate-400 not-italic"> · +{extra} more</span>}
                    </p>
                  )}
                </div>
                {items.length > 0 && (
                  <ChevronDown size={13} className={`shrink-0 mt-1 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                )}
              </button>
              {isOpen && items.length > 0 && (
                <div className="px-4 pb-3 pl-[4.25rem]">
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
                    {items.map((item) => (
                      <li key={item} className="text-[11.5px] font-mono text-slate-700 truncate flex items-center gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-[#8B2E3A]/60 shrink-0" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function GrowthStat({ label, value, accent }: { label: string; value: number; accent?: "violet" | "emerald" }) {
  const accentCls = accent === "violet" ? "text-[#8B2E3A]" : accent === "emerald" ? "text-emerald-700" : "text-slate-900";
  return (
    <div className="bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 leading-none">{label}</p>
      <p className={`text-[18px] font-bold tabular-nums leading-tight mt-1 ${accentCls}`}>
        {value > 0 && <span className="text-[12px] mr-0.5">+</span>}
        {value.toLocaleString()}
      </p>
    </div>
  );
}

type LeadTab = { title: string; sheetId: number; rowCount: number; columnCount: number };

type AccountsPreviewColumn = {
  key: string;
  label: string;
  type: "text" | "number" | "url";
  sourceHeader: string;
  system?: boolean;
  custom?: boolean;
};

type SheetField = { header: string; include: boolean; label: string; type: "text" | "number" | "url"; role: "domain" | "company" | "none" };

function guessFieldType(h: string): "text" | "number" | "url" {
  if (/linkedin|url|website|link|http/i.test(h)) return "url";
  if (/count|size|mau|revenue|employees|number|amount|score|funding|valuation/i.test(h)) return "number";
  return "text";
}

function LeadConnectSheetModal({ actor, projectId, current, onClose, onConnected }: {
  actor: string;
  projectId: string;
  current: LeadGoogleSheetMeta | null;
  onClose: () => void;
  onConnected: () => Promise<void> | void;
}) {
  const [step, setStep] = useState<"url" | "tab" | "map">("url");
  const [sheetUrl, setSheetUrl] = useState(current?.sheetUrl || "");
  const [spreadsheetId, setSpreadsheetId] = useState(current?.spreadsheetId || "");
  const [tabs, setTabs] = useState<LeadTab[] | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>(current?.tabTitle || "");
  const [loadingTabs, setLoadingTabs] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [samplePreview, setSamplePreview] = useState<Record<string, unknown>>({});
  const [fields, setFields] = useState<SheetField[]>([]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState("");
  const [success, setSuccess] = useState("");

  async function loadTabs() {
    setError(""); setErrorHint(""); setSuccess(""); setTabs(null); setLoadingTabs(true);
    try {
      const res = await fetch("/api/accounts/connect-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, sheetUrl }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to read sheet");
        if (json.hint) setErrorHint(json.hint);
        return;
      }
      setSpreadsheetId(json.spreadsheetId);
      setTabs(json.tabs || []);
      if (!selectedTab && json.tabs?.length) setSelectedTab(json.tabs[0].title);
      setStep("tab");
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setLoadingTabs(false); }
  }

  async function loadPreview() {
    if (!selectedTab) return;
    setPreviewLoading(true);
    setError(""); setErrorHint("");
    try {
      const res = await fetch("/api/accounts/preview-tab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, sheetUrl, spreadsheetId, tabTitle: selectedTab }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to read tab");
        if (json.hint) setErrorHint(json.hint);
        return;
      }
      const hdrs: string[] = json.headers || [];
      const cat: AccountsPreviewColumn[] = json.columns || [];
      const domainHeader = cat.find((c) => c.key === "domain")?.sourceHeader || "";
      const companyHeader = cat.find((c) => c.key === "company")?.sourceHeader || "";
      setHeaders(hdrs);
      setSamplePreview(json.samplePreview || {});
      setFields(hdrs.map((h) => ({
        header: h,
        include: true,
        label: h,
        type: guessFieldType(h),
        role: h === domainHeader ? "domain" : h === companyHeader ? "company" : "none",
      })));
      setStep("map");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally { setPreviewLoading(false); }
  }

  function patchField(header: string, patch: Partial<SheetField>) {
    setFields((prev) => prev.map((f) => (f.header === header ? { ...f, ...patch } : f)));
  }
  function setFieldRole(header: string, role: SheetField["role"]) {
    setFields((prev) => prev.map((f) => {
      if (f.header === header) return { ...f, role, include: true };
      if (role !== "none" && f.role === role) return { ...f, role: "none" };
      return f;
    }));
  }

  async function connect() {
    setError(""); setErrorHint(""); setSuccess(""); setSaving(true);
    try {
      const tabMeta = tabs?.find((t) => t.title === selectedTab);
      const included = fields.filter((f) => f.include);
      const domainField = included.find((f) => f.role === "domain");
      const companyField = included.find((f) => f.role === "company");
      const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "field";
      const columnOverrides: Record<string, string> = {};
      if (domainField) columnOverrides["domain"] = domainField.header;
      if (companyField) columnOverrides["company"] = companyField.header;
      const used = new Set<string>(["domain", "company"]);
      const userColumns: Array<{ key: string; label: string; type: "text" | "number" | "url"; sourceHeader: string }> = [];
      for (const f of included.filter((f) => f.role === "none")) {
        let key = slug(f.label); let k = key; let i = 2;
        while (used.has(k)) { k = `${key}_${i++}`; }
        used.add(k);
        userColumns.push({ key: k, label: f.label.trim() || f.header, type: f.type, sourceHeader: f.header });
        columnOverrides[k] = f.header;
      }
      const res = await fetch("/api/accounts/save-tab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, sheetUrl, spreadsheetId, tabTitle: selectedTab, tabSheetId: tabMeta?.sheetId, columnOverrides, userColumns }),
      });
      let json: { error?: string; detectedHeaders?: string[]; uploaded?: number } = {};
      try { json = await res.json(); } catch {}
      if (!res.ok) {
        const hdrs = Array.isArray(json.detectedHeaders) ? ` Headers seen: ${json.detectedHeaders.join(", ")}` : "";
        setError(`${json.error || `HTTP ${res.status}`}${hdrs}`);
        setSaving(false);
        return;
      }
      setSuccess(`Synced ${json.uploaded ?? 0} rows from "${selectedTab}". Imported ${included.length} of ${fields.length} columns.`);
      await onConnected();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
      setSaving(false);
    }
  }

  const domainMapped = fields.some((f) => f.role === "domain" && f.include);
  const canSync = !!selectedTab && domainMapped;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center"><Link2 size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Connect Google Sheet · Accounts</h2>
              <p className="text-[11px] text-slate-500">
                {step === "url" && "Step 1 of 3 · Paste the sheet link"}
                {step === "tab" && "Step 2 of 3 · Pick the tab"}
                {step === "map" && "Step 3 of 3 · Confirm the column mapping"}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"><X size={15} /></button>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/40 flex items-center gap-2">
          {(["url", "tab", "map"] as const).map((s, idx) => {
            const reached = step === s || (step === "tab" && s === "url") || (step === "map" && s !== undefined);
            const active = step === s;
            return (
              <div key={s} className="flex items-center gap-2 flex-1">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${active ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : reached ? "bg-[#FAEFF1] text-[#8B2E3A]" : "bg-slate-200 text-slate-500"}`}>{idx + 1}</span>
                <span className={`text-[11px] font-semibold ${active ? "text-slate-900" : reached ? "text-slate-600" : "text-slate-400"}`}>
                  {s === "url" ? "Sheet URL" : s === "tab" ? "Pick tab" : "Map columns"}
                </span>
                {idx < 2 && <span className="flex-1 h-px bg-slate-200" />}
              </div>
            );
          })}
        </div>

        <div className="px-5 py-4 space-y-4 flex-1 overflow-y-auto">
          {step === "url" && (
            <>
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Paste sheet URL</label>
                <p className="text-[11px] text-slate-500 mt-0.5 mb-2">
                  The sheet can be either <span className="font-semibold">restricted to @thyleads.com</span> or shared with{" "}
                  <span className="font-semibold">anyone with the link</span>. We&apos;ll auto-pick whichever works.
                </p>
                <div className="flex gap-2">
                  <input
                    value={sheetUrl}
                    onChange={(e) => setSheetUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/…"
                    className="flex-1 px-3 py-2 text-[12.5px] font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
                  />
                  <button onClick={loadTabs} disabled={loadingTabs || !sheetUrl.trim()} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors disabled:opacity-50">
                    {loadingTabs ? <Loader2 size={12} className="animate-spin" /> : null} Load tabs
                  </button>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-[11px] text-slate-600">
                <p className="font-semibold text-slate-700 mb-1">Required field:</p>
                <p><span className="font-mono text-slate-900">Domain</span> — must map to a column. Headers like Website / URL / Site auto-detect. You&apos;ll confirm the mapping in step 3.</p>
              </div>
            </>
          )}

          {step === "tab" && tabs && (
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pick a tab</label>
              <p className="text-[11px] text-slate-500 mt-0.5 mb-2">{tabs.length} {tabs.length === 1 ? "tab" : "tabs"} found in this sheet.</p>
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {tabs.map((t) => (
                  <button key={t.title} onClick={() => setSelectedTab(t.title)} className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 ${selectedTab === t.title ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:bg-slate-50"}`}>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${selectedTab === t.title ? "border-[var(--select)] bg-[var(--select-fill)]" : "border-slate-300"}`} />
                      <span className="text-[13px] font-semibold text-slate-900 truncate">{t.title}</span>
                    </span>
                    <span className="text-[10px] text-slate-500 tabular-nums shrink-0">{t.rowCount} rows{t.columnCount ? ` · ${t.columnCount} cols` : ""}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === "map" && (
            <>
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-[11.5px] text-slate-600 leading-relaxed">
                <p className="font-semibold text-slate-800 mb-1">Choose which columns to import</p>
                <p>These are <b>your sheet&apos;s own columns</b> — tick the ones you want, rename them if you like, and mark exactly one as the <b>Domain</b>. <b>Domain is required</b> — every row needs a domain to be saved.</p>
              </div>
              {!domainMapped && (
                <div className="text-[12px] px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 flex items-start gap-2">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  <span>Mark one column as <b>Domain</b> (in the role dropdown) before syncing.</span>
                </div>
              )}
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{fields.filter((f) => f.include).length} of {fields.length} columns selected</span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setFields((prev) => prev.map((f) => ({ ...f, include: true })))} className="text-[10.5px] font-semibold text-[#8B2E3A] hover:underline">Select all</button>
                  <button onClick={() => setFields((prev) => prev.map((f) => (f.role === "domain" ? f : { ...f, include: false })))} className="text-[10.5px] font-semibold text-slate-500 hover:underline">Clear</button>
                </div>
              </div>
              <div className="space-y-1.5">
                {fields.map((f) => {
                  const sample = String(samplePreview[f.header] ?? "");
                  return (
                    <div key={f.header} className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors ${f.include ? (f.role === "domain" ? "border-[var(--select-border)] bg-violet-50/40" : "border-slate-200 bg-white") : "border-slate-200 bg-slate-50/60 opacity-60"}`}>
                      <button type="button" onClick={() => patchField(f.header, { include: !f.include })} className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${f.include ? "bg-[var(--select-fill)] border-[var(--select-border)]" : "border-slate-300 bg-white"}`} aria-label={f.include ? "Exclude column" : "Include column"}>
                        {f.include && <Check size={10} className="text-white" strokeWidth={3} />}
                      </button>
                      <div className="min-w-0 w-[30%]">
                        <p className="text-[12.5px] font-semibold text-slate-800 truncate" title={f.header}>{f.header}</p>
                        {sample && <p className="text-[10px] text-slate-400 truncate" title={sample}>e.g. {sample}</p>}
                      </div>
                      <input value={f.label} onChange={(e) => patchField(f.header, { label: e.target.value })} disabled={!f.include} placeholder="Field label" className="flex-1 min-w-0 px-2.5 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] disabled:bg-slate-100 disabled:text-slate-400" />
                      <select value={f.type} onChange={(e) => patchField(f.header, { type: e.target.value as SheetField["type"] })} disabled={!f.include} className="px-2 py-1.5 text-[11.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] disabled:bg-slate-100 shrink-0">
                        <option value="text">Text</option>
                        <option value="number">Number</option>
                        <option value="url">URL</option>
                      </select>
                      <select value={f.role} onChange={(e) => setFieldRole(f.header, e.target.value as SheetField["role"])} className={`px-2 py-1.5 text-[11.5px] font-semibold rounded-lg border focus:outline-none focus:border-[#8B2E3A] shrink-0 ${f.role === "domain" ? "border-[var(--select-border)] text-[var(--select)] bg-violet-50" : f.role === "company" ? "border-slate-300 text-slate-700 bg-slate-50" : "border-slate-200 bg-white text-slate-500"}`}>
                        <option value="none">Field</option>
                        <option value="domain">Domain ★</option>
                        <option value="company">Company</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {error && (
            <div className="text-[12px] px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">
              <p>{error}</p>
              {errorHint && <p className="text-[11px] text-rose-700/80 mt-1">{errorHint}</p>}
            </div>
          )}
          {success && <div className="text-[12px] px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">{success}</div>}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2">
          <div>
            {step !== "url" && (
              <button
                onClick={() => setStep(step === "map" ? "tab" : "url")}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
              >
                ← Back
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Cancel</button>
            {step === "url" && (
              <button onClick={loadTabs} disabled={loadingTabs || !sheetUrl.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 rounded-lg">
                {loadingTabs ? <Loader2 size={12} className="animate-spin" /> : null} Continue →
              </button>
            )}
            {step === "tab" && (
              <button onClick={loadPreview} disabled={previewLoading || !selectedTab} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 rounded-lg">
                {previewLoading ? <Loader2 size={12} className="animate-spin" /> : null} Continue →
              </button>
            )}
            {step === "map" && (
              <button onClick={connect} disabled={saving || !canSync} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 rounded-lg" title={!canSync ? "Map the Domain column first" : "Sync now"}>
                {saving ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                {saving ? "Syncing…" : "Connect & sync"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function LeadDncModal({ actor, projectId, initial, totalsOnList, totalsMatched, onClose, onSaved }: {
  actor: string;
  projectId: string;
  initial: string[];
  totalsOnList: number;
  totalsMatched: number;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [text, setText] = useState(initial.join("\n"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");

  async function save() {
    setSaving(true); setError(""); setFlash("");
    try {
      const res = await fetch("/api/accounts/dnc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, raw: text }),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Save failed"); return; }
      setFlash(`Saved ${json.count} domains`);
      await onSaved();
      window.dispatchEvent(new CustomEvent("thyleads:accounts-changed", { detail: { projectId } }));
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-rose-50 text-rose-600 flex items-center justify-center"><Ban size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">DNC List for this Client</h2>
              <p className="text-[11px] text-slate-500">{totalsOnList} on list · {totalsMatched} matched in current sheet.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"><X size={15} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"One domain per line\nmamaearth.co\nnykaa.com"}
            rows={10}
            className="w-full px-3 py-2 text-[12.5px] font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10 resize-y"
          />
          <div className="text-[11px] text-slate-500 flex items-center gap-2">
            <ListX size={11} className="text-slate-400" />
            Matches root domain too — adding <span className="font-mono">mamaearth.co</span> will also exclude <span className="font-mono">mamaearth.ae</span>.
          </div>
          {error && <div className="text-[12px] px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{error}</div>}
          {flash && <div className="text-[12px] px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">{flash}</div>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Close</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50 rounded-lg transition-colors">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save DNC List
          </button>
        </div>
      </div>
    </div>
  );
}

const ACCOUNT_COLUMN_CATALOG: LeadAccountColumn[] = [
  { key: "company_linkedin", label: "Company LinkedIn", type: "url", needles: ["linkedin", "li url", "company linkedin"] },
  { key: "mau", label: "Website traffic", type: "number", needles: ["website traffic", "monthly visits", "mau", "monthly active users"] },
  { key: "employee_size", label: "Employee Size", type: "text", needles: ["employee size", "employees", "headcount", "company size"] },
  { key: "industry", label: "Industry", type: "text", needles: ["industry", "sector"] },
  { key: "sub_industry", label: "Sub-Industry", type: "text", needles: ["sub industry", "sub-industry", "subindustry"] },
  { key: "store_count", label: "Store Count", type: "number", needles: ["store count", "stores", "outlets", "locations"] },
];

function ManageColumnsModal({ actor, projectId, current, onClose, onSaved }: {
  actor: string;
  projectId: string;
  current: LeadAccountColumn[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const initialNonSystem = current.filter((c) => !c.system);
  const [selected, setSelected] = useState<LeadAccountColumn[]>(initialNonSystem);
  const [customLabel, setCustomLabel] = useState("");
  const [customType, setCustomType] = useState<"text" | "number" | "url">("text");
  const [customNeedles, setCustomNeedles] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const enabledKeys = new Set(selected.map((c) => c.key));

  function toggleCatalog(col: LeadAccountColumn) {
    setSelected((prev) => {
      if (prev.some((c) => c.key === col.key)) return prev.filter((c) => c.key !== col.key);
      return [...prev, { ...col }];
    });
  }

  function removeColumn(key: string) {
    setSelected((prev) => prev.filter((c) => c.key !== key));
  }

  function addCustom() {
    const label = customLabel.trim();
    if (!label) return;
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!key) return;
    if (enabledKeys.has(key)) { setErr("That column already exists."); return; }
    const needles = customNeedles
      .split(",")
      .map((n) => n.trim().toLowerCase())
      .filter(Boolean);
    setSelected((prev) => [...prev, {
      key,
      label,
      type: customType,
      needles: needles.length > 0 ? needles : [label.toLowerCase()],
      custom: true,
    }]);
    setCustomLabel("");
    setCustomNeedles("");
    setCustomType("text");
    setErr("");
  }

  async function save() {
    setSaving(true);
    setErr("");
    try {
      const res = await fetch("/api/accounts/columns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, columns: selected }),
      });
      const json = await res.json();
      if (!res.ok) { setErr(json.error || "Failed to save columns"); return; }
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">Manage Columns</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Domain and Company are always included. Toggle which extras to track for this client.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <section>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-2">Catalog</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ACCOUNT_COLUMN_CATALOG.map((col) => {
                const on = enabledKeys.has(col.key);
                return (
                  <button
                    key={col.key}
                    onClick={() => toggleCatalog(col)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors ${
                      on
                        ? "bg-violet-50 border-violet-200 text-violet-900"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold truncate">{col.label}</p>
                      <p className="text-[10px] text-slate-500 truncate">type: {col.type}</p>
                    </div>
                    <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ml-2 ${on ? "bg-[var(--select-fill)] border-[var(--select-border)]" : "border-slate-300"}`}>
                      {on && <Check size={10} className="text-white" strokeWidth={3} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {selected.filter((c) => c.custom).length > 0 && (
            <section>
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-2">Custom Columns</p>
              <ul className="space-y-1.5">
                {selected.filter((c) => c.custom).map((c) => (
                  <li key={c.key} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-slate-800 truncate">{c.label}</p>
                      <p className="text-[10px] text-slate-500 truncate">type: {c.type} · match: {(c.needles || []).join(", ") || c.label.toLowerCase()}</p>
                    </div>
                    <button onClick={() => removeColumn(c.key)} className="text-rose-600 hover:text-rose-800 p-1" title="Remove">
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-2">Add Custom Column</p>
            <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Label (e.g. ARR)"
                  className="sm:col-span-2 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#8B2E3A]"
                />
                <select
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value as "text" | "number" | "url")}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#8B2E3A]"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="url">URL</option>
                </select>
              </div>
              <input
                type="text"
                value={customNeedles}
                onChange={(e) => setCustomNeedles(e.target.value)}
                placeholder="Match sheet headers (comma-separated). Leave empty to match the label."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#8B2E3A]"
              />
              <button
                onClick={addCustom}
                disabled={!customLabel.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg transition-colors disabled:opacity-50"
              >
                <Plus size={12} /> Add column
              </button>
            </div>
          </section>

          {err && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">{err}</p>}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500">{selected.length} extra {selected.length === 1 ? "column" : "columns"} enabled · resync the sheet to populate values.</p>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors">Cancel</button>
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg transition-colors disabled:opacity-60"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save columns
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LeadsCell({ count, leads, onOpenLead }: { count: number; leads: LeadRef[]; onOpenLead: (id: string) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const show = () => {
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(r.right - 270, window.innerWidth - 278)), top: r.bottom + 4 });
  };
  const scheduleHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setPos(null), 140);
  };

  if (count <= 0) return <span className="text-slate-300 text-[11.5px]">—</span>;

  return (
    <span ref={ref} className="relative inline-block" onMouseEnter={show} onMouseLeave={scheduleHide}>
      <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-md text-[11.5px] font-bold bg-[#8B2E3A]/10 text-[#8B2E3A] cursor-pointer hover:bg-[#8B2E3A]/20">{count.toLocaleString()}</span>
      {pos && leads.length > 0 && createPortal(
        <div
          style={{ position: "fixed", left: pos.left, top: pos.top, width: 270 }}
          className="z-[80] bg-white border border-slate-200 rounded-lg shadow-2xl py-1 text-left"
          onMouseEnter={() => { if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; } }}
          onMouseLeave={scheduleHide}
        >
          <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">{count} lead{count === 1 ? "" : "s"} · click to open</p>
          <div className="max-h-[280px] overflow-y-auto py-1">
            {leads.slice(0, 50).map((l) => (
              <button key={l.id} onClick={() => onOpenLead(l.id)} className="w-full text-left px-3 py-1.5 hover:bg-violet-50 group/lead">
                <span className="block text-[12px] font-semibold text-slate-800 group-hover/lead:text-[#8B2E3A] truncate">{l.name}</span>
                {l.title && <span className="block text-[10.5px] text-slate-500 truncate">{l.title}</span>}
              </button>
            ))}
            {count > 50 && <p className="px-3 py-1.5 text-[10.5px] text-slate-400">+{(count - 50).toLocaleString()} more on the Leads page</p>}
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

function AccountTagModal({ targetCount, suggestions, onApply, onClose }: {
  targetCount: number;
  suggestions: string[];
  onApply: (tag: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const apply = async (tag: string) => {
    const t = tag.trim();
    if (!t || busy) return;
    setBusy(true);
    try { await onApply(t); onClose(); }
    finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">Add tag</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Applying to {targetCount} account{targetCount === 1 ? "" : "s"}. Type any label, e.g. &ldquo;High Priority&rdquo;.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center gap-2">
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") apply(value); }} placeholder="Enter a tag…" className="flex-1 px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
            <button onClick={() => apply(value)} disabled={!value.trim() || busy} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50">{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}Apply</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["High Priority", "Medium Priority", "Low Priority"].map((q) => (
              <button key={q} onClick={() => setValue(q)} className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${tagChipClass(q)}`}>{q}</button>
            ))}
          </div>
          {suggestions.length > 0 && (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Existing tags</p>
              <div className="flex flex-wrap gap-1.5 max-h-[140px] overflow-y-auto">
                {suggestions.map((t) => (
                  <button key={t} onClick={() => apply(t)} className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${tagChipClass(t)} hover:ring-2 hover:ring-offset-1 hover:ring-slate-300`}>{t}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type WatchlistMeta = { id: string; name: string; count: number; createdBy: string; createdAt: string | null };

function WatchlistPickerModal({ actor, projectId, targetDomains, onClose, onAdded }: {
  actor: string;
  projectId: string;
  targetDomains: string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const [lists, setLists] = useState<WatchlistMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/watchlists?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actor)}`);
      const j = await res.json();
      setLists(Array.isArray(j.watchlists) ? j.watchlists : []);
    } catch {  } finally { setLoading(false); }
  }, [projectId, actor]);
  useEffect(() => { void load(); }, [load]);

  const addTo = async (watchlistId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/watchlists/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, watchlistId, domains: targetDomains, action: "add" }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { alert(j.error || "Failed to add to watchlist"); return; }
      onAdded();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  };

  const createAndAdd = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, name }) });
      const j = await res.json();
      if (!res.ok) { alert(j.error || "Failed to create watchlist"); return; }
      const res2 = await fetch("/api/watchlists/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, projectId, watchlistId: j.id, domains: targetDomains, action: "add" }) });
      if (!res2.ok) { const e2 = await res2.json().catch(() => ({})); alert(e2.error || "Created, but failed to add"); return; }
      onAdded();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900 inline-flex items-center gap-1.5"><Star size={15} className="text-amber-500" /> Add to Watchlist</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Shortlisting {targetDomains.length} account{targetDomains.length === 1 ? "" : "s"} to a shared watchlist.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center gap-2">
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void createAndAdd(); }} placeholder="New watchlist name…" className="flex-1 px-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
            <button onClick={() => void createAndAdd()} disabled={!newName.trim() || busy} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50">{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}Create</button>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Existing watchlists</p>
            {loading ? (
              <p className="text-[12px] text-slate-400 py-3 text-center">Loading…</p>
            ) : lists.length === 0 ? (
              <p className="text-[12px] text-slate-400 py-3 text-center">No watchlists yet — create one above.</p>
            ) : (
              <div className="space-y-1 max-h-[240px] overflow-y-auto">
                {lists.map((w) => (
                  <button key={w.id} onClick={() => void addTo(w.id)} disabled={busy} className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 hover:border-[#8B2E3A] hover:bg-violet-50/40 text-left disabled:opacity-50">
                    <span className="inline-flex items-center gap-2 min-w-0"><Star size={12} className="text-amber-400 shrink-0" /><span className="text-[13px] font-semibold text-slate-800 truncate">{w.name}</span></span>
                    <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">{w.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const WIZARD_STEPS = [
  { n: 1, label: "Watchlist Dashboard" },
  { n: 2, label: "Decision-Maker ICP Setup" },
  { n: 3, label: "Decision Makers" },
];

type WLContact = { leadId: string; name: string; firstName: string; lastName: string; title: string; email: string; linkedin: string; accountDomain: string; company: string };
const wlLeadKey = (c: WLContact) => c.email || (c.linkedin ? `li:${c.linkedin}` : c.leadId || "");

const ICP_CATALOG: { label: string; keywords: string[] }[] = [
  { label: "Founder / CEO / MD", keywords: ["ceo", "founder", "co-founder", "chief executive", "managing director", "proprietor", "md", "chairman"] },
  { label: "CTO / Engineering", keywords: ["cto", "chief technology", "vp engineering", "head of engineering", "engineering", "r&d", "r & d"] },
  { label: "CFO / Finance", keywords: ["cfo", "finance", "controller", "treasury"] },
  { label: "Procurement / Sourcing", keywords: ["procurement", "sourcing", "purchase", "purchasing", "supply chain", "vendor"] },
  { label: "Operations / Plant", keywords: ["operations", "coo", "plant", "manufacturing", "production"] },
  { label: "Sales / Revenue", keywords: ["sales", "revenue", "cro", "business development", "account executive"] },
  { label: "Marketing", keywords: ["marketing", "cmo", "growth", "brand", "demand gen"] },
  { label: "IT / Digital", keywords: ["information technology", "cio", "ciso", "digital", "it head", "it manager", "infrastructure"] },
  { label: "HR / People", keywords: ["human resource", "people", "talent", "recruit", "chro"] },
  { label: "Product", keywords: ["product", "cpo"] },
  { label: "Quality / EHS", keywords: ["quality", "ehs", "safety", "compliance"] },
];

function roleRegex(keywords: string[]): RegExp | null {
  if (keywords.length === 0) return null;
  const esc = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b(${esc.join("|")})\\b`, "i");
}

function WatchlistSection({ projectId, clientName, actorEmail, onOpenLead, isAdmin }: {
  projectId: string;
  clientName: string;
  actorEmail: string;
  onOpenLead: (leadId: string) => void;
  isAdmin: boolean;
}) {
  const [lists, setLists] = useState<WatchlistMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [step, setStep] = useState(1);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [renamingId, setRenamingId] = useState("");
  const [renameValue, setRenameValue] = useState("");
  const [contacts, setContacts] = useState<WLContact[] | null>(null);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsLoadedFor, setContactsLoadedFor] = useState("");
  const [icpTitles, setIcpTitles] = useState<Set<string>>(new Set());
  const [icpRoles, setIcpRoles] = useState<Set<string>>(new Set());
  const [icpSearch, setIcpSearch] = useState("");
  const [selectedLeads, setSelectedLeads] = useState<Set<string>>(new Set());
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [linkedinOpen, setLinkedinOpen] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [wlWizard, setWlWizard] = useState<{ smartleadCampaignId: number; campaignName: string; localCampaignId?: string; staged: WizardLeadInput[] } | null>(null);

  const load = useCallback(async () => {
    if (!actorEmail) return;
    try {
      const res = await fetch(`/api/watchlists?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`);
      const j = await res.json();
      const ws: WatchlistMeta[] = Array.isArray(j.watchlists) ? j.watchlists : [];
      setLists(ws);
      setSelectedId((cur) => cur && ws.some((w) => w.id === cur) ? cur : cur);
    } catch {  } finally { setLoading(false); }
  }, [projectId, actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const selected = lists.find((w) => w.id === selectedId) || null;

  const createList = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, name }) });
      const j = await res.json();
      if (!res.ok) { alert(j.error || "Failed to create"); return; }
      setNewName(""); setCreating(false);
      await load();
      setSelectedId(j.id);
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  };

  const renameList = async (id: string) => {
    const name = renameValue.trim();
    if (!name) { setRenamingId(""); return; }
    try {
      await fetch(`/api/watchlists/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, name }) });
      setRenamingId("");
      await load();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
  };

  const deleteList = async (id: string, name: string) => {
    if (!window.confirm(`Delete watchlist "${name}"? This removes the shortlist (accounts themselves are not deleted).`)) return;
    try {
      await fetch(`/api/watchlists/${id}?actor=${encodeURIComponent(actorEmail)}`, { method: "DELETE" });
      if (selectedId === id) { setSelectedId(""); setStep(1); }
      await load();
    } catch (e) { alert(e instanceof Error ? e.message : "Network error"); }
  };

  const loadContacts = useCallback(async (wid: string) => {
    setContactsLoading(true); setContacts(null);
    try {
      const r = await fetch(`/api/watchlists/${wid}/leads?actor=${encodeURIComponent(actorEmail)}`);
      const j = await r.json();
      setContacts(Array.isArray(j.contacts) ? j.contacts : []);
    } catch { setContacts([]); } finally { setContactsLoadedFor(wid); setContactsLoading(false); }
  }, [actorEmail]);

  useEffect(() => {
    if (step < 2 || !selectedId || contactsLoading) return;
    if (contactsLoadedFor === selectedId && contacts !== null) return;
    void loadContacts(selectedId);
  }, [step, selectedId, contacts, contactsLoadedFor, contactsLoading, loadContacts]);

  const titleOptions = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of contacts || []) { const t = (c.title || "").trim(); if (t) m.set(t, (m.get(t) || 0) + 1); }
    return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  }, [contacts]);
  const filteredTitleOptions = useMemo(() => { const q = icpSearch.trim().toLowerCase(); return q ? titleOptions.filter((t) => t.value.toLowerCase().includes(q)) : titleOptions; }, [titleOptions, icpSearch]);
  const hasAnyTitle = useMemo(() => (contacts || []).some((c) => (c.title || "").trim()), [contacts]);
  const roleCount = useMemo(() => {
    const out: Record<string, number> = {};
    if (!hasAnyTitle) return out;
    for (const cat of ICP_CATALOG) {
      const re = roleRegex(cat.keywords);
      out[cat.label] = re ? (contacts || []).filter((c) => { const t = (c.title || "").trim(); return t && re.test(t); }).length : 0;
    }
    return out;
  }, [contacts, hasAnyTitle]);
  const anyIcp = icpRoles.size > 0 || icpTitles.size > 0;
  const matched = useMemo(() => {
    const cs = contacts || [];
    if (!anyIcp) return [];
    if (!hasAnyTitle) return cs;
    const kws = [...icpRoles].flatMap((r) => ICP_CATALOG.find((x) => x.label === r)?.keywords || []);
    const re = roleRegex(kws);
    return cs.filter((c) => {
      const t = (c.title || "").trim();
      if (icpTitles.has(t)) return true;
      if (re && t && re.test(t)) return true;
      return false;
    });
  }, [contacts, icpRoles, icpTitles, hasAnyTitle, anyIcp]);
  const matchedSelectable = useMemo(() => matched.filter((c) => c.email || c.linkedin), [matched]);

  const goToIcp = () => { if (!selectedId) return; void loadContacts(selectedId); setIcpTitles(new Set()); setIcpRoles(new Set()); setStep(2); };
  const toggleIcp = (v: string) => setIcpTitles((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const toggleRole = (v: string) => setIcpRoles((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const stepReachable = (n: number) => n === 1 ? true : !selectedId ? false : n === 2 ? true : anyIcp;
  const goToLeads = () => { setSelectedLeads(new Set()); setStep(3); };
  const toggleLead = (key: string) => setSelectedLeads((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const allLeadsSelected = matchedSelectable.length > 0 && selectedLeads.size === matchedSelectable.length;
  const toggleAllLeads = () => setSelectedLeads(allLeadsSelected ? new Set() : new Set(matchedSelectable.map(wlLeadKey)));
  const selectedContacts = useMemo(() => matched.filter((c) => selectedLeads.has(wlLeadKey(c))), [matched, selectedLeads]);
  const selectedEmailsForPush = Array.from(new Set(selectedContacts.map((c) => c.email).filter(Boolean)));
  const selectedDomainsForPush = Array.from(new Set(selectedContacts.map((c) => c.accountDomain).filter(Boolean)));
  const selectedLinkedinLeads = selectedContacts.filter((c) => c.linkedin).map((c) => ({ name: c.name, url: c.linkedin }));

  const startNewCampaign = async () => {
    const staged: WizardLeadInput[] = selectedContacts
      .filter((c) => c.email)
      .map((c) => ({
        email: c.email,
        first_name: c.firstName || "",
        last_name: c.lastName || "",
        company_name: c.company || "",
        website: c.accountDomain || "",
        job_title: c.title || "",
        linkedin_url: c.linkedin || "",
      }));
    if (staged.length === 0) { alert("Select at least one contact that has an email address."); return; }
    setCreatingCampaign(true);
    try {
      const now = new Date();
      const res = await fetch("/api/client-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${selected?.name || clientName || "New"} — ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
          month: now.toLocaleString("en-US", { month: "long" }),
          year: now.getFullYear(),
          status: "planning",
          owner: actorEmail,
          pushToSmartlead: true,
          projectId,
          clientName: clientName || "",
          createdBy: actorEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.smartleadPushError || !data.campaign?.smartleadCampaignId) {
        alert(data.smartleadPushError || data.error || "Couldn't create the campaign.");
        return;
      }
      setWlWizard({
        smartleadCampaignId: Number(data.campaign.smartleadCampaignId),
        campaignName: data.campaign.name || "New campaign",
        localCampaignId: data.campaign.id,
        staged,
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Network error");
    } finally {
      setCreatingCampaign(false);
    }
  };

  const exportContacts = () => {
    const head = ["Full Name", "First Name", "Last Name", "Title", "Company", "Email", "LinkedIn", "Domain"];
    const esc = (s: string) => /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    const csv = [head.join(","), ...matched.map((c) => [c.name, c.firstName, c.lastName, c.title, c.company, c.email, c.linkedin, c.accountDomain].map((v) => esc(String(v ?? ""))).join(","))].join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${(selected?.name || "watchlist").replace(/\s+/g, "_")}_contacts_${matched.length}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
        {WIZARD_STEPS.map((s) => {
          const active = step === s.n; const done = step > s.n; const reachable = stepReachable(s.n);
          return (
            <button key={s.n} disabled={!reachable} onClick={() => reachable && setStep(s.n)} className={`flex-1 min-w-[148px] inline-flex items-center gap-2 px-3 py-2 rounded-lg text-[12.5px] font-semibold transition-colors ${active ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : done ? "text-[#8B2E3A] hover:bg-violet-50" : reachable ? "text-slate-600 hover:bg-slate-50" : "text-slate-300 cursor-not-allowed"}`}>
              <span className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-bold shrink-0 ${active ? "bg-white text-[var(--select)]" : done ? "bg-[#8B2E3A] text-white" : "bg-slate-100 text-slate-400"}`}>{done ? <Check size={12} /> : s.n}</span>
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      {step === 1 && (selected ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <button onClick={() => setSelectedId("")} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shrink-0"><ArrowLeft size={14} /> Watchlists</button>
              <div className="min-w-0">
                <h1 className="text-[18px] font-bold text-slate-900 truncate inline-flex items-center gap-2"><Star size={17} className="text-amber-500 shrink-0" /> {selected.name}</h1>
                <p className="text-[11.5px] text-slate-500">{selected.count} account{selected.count === 1 ? "" : "s"} shortlisted</p>
              </div>
            </div>
            <button onClick={goToIcp} disabled={selected.count === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50 shrink-0">Continue to ICP Setup <ChevronRight size={14} /></button>
          </div>
          <LeadAccountsSection key={selectedId} projectId={projectId} clientName={clientName} actorEmail={actorEmail} onOpenLead={onOpenLead} isAdmin={isAdmin} watchlistId={selectedId} onWatchlistMutated={load} hideStats />
        </div>
      ) : (
        <div>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h1 className="text-[22px] font-bold text-slate-900">Watchlists</h1>
              <p className="text-[12.5px] text-slate-500 mt-0.5">{lists.length} watchlist{lists.length === 1 ? "" : "s"} · Track leads and discover decision makers</p>
            </div>
            {creating ? (
              <div className="flex items-center gap-1.5">
                <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void createList(); if (e.key === "Escape") { setCreating(false); setNewName(""); } }} placeholder="Watchlist name…" className="px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A]" />
                <button onClick={() => void createList()} disabled={!newName.trim() || busy} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50">{busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={14} />} Create</button>
                <button onClick={() => { setCreating(false); setNewName(""); }} className="p-2 text-slate-400 hover:text-slate-700"><X size={16} /></button>
              </div>
            ) : (
              <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg shrink-0"><Plus size={15} /> New Watchlist</button>
            )}
          </div>

          {loading ? (
            <section className="bg-white border border-slate-200 rounded-xl py-16 text-center text-[13px] text-slate-400">Loading…</section>
          ) : lists.length === 0 ? (
            <section className="bg-white border border-slate-200 rounded-xl py-16">
              <div className="flex flex-col items-center text-center max-w-sm mx-auto px-4">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-400 flex items-center justify-center mb-5"><Star size={30} /></div>
                <h2 className="text-[17px] font-bold text-slate-800">No watchlists yet</h2>
                <p className="text-[12.5px] text-slate-500 mt-2 leading-relaxed">Create watchlists to track brands, discover decision makers, and export contacts for outbound sales.</p>
                <button onClick={() => setCreating(true)} className="mt-5 inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg"><Plus size={15} /> Create your first watchlist</button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {lists.map((w) => (
                <div key={w.id} onClick={() => setSelectedId(w.id)} className="group relative bg-white border border-slate-200 rounded-xl p-4 cursor-pointer transition-all hover:border-[#8B2E3A] hover:shadow-sm">
                  <div className="flex items-start justify-between">
                    <span className="w-9 h-9 rounded-lg bg-amber-50 text-amber-500 inline-flex items-center justify-center"><Star size={17} /></span>
                    <span className="hidden group-hover:inline-flex items-center gap-0.5">
                      <button onClick={(e) => { e.stopPropagation(); setRenamingId(w.id); setRenameValue(w.name); }} className="inline-flex items-center justify-center w-6 h-6 text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-50 rounded-md" title="Rename"><Pencil size={12} /></button>
                      <button onClick={(e) => { e.stopPropagation(); void deleteList(w.id, w.name); }} className="inline-flex items-center justify-center w-6 h-6 text-slate-400 hover:text-rose-500 hover:bg-slate-50 rounded-md" title="Delete"><Trash2 size={12} /></button>
                    </span>
                  </div>
                  {renamingId === w.id ? (
                    <input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter") void renameList(w.id); if (e.key === "Escape") setRenamingId(""); }} onBlur={() => void renameList(w.id)} className="w-full mt-3 px-2 py-1 text-[14px] font-bold bg-white border border-[#8B2E3A] rounded focus:outline-none" />
                  ) : (
                    <h3 className="text-[14px] font-bold mt-3 truncate text-slate-900 group-hover:text-[#8B2E3A]" title={w.name}>{w.name}</h3>
                  )}
                  <p className="text-[11.5px] text-slate-400 mt-0.5">{w.count} account{w.count === 1 ? "" : "s"}</p>
                  <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#8B2E3A] opacity-0 group-hover:opacity-100 transition-opacity">Open <ChevronRight size={12} /></span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}

      {step === 2 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-[17px] font-bold text-slate-900">Decision-Maker ICP Setup</h2>
          <p className="text-[12.5px] text-slate-500 mt-1">Pick the decision-maker roles to target across <b>{selected?.name}</b>&apos;s {selected?.count} accounts — we&apos;ll show the matching contacts next.</p>
          {contactsLoading || contacts === null ? (
            <p className="py-10 text-center text-[12.5px] text-slate-400">Loading contacts…</p>
          ) : (contacts.length === 0) ? (
            <p className="py-10 text-center text-[12.5px] text-slate-400">No contacts found for these accounts yet. Add leads in the Leads tab, then come back.</p>
          ) : (
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Decision-maker roles</p>
                <div className="flex flex-wrap gap-1.5">
                  {ICP_CATALOG.map((cat) => {
                    const on = icpRoles.has(cat.label);
                    const cnt = roleCount[cat.label];
                    return (
                      <button key={cat.label} onClick={() => toggleRole(cat.label)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] font-semibold border ${on ? "border-[var(--select-border)] bg-violet-50 text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                        {on && <Check size={12} />} {cat.label}{hasAnyTitle && cnt != null ? <span className="text-[10.5px] text-slate-400">{cnt}</span> : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {contacts !== null && contacts.length > 0 && !hasAnyTitle && (
                <p className="text-[11.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 inline-flex items-start gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> These accounts&apos; leads don&apos;t have job titles in the data — pick the roles you&apos;re targeting and we&apos;ll show all their contacts to select from.</p>
              )}

              {titleOptions.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Exact titles in your data</p>
                  <div className="relative mb-2.5 max-w-sm">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input value={icpSearch} onChange={(e) => setIcpSearch(e.target.value)} placeholder="Search job titles…" className="w-full pl-7 pr-2 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A]" />
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-[34vh] overflow-y-auto">
                    {filteredTitleOptions.map((t) => {
                      const on = icpTitles.has(t.value);
                      return (
                        <button key={t.value} onClick={() => toggleIcp(t.value)} className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[12px] font-semibold border ${on ? "border-[var(--select-border)] bg-violet-50 text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                          {on && <Check size={12} />} {t.value} <span className="text-[10.5px] text-slate-400">{t.count}</span>
                        </button>
                      );
                    })}
                    {filteredTitleOptions.length === 0 && <p className="text-[12px] text-slate-400 py-4">No titles match your search.</p>}
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="flex items-center justify-between mt-5 pt-4 border-t border-slate-100">
            <button onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50 rounded-lg"><ArrowLeft size={14} /> Back</button>
            <button onClick={goToLeads} disabled={!anyIcp} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50">Show decision makers <ChevronRight size={14} /></button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-[16px] font-bold text-slate-900">Decision Makers</h2>
              <p className="text-[12px] text-slate-500 mt-0.5">{matched.length} contact{matched.length === 1 ? "" : "s"} in {selected?.name} matching {icpRoles.size + icpTitles.size} ICP{icpRoles.size + icpTitles.size === 1 ? "" : "s"}{!hasAnyTitle ? " (no title data — showing all)" : ""} · select and push to a campaign</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setStep(2)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"><ArrowLeft size={12} /> Edit ICP</button>
              <button onClick={exportContacts} disabled={matched.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"><Download size={12} /> Export</button>
              <button onClick={() => setLinkedinOpen(true)} disabled={selectedLinkedinLeads.length === 0} title={selectedLinkedinLeads.length === 0 ? "Select leads that have a LinkedIn profile" : ""} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#0a66c2] hover:bg-[#075299] rounded-lg disabled:opacity-50"><Users size={12} /> LinkedIn Campaign{selectedLinkedinLeads.length > 0 ? ` (${selectedLinkedinLeads.length})` : ""}</button>
              <button onClick={() => setCampaignOpen(true)} disabled={selectedEmailsForPush.length === 0} title={selectedEmailsForPush.length === 0 ? "Select leads that have an email" : "Add to an existing campaign"} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#8B2E3A] bg-white border border-[#8B2E3A]/40 hover:bg-violet-50 rounded-lg disabled:opacity-50"><Zap size={12} /> Add to Campaign{selectedEmailsForPush.length > 0 ? ` (${selectedEmailsForPush.length})` : ""}</button>
              <button onClick={() => void startNewCampaign()} disabled={creatingCampaign || selectedEmailsForPush.length === 0} title={selectedEmailsForPush.length === 0 ? "Select contacts that have an email" : "Create a new campaign from the selected contacts"} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50">{creatingCampaign ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Start New Campaign{selectedEmailsForPush.length > 0 ? ` (${selectedEmailsForPush.length})` : ""}</button>
            </div>
          </div>
          {matched.length === 0 ? (
            <p className="py-12 text-center text-[12.5px] text-slate-400">No contacts matched the selected roles. Go back and adjust the ICP.</p>
          ) : (
            <div className="overflow-x-auto max-h-[62vh]">
              <table className="w-full border-collapse text-[12.5px]">
                <thead><tr className="sticky top-0 bg-white z-10">
                  <th className="w-10 px-3 py-2.5 text-center border-b border-slate-200">
                    <input type="checkbox" checked={allLeadsSelected} ref={(el) => { if (el) el.indeterminate = selectedLeads.size > 0 && !allLeadsSelected; }} onChange={toggleAllLeads} className="w-3.5 h-3.5 cursor-pointer accent-[var(--select)]" />
                  </th>
                  {["Full Name", "First Name", "Last Name", "Title", "Company", "Email", "LinkedIn"].map((h) => <th key={h} className="px-4 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 whitespace-nowrap">{h}</th>)}
                </tr></thead>
                <tbody>
                  {matched.map((c, i) => {
                    const key = wlLeadKey(c);
                    const selectable = !!(c.email || c.linkedin);
                    const sel = selectable && selectedLeads.has(key);
                    return (
                      <tr key={c.leadId || key || i} className={`${sel ? "bg-violet-50/40" : "hover:bg-slate-50/70"}`}>
                        <td className="w-10 px-3 py-2 text-center border-b border-slate-100">
                          <input type="checkbox" disabled={!selectable} checked={sel} onChange={() => selectable && toggleLead(key)} className="w-3.5 h-3.5 cursor-pointer accent-[var(--select)] disabled:opacity-30" />
                        </td>
                        <td className="px-4 py-2 border-b border-slate-100"><span className="font-semibold text-slate-800">{c.name || "—"}</span></td>
                        <td className="px-4 py-2 border-b border-slate-100 text-slate-600">{c.firstName || "—"}</td>
                        <td className="px-4 py-2 border-b border-slate-100 text-slate-600">{c.lastName || "—"}</td>
                        <td className="px-4 py-2 border-b border-slate-100 text-slate-600">{c.title || "—"}</td>
                        <td className="px-4 py-2 border-b border-slate-100 text-slate-600">{c.company || c.accountDomain || "—"}</td>
                        <td className="px-4 py-2 border-b border-slate-100 text-[#8B2E3A]">{c.email || <span className="text-slate-300">no email</span>}</td>
                        <td className="px-4 py-2 border-b border-slate-100">
                          {c.linkedin
                            ? <a href={c.linkedin} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-[#0a66c2] hover:underline font-medium"><ExternalLink size={12} /> View</a>
                            : <span className="text-slate-300">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {campaignOpen && (
        <AccountsAddToCampaignModal
          projectId={projectId}
          actorEmail={actorEmail}
          selectedDomains={selectedDomainsForPush}
          selectedEmails={selectedEmailsForPush}
          onClose={() => setCampaignOpen(false)}
          onSuccess={() => { setCampaignOpen(false); setSelectedLeads(new Set()); }}
        />
      )}
      {linkedinOpen && (
        <WatchlistLinkedInPushModal
          projectId={projectId}
          actorEmail={actorEmail}
          leads={selectedLinkedinLeads}
          onClose={() => setLinkedinOpen(false)}
          onSuccess={() => { setLinkedinOpen(false); setSelectedLeads(new Set()); }}
        />
      )}
      {wlWizard && (
        <CampaignSetupWizard
          smartleadCampaignId={wlWizard.smartleadCampaignId}
          campaignName={wlWizard.campaignName}
          clientName={clientName || ""}
          localCampaignId={wlWizard.localCampaignId}
          initialStagedLeads={wlWizard.staged}
          projectId={projectId}
          actorEmail={actorEmail}
          onClose={() => setWlWizard(null)}
          onDone={() => { setWlWizard(null); setSelectedLeads(new Set()); }}
        />
      )}
    </div>
  );
}

function WatchlistLinkedInPushModal({ projectId, actorEmail, leads, onClose, onSuccess }: { projectId: string; actorEmail: string; leads: Array<{ name: string; url: string }>; onClose: () => void; onSuccess: () => void }) {
  const [campaigns, setCampaigns] = useState<Array<{ id: number; name: string; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [pushing, setPushing] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<string>("");
  const [err, setErr] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/heyreach/client/summary?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        const items = Array.isArray(data?.topCampaigns) ? data.topCampaigns : [];
        setCampaigns(items.map((c: { id: number; name: string; status?: string }) => ({ id: c.id, name: c.name, status: c.status || "" })));
      } catch {  }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [projectId, actorEmail]);

  async function push() {
    if (picked == null || pushing) return;
    setPushing(true); setResult(""); setErr("");
    try {
      const res = await fetch(`/api/heyreach/campaign/${picked}/add-leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, leads }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(data.error || "Push failed"); return; }
      const added = data.addedLeadsCount ?? 0;
      const updated = data.updatedLeadsCount ?? 0;
      const failed = data.failedLeadsCount ?? 0;
      setResult(`Added ${added} lead${added === 1 ? "" : "s"}${updated ? `, ${updated} updated` : ""}${failed ? `, ${failed} failed` : ""}${data.invalidCount ? `, ${data.invalidCount} without a valid profile URL` : ""}.`);
      setTimeout(onSuccess, 1400);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally { setPushing(false); }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2"><Users size={17} className="text-[#0a66c2]" /> Run a LinkedIn campaign</h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">{leads.length} contact{leads.length === 1 ? "" : "s"} with a LinkedIn profile · added to the campaign&apos;s lead list.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="px-5 py-4 max-h-[46vh] overflow-auto">
          {loading ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : campaigns.length === 0 ? (
            <p className="py-8 text-center text-[12.5px] text-slate-400">No LinkedIn campaigns assigned to this client yet. Create one in the LinkedIn tab first.</p>
          ) : (
            <div className="space-y-1.5">
              {campaigns.map((c) => (
                <button key={c.id} onClick={() => setPicked(c.id)} className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-left transition ${picked === c.id ? "border-[#0a66c2] bg-[#0a66c2]/5" : "border-slate-200 hover:bg-slate-50"}`}>
                  <span className="text-[13px] font-semibold text-slate-800 truncate">{c.name || `Campaign ${c.id}`}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{c.status}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
          <span className={`text-[11.5px] font-medium ${err ? "text-rose-600" : "text-emerald-700"}`}>{err || result}</span>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 rounded-lg">Cancel</button>
            <button onClick={push} disabled={picked == null || pushing} className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold text-white bg-[#0a66c2] hover:bg-[#075299] rounded-lg disabled:opacity-50">{pushing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />} Add to campaign</button>
          </div>
        </div>
      </div>
    </>
  );
}

function ComingSoonSection({ icon: Icon, title, description }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; description: string }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-10">
      <div className="flex flex-col items-center text-center max-w-md mx-auto">
        <div className="w-12 h-12 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center mb-4">
          <Icon size={22} />
        </div>
        <h2 className="text-base font-semibold text-slate-800">{title}</h2>
        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{description}</p>
        <span className="mt-4 inline-flex items-center px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold uppercase tracking-wider">Coming soon</span>
      </div>
    </section>
  );
}

function PushToMasterButton({ projectId, actorEmail, kind }: { projectId: string; actorEmail: string; kind: "accounts" | "leads" }) {
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState("");
  const label = kind === "accounts" ? "Master Account" : "Master Lead";

  async function push() {
    if (busy) return;
    if (!window.confirm(`Push this client's verified ${kind} to the ${label} database? They are merged (deduped) into Master.`)) return;
    setBusy(true);
    setFlash("");
    try {
      const res = await fetch("/api/admin/master-push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, kind }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setFlash(j.error || "Push failed"); return; }
      setFlash(`Pushed ${j.pushed} · ${j.total} in Master`);
      setTimeout(() => setFlash(""), 6000);
    } catch {
      setFlash("Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {flash && <span className="text-[11.5px] font-semibold text-emerald-700">{flash}</span>}
      <button
        onClick={push}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:bg-slate-300 rounded-lg transition-colors"
        title={`Push verified ${kind} to the ${label} database`}
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />}
        Push to {label}
      </button>
    </div>
  );
}
