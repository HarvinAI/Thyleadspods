"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { useAuth } from "@/lib/auth-context";
import { PageLoader } from "@/components/page-loader";
import { Search, X, Loader2, UploadCloud, Link2, RefreshCw, AlertTriangle, Settings2, Users, CheckCircle2, Save, Plus, Trash2, Download, Check, Table as TableIcon, Sheet as SheetIcon, GripVertical, BadgeCheck, Sparkles, Mail, ChevronDown, Briefcase, Zap, Ban, Filter, CalendarDays, FileSpreadsheet, Pencil, FileText } from "lucide-react";
import SheetTemplateModal from "@/components/client/sheet-template-modal";
import EditRowModal from "@/components/client/edit-row-modal";
import { downloadCsv } from "@/lib/csv-download";
import SheetEmbed from "@/components/client/sheet-embed";
import { isImportOnlyClient } from "@/lib/client-data";
import SharedManageColumnsModal, { type ManageColumn } from "@/components/client/manage-columns-modal";
import { useColumnWidths } from "@/lib/use-column-widths";
import AccountsFiltersModal, { type AccountFilterGroup } from "@/components/client/accounts-filters-modal";
import CampaignSetupWizard, { type LeadInput } from "@/components/client/campaign-setup-wizard";
import { defaultCampaignName } from "@/lib/campaign-naming";
import FlipStats from "@/components/flip-stats";
import { LEAD_STAGES, stageLabel } from "@/lib/lead-stages";
import { looksNumericColumn, valuesAreNumeric } from "@/lib/numeric-columns";

const STAGE_ACCENT: Record<string, string> = {
  amber: "bg-amber-100 text-amber-700 ring-amber-200",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
  sky: "bg-sky-100 text-sky-700 ring-sky-200",
  violet: "bg-violet-100 text-violet-700 ring-violet-200",
  emerald: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  rose: "bg-rose-100 text-rose-700 ring-rose-200",
};

function LeadAvatar({ name }: { name: string }) {
  const initials = (name || "?").trim().split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
  return <span className="w-7 h-7 rounded-full bg-violet-100 text-[#6800FF] text-[10px] font-bold flex items-center justify-center shrink-0">{initials}</span>;
}

type SheetTab = { title: string; sheetId: number; rowCount: number; columnCount: number };

type LeadColumn = {
  key: string;
  label: string;
  type: "text" | "url";
  needles?: string[];
  system?: boolean;
  custom?: boolean;
  sourceHeader?: string;
};

type LeadReplyStatus = { key: string; label: string; tone: string; repliedAt?: string | null };
type LeadRow = { id: string; extras: Record<string, string>; leadCode?: string; accountCode?: string; accountDomain?: string; inCampaign?: boolean; campaignName?: string; replyStatus?: LeadReplyStatus | null; stage?: string; inboxDnc?: boolean; accountDnc?: boolean; accountVerified?: boolean; leadVerified?: boolean; leadDnc?: boolean; accountExtras?: Record<string, string>; campaigns?: string[]; addedAt?: string };

const STATUS_TONE: Record<string, string> = {
  emerald: "bg-emerald-100 text-emerald-700",
  violet: "bg-violet-100 text-violet-700",
  sky: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-800",
  slate: "bg-slate-100 text-slate-600",
  rose: "bg-rose-100 text-rose-700",
};

type LeadStatusView = { key: string; label: string; cls: string; dot: string };

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// First-import time of a lead, rendered the same way the Accounts tab renders its own
// "Date Imported" column: month + day, with the year only when it is not this one.
function formatImported(raw: string | undefined | null): { primary: string; secondary: string; iso: string } | null {
  const str = String(raw || "").trim();
  if (!str) return null;
  const d = new Date(str);
  if (!Number.isFinite(d.getTime())) return { primary: str, secondary: "", iso: str };
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return {
    primary: `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}`,
    secondary: sameYear ? "" : String(d.getFullYear()),
    iso: d.toISOString().slice(0, 10),
  };
}

// The Data Building working bucket for leads: imported, but not yet pushed to the
// Verified Database, and not written off as junk or DNC. On a first import nothing is
// verified and nothing is marked, so net new == total leads.
function isNetNewLead(r: LeadRow): boolean {
  if (r.leadVerified) return false;
  if (r.leadDnc || r.accountDnc || r.inboxDnc) return false;
  return (r.stage || "icp_in_progress") !== "junk";
}

// The lead's tracked status, linked to the inbox. Priority: the lead's own inbox
// reply wins; account-level "Inbox DNC" (a burned account) and manual account DNC are
// shown distinctly so they're differentiable from a personal reply.
function effectiveLeadStatus(r: LeadRow): LeadStatusView {
  if (r.leadDnc) return { key: "lead_dnc", label: "DNC", cls: "bg-rose-100 text-rose-700", dot: "bg-rose-500" };
  if (r.replyStatus?.key === "dnc") return { key: "inbox_dnc", label: "Inbox DNC", cls: "bg-rose-600 text-white", dot: "bg-white" };
  if (r.replyStatus) {
    const tone = r.replyStatus.tone;
    return { key: r.replyStatus.key, label: r.replyStatus.label, cls: STATUS_TONE[tone] || STATUS_TONE.sky, dot: STATUS_DOT[tone] || "bg-sky-500" };
  }
  if (r.inboxDnc) return { key: "inbox_dnc", label: "Inbox DNC", cls: "bg-rose-600 text-white", dot: "bg-white" };
  if (r.accountDnc) return { key: "dnc", label: "DNC", cls: "bg-rose-100 text-rose-700", dot: "bg-rose-500" };
  if (r.inCampaign) return { key: "in_campaign", label: "In Campaign", cls: "bg-indigo-100 text-indigo-700", dot: "bg-indigo-500" };
  return { key: "none", label: "No reply", cls: "bg-slate-100 text-slate-500", dot: "bg-slate-300" };
}

const STATUS_DOT: Record<string, string> = {
  emerald: "bg-emerald-500",
  violet: "bg-violet-500",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  slate: "bg-slate-400",
  rose: "bg-rose-500",
};

const CARD_TONE: Record<string, { chip: string; bar: string }> = {
  emerald: { chip: "bg-emerald-100 text-emerald-700", bar: "bg-emerald-500" },
  amber: { chip: "bg-amber-100 text-amber-700", bar: "bg-amber-500" },
  slate: { chip: "bg-slate-100 text-slate-600", bar: "bg-slate-400" },
  sky: { chip: "bg-sky-100 text-sky-700", bar: "bg-sky-500" },
  violet: { chip: "bg-violet-100 text-violet-700", bar: "bg-violet-500" },
  rose: { chip: "bg-rose-100 text-rose-700", bar: "bg-rose-500" },
};

// Data Building splits every imported lead into three buckets beside the total: net new
// (imported, not yet pushed to the Verified Database), junk, and DNC. The enrichment
// stages behind them (ICP Enrichment, Final Lead List, ...) are still on the lead and
// still settable from "Move to" — they are pipeline detail, not the shape a person reads
// the tab in, and mixing them with the buckets made the cards stop adding up.
const LEAD_CARDS: Array<{ key: string; label: string; tone: string; icon: ComponentType<{ size?: number; className?: string }>; clickable: boolean }> = [
  { key: "net_new", label: "Net New Leads", tone: "amber", icon: Sparkles, clickable: true },
  { key: "junk", label: "Junk Leads", tone: "slate", icon: Trash2, clickable: true },
  { key: "dnc", label: "DNC Leads", tone: "rose", icon: Ban, clickable: true },
];

// Where a bulk "Move to" can send a lead. Kept to the stages an operator works in —
// moving leads to Unverified ICP, Email Enrichment or Email Verified filed them under a
// heading nothing counts and no filter lists, which is a place you cannot find them
// again. DNC stays out on purpose: it is a flag on a lead, not a stage, and has its own
// button.
const MOVE_TO_STAGE_KEYS = new Set(["icp_in_progress", "final", "junk"]);
const MOVE_TO_STAGES = LEAD_STAGES.filter((s) => MOVE_TO_STAGE_KEYS.has(s.key));

type LeadGoogleSheetMeta = {
  sheetUrl: string;
  spreadsheetId: string;
  tabTitle: string;
  tabSheetId: number | null;
  connectedAt: string | null;
  connectedBy: string;
  lastSyncAt: string | null;
  lastSyncError: string;
  detectedHeaders: string[];
};

type LeadListResponse = {
  rows: LeadRow[];
  totals: { uploaded: number };
  googleSheet?: LeadGoogleSheetMeta | null;
  columns: LeadColumn[];
  accountColumns?: Array<{ key: string; label: string; type: string }>;
  hiddenDefaultKeys?: string[];
  /** Headers in the file the Required Format does not ask for. */
  columnsOutsideFormat?: string[];
  columnOrder?: string[];
  syncedNow?: boolean;
  syncError?: string;
  updatedAt: string | null;
  stageCounts?: Record<string, number>;
  verifiedAccounts?: number;
  rejectedRows?: Array<{ name?: string; missing?: string[]; extras?: Record<string, string> }>;
};

export default function ClientLeads({ projectId, clientName, actorEmail, focusLeadId, onFocusConsumed, verifiedOnly = false, hideStats = false, isAdmin = false, canDnc = false, readOnly = false, pickMode }: { projectId: string; clientName: string; actorEmail: string; focusLeadId?: string | null; onFocusConsumed?: () => void; verifiedOnly?: boolean; hideStats?: boolean; isAdmin?: boolean; canDnc?: boolean; readOnly?: boolean; pickMode?: { onStage: (leads: LeadInput[]) => void; selectedEmails?: string[]; label?: string; channel?: "email" | "linkedin"; fill?: boolean } }) {
  const { user: authUser } = useAuth();
  const canRemoveVerified = authUser?.role === "superadmin";
  const isSuperadmin = authUser?.role === "superadmin";
  const canManageSheets = ["pod", "admin", "superadmin"].includes(authUser?.role || "");
  const { data, loading, refreshing, error, refresh: fetchData, mutate } = useCachedFetch<LeadListResponse>(actorEmail ? `/api/leads/list?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}` : null);
  // All campaigns for this project (so the Campaign filter lists every campaign
  // associated with the client's accounts/leads — not only those on loaded rows).
  const [projectCampaignNames, setProjectCampaignNames] = useState<string[]>([]);
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        const names = Array.isArray(json?.campaigns) ? json.campaigns.map((c: { name?: string }) => String(c?.name || "").trim()).filter(Boolean) : [];
        setProjectCampaignNames(Array.from(new Set(names)));
      } catch { /* filter still works off loaded rows */ }
    })();
    return () => { cancelled = true; };
  }, [projectId]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Set<string>>(new Set());
  const [stageFilter, setStageFilter] = useState("all");
  const [titleFilter, setTitleFilter] = useState<Set<string>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtersInitialKey, setFiltersInitialKey] = useState<string | undefined>(undefined);
  const openRejected = useCallback(() => { setFiltersInitialKey("__rejected__"); setFiltersOpen(true); }, []);
  const [acctFilters, setAcctFilters] = useState<Record<string, Set<string>>>({});
  const [acctNumFilters, setAcctNumFilters] = useState<Record<string, { min: string; max: string }>>({});
  const [campaignFilter, setCampaignFilter] = useState<Set<string>>(new Set());
  const [emailFilter, setEmailFilter] = useState<Set<string>>(new Set());
  const [addedFrom, setAddedFrom] = useState("");
  const [addedTo, setAddedTo] = useState("");
  const toggleStatus = useCallback((v: string) => setStatusFilter((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; }), []);
  const toggleEmail = useCallback((v: string) => setEmailFilter((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; }), []);
  const [movingStage, setMovingStage] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [wizard, setWizard] = useState<{ smartleadCampaignId: number; campaignName: string; localCampaignId?: string; staged: LeadInput[] } | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFlash, setUploadFlash] = useState("");
  const [templateOpen, setTemplateOpen] = useState(false);
  const [editLead, setEditLead] = useState<LeadRow | null>(null);
  const canEditRows = canManageSheets && !readOnly && !pickMode;
  const [uploadError, setUploadError] = useState("");
  const importOnly = isImportOnlyClient(clientName, projectId);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetsRefreshKey, setSheetsRefreshKey] = useState(0);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [addLeadsMenuOpen, setAddLeadsMenuOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [verifyBlock, setVerifyBlock] = useState<{ blocked: Array<{ name: string; email: string; reason: string }>; eligibleIds: string[] } | null>(null);
  const [viewMode, setViewMode] = useState<"table" | "sheet">("table");
  const [orderOverride, setOrderOverride] = useState<string[] | null>(null);
  const dragColIdx = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);


  useEffect(() => {
    if (!focusLeadId || loading) return;
    const exists = (data?.rows || []).some((r) => r.id === focusLeadId);
    if (!exists) { onFocusConsumed?.(); return; }
    setSearch("");
    setViewMode("table");
    setHighlightId(focusLeadId);
    const scrollTimer = setTimeout(() => {
      const el = rowRefs.current.get(focusLeadId);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    const clearTimer = setTimeout(() => setHighlightId(null), 3200);
    onFocusConsumed?.();
    return () => { clearTimeout(scrollTimer); clearTimeout(clearTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusLeadId, loading]);

  // Refresh when accounts change in the Accounts tab (verify/junk/DNC) so the lead
  // statuses and the verification-gated "ICP Enrichment in progress" count stay in sync.
  useEffect(() => {
    const onAccountsChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (!detail || detail.projectId === projectId) void fetchData();
    };
    window.addEventListener("thyleads:accounts-changed", onAccountsChanged);
    return () => window.removeEventListener("thyleads:accounts-changed", onAccountsChanged);
  }, [projectId, fetchData]);

  const handleUpload = useCallback(async (file: File, columnsJson?: string) => {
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
      if (verifiedOnly) fd.append("verifyUploaded", "true");
      const res = await fetch("/api/leads/upload", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) { setUploadError(json.error || "Upload failed"); return; }
      const rej = Number(json.rejectedMandatory || 0);
      const vc = Number(json.verifiedCount || 0);
      setUploadFlash(`Uploaded ${json.uploaded} leads${verifiedOnly && vc > 0 ? ` · ${vc} added to the Verified Database` : ""}${rej > 0 ? ` · ${rej} rejected (missing ${(json.mandatoryColumns || []).join(", ")})` : ""}`);
      await fetchData();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Network error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }, [actorEmail, projectId, fetchData, verifiedOnly]);

  const rows = useMemo(() => data?.rows || [], [data?.rows]);
  // The three Data Building buckets, counted over every loaded lead. Junk is the stage;
  // DNC is a flag reachable from the lead, its account or its replies — both are counted
  // the same way their filters match, so a card and its list never disagree.
  const bucketCounts = useMemo(() => {
    let net_new = 0, junk = 0, dnc = 0;
    for (const r of rows) {
      // Precedence, so the buckets partition rather than overlap: a lead that is both
      // junked and DNC is one lead, and counting it under each made the cards add up to
      // more than the total. DNC wins — it is the stronger statement about a person, and
      // it is the order the Accounts tab already uses.
      if (r.leadDnc || r.accountDnc || r.inboxDnc) { dnc++; continue; }
      if ((r.stage || "icp_in_progress") === "junk") { junk++; continue; }
      if (isNetNewLead(r)) net_new++;
    }
    return { net_new, junk, dnc } as Record<string, number>;
  }, [rows]);
  const columns = useMemo<LeadColumn[]>(() => {
    const all = (data?.columns || []).filter((c) => c.key !== "website");
    const hidden = new Set(data?.hiddenDefaultKeys || []);
    const visible = all.filter((c) => !hidden.has(c.key));
    if (!orderOverride) return visible;
    const idx = new Map(orderOverride.map((k, i) => [k, i] as const));
    return visible
      .map((c, i) => ({ c, i }))
      .sort((a, b) => {
        const ai = idx.has(a.c.key) ? (idx.get(a.c.key) as number) : 1e9;
        const bi = idx.has(b.c.key) ? (idx.get(b.c.key) as number) : 1e9;
        return ai !== bi ? ai - bi : a.i - b.i;
      })
      .map((x) => x.c);
  }, [data?.columns, data?.hiddenDefaultKeys, orderOverride]);

  const { widths: colWidths, startResize: startColResize, isResizing: isColResizing } = useColumnWidths(`lead-col-w:${projectId}`);

  const saveColumnOrder = useCallback(async (order: string[]) => {
    if (!actorEmail) return;
    try {
      await fetch("/api/leads/columns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, columnOrder: order }),
      });
    } catch {}
  }, [actorEmail, projectId]);

  const reorderColumns = useCallback((from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    const next = [...columns];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    const order = next.map((c) => c.key);
    setOrderOverride(order);
    void saveColumnOrder(order);
  }, [columns, saveColumnOrder]);
  const updatedAt = data?.updatedAt || null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesStatus = (r: LeadRow): boolean => {
      if (statusFilter.size === 0) return true;
      // Match the lead's single EFFECTIVE (displayed) status. "In Campaign" is exclusive
      // (a lead that replied shows "Replied", not "In Campaign"), so selecting No reply +
      // In Campaign never brings in Replied/Follow-up/Bounced rows.
      return statusFilter.has(effectiveLeadStatus(r).key);
    };
    const rowHasEmail = (r: LeadRow): boolean => {
      const RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      for (const [k, v] of Object.entries(r.extras || {})) { if (/email/i.test(k) && RE.test(String(v || "").trim())) return true; }
      for (const v of Object.values(r.extras || {})) { if (RE.test(String(v || "").trim())) return true; }
      return false;
    };
    const matchesEmail = (r: LeadRow): boolean => {
      if (emailFilter.size === 0) return true;
      const has = rowHasEmail(r);
      if (emailFilter.has("has") && has) return true;
      if (emailFilter.has("none") && !has) return true;
      return false;
    };
    const matchesStage = (r: LeadRow): boolean => {
      if (stageFilter === "all") return true;
      // DNC is not an enrichment stage — it is a state reached from the lead, its
      // account, or its replies, so it is matched the same way the badge decides it.
      if (stageFilter === "dnc") return !!(r.leadDnc || r.accountDnc || r.inboxDnc);
      // Net new = imported and still waiting: not in the Verified Database, not junk,
      // not DNC. Verifying a lead is what takes it out of this bucket.
      if (stageFilter === "net_new") return isNetNewLead(r);
      const s = r.stage || "icp_in_progress";
      // Same precedence as the cards: a DNC lead is listed under DNC, not under Junk, so
      // the Junk card's number and the Junk list are the same set.
      if (stageFilter === "junk") return s === "junk" && !(r.leadDnc || r.accountDnc || r.inboxDnc);
      return s === stageFilter;
    };
    const matchesTitle = (r: LeadRow): boolean => titleFilter.size === 0 || titleFilter.has(String(r.extras?.["job_title"] || "").trim());
    const matchesCampaign = (r: LeadRow): boolean => {
      if (campaignFilter.size === 0) return true;
      const cs = r.campaigns || [];
      const inSel = (campaignFilter.has("__none") && cs.length === 0) || cs.some((c) => campaignFilter.has(c));
      if (!inSel) return false;
      // When filtering by campaign, never include DNC or Not Interested leads.
      if (r.leadDnc || r.accountDnc || r.inboxDnc || r.replyStatus?.key === "dnc" || r.replyStatus?.key === "not_interested") return false;
      return true;
    };
    const acctSelEntries = Object.entries(acctFilters).filter(([, set]) => set.size > 0);
    const acctNumEntries = Object.entries(acctNumFilters).filter(([, r]) => (r.min && r.min.trim()) || (r.max && r.max.trim()));
    const matchesAccount = (r: LeadRow): boolean => {
      const ex = r.accountExtras || {};
      for (const [key, set] of acctSelEntries) {
        if (!set.has(String(ex[key] ?? "").trim())) return false;
      }
      for (const [key, range] of acctNumEntries) {
        const raw = String(ex[key] ?? "").replace(/[,_\s]/g, "");
        const n = Number(raw);
        if (!Number.isFinite(n)) return false;
        if (range.min && range.min.trim() && n < Number(range.min)) return false;
        if (range.max && range.max.trim() && n > Number(range.max)) return false;
      }
      return true;
    };
    const matchesAdded = (r: LeadRow): boolean => {
      if (!addedFrom && !addedTo) return true;
      const day = (r.addedAt || "").slice(0, 10);
      if (!day) return false;
      if (addedFrom && day < addedFrom) return false;
      if (addedTo && day > addedTo) return false;
      return true;
    };
    const base = rows.filter((r) => (!verifiedOnly || r.leadVerified) && matchesStatus(r) && matchesEmail(r) && matchesStage(r) && matchesTitle(r) && matchesCampaign(r) && matchesAccount(r) && matchesAdded(r));
    if (!q) return base;
    return base.filter((r) => {
      for (const v of Object.values(r.extras || {})) {
        if (String(v).toLowerCase().includes(q)) return true;
      }
      return false;
    });
  }, [rows, search, statusFilter, emailFilter, stageFilter, titleFilter, verifiedOnly, acctFilters, acctNumFilters, campaignFilter, addedFrom, addedTo]);

  /**
   * Apply a change to the rows it touched, then reconcile in the background.
   *
   * Every one of these actions used to await a full refetch of the list, so the whole
   * table — every row object, every avatar, the stat cards — was replaced a beat after
   * the click. That replacement is what reads as a flicker. The server is still the
   * authority; it just stops being the thing the interface waits for.
   */
  const patchRows = useCallback((ids: string[], patch: Partial<LeadRow>) => {
    const idSet = new Set(ids);
    mutate((prev) => {
      if (!prev) return prev as unknown as LeadListResponse;
      return { ...prev, rows: (prev.rows || []).map((r) => (idSet.has(r.id) ? { ...r, ...patch } : r)) };
    });
    // Quietly re-sync once the write has settled, so derived counts catch up without the
    // table being torn down while someone is still looking at it.
    window.setTimeout(() => { void fetchData(); }, 1200);
  }, [mutate, fetchData]);

  async function moveToStage(stage: string) {
    const ids = filteredIds.filter((id) => selected.has(id));
    if (ids.length === 0) return;
    setMovingStage(true);
    try {
      const res = await fetch("/api/leads/stage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, rowIds: ids, stage }),
      });
      if (res.ok) { setSelected(new Set()); patchRows(ids, { stage }); }
    } catch { /* ignore */ } finally { setMovingStage(false); }
  }

  async function pushVerified(ids: string[]) {
    if (ids.length === 0) return;
    setMovingStage(true);
    try {
      const res = await fetch("/api/leads/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, rowIds: ids, verified: true }),
      });
      if (res.ok) { setSelected(new Set()); setVerifyBlock(null); patchRows(ids, { leadVerified: true }); }
    } catch { /* ignore */ } finally { setMovingStage(false); }
  }

  async function verifyLeads(verified: boolean) {
    const ids = filteredIds.filter((id) => selected.has(id));
    if (ids.length === 0) return;
    // Un-verify (remove) has no eligibility rules — apply directly.
    if (!verified) {
      setMovingStage(true);
      try {
        const res = await fetch("/api/leads/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: actorEmail, projectId, rowIds: ids, verified: false }),
        });
        if (res.ok) { setSelected(new Set()); patchRows(ids, { leadVerified: false }); }
      } catch { /* ignore */ } finally { setMovingStage(false); }
      return;
    }
    // Partition the selection: DNC / Not-Interested leads can never enter the
    // Verified Database. Surface exactly which ones (and why) before pushing.
    const selectedRows = filtered.filter((r) => selected.has(r.id));
    const blocked: Array<{ name: string; email: string; reason: string }> = [];
    const eligibleIds: string[] = [];
    for (const r of selectedRows) {
      const reason = verifyBlockReason(r);
      if (reason) blocked.push({ name: leadName(r), email: emailOfRow(r), reason });
      else eligibleIds.push(r.id);
    }
    if (blocked.length > 0) { setVerifyBlock({ blocked, eligibleIds }); return; }
    await pushVerified(eligibleIds);
  }

  async function setLeadDnc(dnc: boolean) {
    const ids = filteredIds.filter((id) => selected.has(id));
    if (ids.length === 0) return;
    if (dnc && !confirm(`Add ${ids.length} lead${ids.length === 1 ? "" : "s"} to Do-Not-Contact? They will be excluded from new campaigns.`)) return;
    setMovingStage(true);
    try {
      const res = await fetch("/api/leads/dnc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, rowIds: ids, dnc }),
      });
      if (res.ok) { setSelected(new Set()); patchRows(ids, { leadDnc: dnc }); }
    } catch { /* ignore */ } finally { setMovingStage(false); }
  }

  const leadName = (r: LeadRow): string => {
    const ex = r.extras || {};
    const full = String(ex["full_name"] || `${ex["first_name"] || ""} ${ex["last_name"] || ""}`.trim());
    return full || emailOfRow(r) || "Lead";
  };
  const verifyBlockReason = (r: LeadRow): string | null => {
    if (r.leadDnc) return "Do Not Contact (lead)";
    if (r.accountDnc) return "Do Not Contact (account)";
    if (r.inboxDnc) return "Inbox DNC (unsubscribed / account mostly negative)";
    if (r.replyStatus?.key === "dnc") return "Do Not Contact (from reply)";
    if (r.replyStatus?.key === "not_interested") return "Not Interested";
    return null;
  };

  const emailOfRow = (r: LeadRow): string => {
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const keyed = Object.entries(r.extras || {}).find(([k, v]) => /email/i.test(k) && EMAIL_RE.test(String(v || "").trim()));
    if (keyed) return String(keyed[1]).trim().toLowerCase();
    for (const v of Object.values(r.extras || {})) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) return s.toLowerCase(); }
    return "";
  };
  // LinkedIn pick mode (HeyReach campaigns): leads are staged by their LinkedIn
  // profile URL instead of email. Rows without one can't be added.
  const requireLinkedin = pickMode?.channel === "linkedin";
  const linkedinOfRow = (r: LeadRow): string => {
    const ex = r.extras || {};
    const direct = String(ex["contact_linkedin"] || "").trim();
    if (direct) return direct;
    for (const [k, val] of Object.entries(ex)) {
      const s = String(val || "").trim();
      if (/linkedin\.com\/in\//i.test(s) && !/company|school|org/i.test(k)) return s;
    }
    return "";
  };
  const rowPickable = (r: LeadRow): boolean => !requireLinkedin || !!linkedinOfRow(r);

  const selectedEmails = useMemo(() => Array.from(new Set(filtered.filter((r) => selected.has(r.id) && !r.leadDnc && !r.inboxDnc && !r.accountDnc).map(emailOfRow).filter(Boolean))), [filtered, selected]);
  const selectedDncCount = useMemo(() => filtered.filter((r) => selected.has(r.id) && r.leadDnc).length, [filtered, selected]);

  const buildLeadInput = useCallback((r: LeadRow): LeadInput | null => {
    const email = emailOfRow(r);
    const linkedin = linkedinOfRow(r);
    if (requireLinkedin ? !linkedin : !email) return null;
    const ex = r.extras || {};
    const full = String(ex["full_name"] || "").trim();
    const first = String(ex["first_name"] || "").trim() || (full ? full.split(/\s+/)[0] : "");
    const last = String(ex["last_name"] || "").trim() || (full ? full.split(/\s+/).slice(1).join(" ") : "");
    const title = String(ex["job_title"] || "").trim();
    const company = String(ex["company_name"] || "").trim();
    const website = String(ex["website"] || "").trim();
    return {
      email,
      first_name: first || undefined,
      last_name: last || undefined,
      company_name: company || undefined,
      website: website || undefined,
      job_title: title || undefined,
      linkedin_url: linkedin || undefined,
      custom_fields: title ? { title } : undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requireLinkedin]);

  const selectedLeadInputs = useMemo(
    () => filtered.filter((r) => selected.has(r.id) && !r.leadDnc && !r.inboxDnc && !r.accountDnc && rowPickable(r)).map(buildLeadInput).filter((x): x is LeadInput => !!x),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, selected, buildLeadInput, requireLinkedin],
  );

  const pickOnStage = pickMode?.onStage;
  const [pickReady, setPickReady] = useState(false);
  useEffect(() => {
    if (!pickMode || pickReady) return;
    const want = pickMode.selectedEmails || [];
    if (want.length > 0 && rows.length === 0) return;
    if (want.length > 0) {
      const wantSet = new Set(want.map((e) => e.toLowerCase()));
      const ids = rows.filter((r) => wantSet.has(emailOfRow(r)) || (requireLinkedin && wantSet.has(linkedinOfRow(r).toLowerCase()))).map((r) => r.id);
      if (ids.length > 0) setSelected(new Set(ids));
    }
    setPickReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, pickMode, pickReady]);
  useEffect(() => {
    if (!pickOnStage || !pickReady) return;
    pickOnStage(selectedLeadInputs);
  }, [pickOnStage, selectedLeadInputs, pickReady]);

  async function createCampaignFromSelection() {
    const staged = selectedLeadInputs;
    if (staged.length === 0) { alert("Select at least one lead that has an email and isn't on DNC."); return; }
    setCreatingCampaign(true);
    try {
      const now = new Date();
      const month = now.toLocaleString("en-US", { month: "long" });
      const res = await fetch("/api/client-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: defaultCampaignName(clientName || "", now),
          month,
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
      setCampaignOpen(false);
      setWizard({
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
  }

  // Distinct reply statuses present, for the filter chips. "dnc" is handled by the
  // dedicated Inbox DNC / DNC chips below, so it is excluded from the auto list.
  const statusOptions = useMemo(() => {
    const seen = new Map<string, { key: string; label: string; tone: string }>();
    for (const r of rows) if (r.replyStatus && r.replyStatus.key !== "dnc") seen.set(r.replyStatus.key, { key: r.replyStatus.key, label: r.replyStatus.label, tone: r.replyStatus.tone });
    return [...seen.values()];
  }, [rows]);
  const anyInCampaign = useMemo(() => rows.some((r) => r.inCampaign), [rows]);
  const anyInboxDnc = useMemo(() => rows.some((r) => r.inboxDnc || r.replyStatus?.key === "dnc"), [rows]);
  const anyAccountDnc = useMemo(() => rows.some((r) => r.accountDnc && !r.leadDnc && !r.inboxDnc && !r.replyStatus), [rows]);
  const anyLeadDnc = useMemo(() => rows.some((r) => r.leadDnc), [rows]);

  // Distinct job titles present, for the Job Title filter dropdown.
  const titleOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const t = String(r.extras?.["job_title"] || "").trim();
      if (t) counts.set(t, (counts.get(t) || 0) + 1);
    }
    return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  }, [rows]);
  const toggleTitle = useCallback((v: string) => {
    setTitleFilter((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  }, []);

  const campaignOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) for (const c of (r.campaigns || [])) counts.set(c, (counts.get(c) || 0) + 1);
    // Include every project campaign, even those with no leads in the current view.
    for (const name of projectCampaignNames) if (!counts.has(name)) counts.set(name, 0);
    return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  }, [rows, projectCampaignNames]);
  const toggleCampaign = useCallback((v: string) => {
    setCampaignFilter((prev) => { const n = new Set(prev); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  }, []);

  const statusFilterOptions = useMemo<Array<{ value: string; label: string }>>(() => {
    const opts: Array<{ value: string; label: string }> = statusOptions.map((s) => ({ value: s.key, label: s.label }));
    if (anyInCampaign) opts.push({ value: "in_campaign", label: "In Campaign" });
    if (anyInboxDnc) opts.push({ value: "inbox_dnc", label: "Inbox DNC" });
    if (anyAccountDnc) opts.push({ value: "dnc", label: "Account DNC" });
    if (anyLeadDnc) opts.push({ value: "lead_dnc", label: "DNC (manual)" });
    opts.push({ value: "none", label: "No reply" });
    return opts;
  }, [statusOptions, anyInCampaign, anyInboxDnc, anyAccountDnc, anyLeadDnc]);

  const accountColumns = useMemo(() => data?.accountColumns || [], [data?.accountColumns]);
  const acctDistinct = useMemo(() => {
    const m: Record<string, Map<string, number>> = {};
    for (const c of accountColumns) if (c.type !== "number") m[c.key] = new Map();
    for (const r of rows) {
      const ex = r.accountExtras || {};
      for (const c of accountColumns) {
        if (c.type === "number") continue;
        const v = String(ex[c.key] ?? "").trim();
        if (!v) continue;
        const mp = m[c.key];
        mp.set(v, (mp.get(v) || 0) + 1);
      }
    }
    return m;
  }, [accountColumns, rows]);
  const toggleAcct = useCallback((key: string, v: string) => {
    setAcctFilters((prev) => {
      const set = new Set(prev[key] || []);
      if (set.has(v)) set.delete(v); else set.add(v);
      return { ...prev, [key]: set };
    });
  }, []);

  const accountFilterGroups = useMemo<AccountFilterGroup[]>(() => accountColumns.map((c) => {
    // A quantity gets a range, whatever type was recorded against it. Columns surfaced
    // from the Required Format are stored as text regardless of what they hold, so
    // trusting the type alone left Employee Count and MAU offering a tick-list of every
    // distinct number in the file.
    const numericByName = looksNumericColumn(c.label || c.key)
      && valuesAreNumeric((acctDistinct[c.key] || new Map<string, number>()).keys());
    if (c.type === "number" || numericByName) {
      const range = acctNumFilters[c.key] || { min: "", max: "" };
      return {
        key: `acctnum:${c.key}`, label: c.label, kind: "range", icon: "number",
        min: range.min, max: range.max,
        onRange: (p: { min?: string; max?: string }) => setAcctNumFilters((prev) => ({ ...prev, [c.key]: { min: range.min, max: range.max, ...p } })),
      } as AccountFilterGroup;
    }
    const opts = [...(acctDistinct[c.key] || new Map<string, number>()).entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: `${value} (${count})` }));
    return {
      key: `acct:${c.key}`, label: c.label, kind: "select", icon: "text",
      options: opts, values: Array.from(acctFilters[c.key] || []),
      onToggle: (v: string) => toggleAcct(c.key, v),
      onClear: () => setAcctFilters((prev) => ({ ...prev, [c.key]: new Set() })),
    } as AccountFilterGroup;
  }), [accountColumns, acctDistinct, acctFilters, acctNumFilters, toggleAcct]);

  const leadFilterGroups = useMemo<AccountFilterGroup[]>(() => [
    {
      key: "job_role",
      label: "Job Role",
      kind: "select",
      icon: "text",
      options: titleOptions.map((t) => ({ value: t.value, label: `${t.value} (${t.count})` })),
      values: Array.from(titleFilter),
      onToggle: (v) => toggleTitle(v),
      onClear: () => setTitleFilter(new Set()),
    },
    {
      key: "status",
      label: "Status",
      kind: "select",
      icon: "tag",
      options: statusFilterOptions,
      values: Array.from(statusFilter),
      onToggle: (v) => toggleStatus(v),
      onClear: () => setStatusFilter(new Set()),
    },
    {
      key: "has_email",
      label: "Email",
      kind: "select",
      icon: "text",
      options: [{ value: "has", label: "Has email" }, { value: "none", label: "No email" }],
      values: Array.from(emailFilter),
      onToggle: (v) => toggleEmail(v),
      onClear: () => setEmailFilter(new Set()),
    },
    ...(campaignOptions.length > 0 ? [{
      key: "campaign",
      label: "Campaign",
      kind: "select" as const,
      icon: "tag" as const,
      options: [...campaignOptions.map((c) => ({ value: c.value, label: `${c.value} (${c.count})` })), { value: "__none", label: "Not in a campaign" }],
      values: Array.from(campaignFilter),
      onToggle: (v: string) => toggleCampaign(v),
      onClear: () => setCampaignFilter(new Set()),
    }] : []),
    ...accountFilterGroups,
  ], [titleOptions, titleFilter, toggleTitle, statusFilterOptions, statusFilter, toggleStatus, emailFilter, toggleEmail, campaignOptions, campaignFilter, toggleCampaign, accountFilterGroups]);

  const acctAppliedCount = useMemo(
    () => Object.values(acctFilters).filter((s) => s.size > 0).length + Object.values(acctNumFilters).filter((r) => (r.min && r.min.trim()) || (r.max && r.max.trim())).length,
    [acctFilters, acctNumFilters],
  );
  const appliedFilterCount = (titleFilter.size > 0 ? 1 : 0) + (statusFilter.size > 0 ? 1 : 0) + (emailFilter.size > 0 ? 1 : 0) + (campaignFilter.size > 0 ? 1 : 0) + acctAppliedCount;
  const clearAllLeadFilters = useCallback(() => { setTitleFilter(new Set()); setStatusFilter(new Set()); setEmailFilter(new Set()); setCampaignFilter(new Set()); setAcctFilters({}); setAcctNumFilters({}); }, []);

  // Leads kept OUT of the tab for missing a mandatory column. Shown inside the Filters
  // modal with every column so the user can see which field is blank, and exported so
  // they can fill it in and re-upload.
  const rejectedLeadColumns = useMemo(() => {
    const out = (data?.columns || []).filter((c) => c.key !== "website").map((c) => ({ key: c.key, label: c.label }));
    const seen = new Set(out.map((c) => c.key));
    // A key that exists only on rejected rows still needs a column, otherwise a file
    // whose rows were ALL rejected would show nothing.
    for (const r of (data?.rejectedRows || [])) {
      for (const k of Object.keys(r.extras || {})) {
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: k.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()) });
      }
    }
    return out;
  }, [data?.columns, data?.rejectedRows]);
  const rejectedLeadRows = useMemo(
    () => (data?.rejectedRows || []).map((r) => ({ values: r.extras || {}, missing: Array.isArray(r.missing) ? r.missing : [] })),
    [data?.rejectedRows],
  );
  const exportRejectedLeads = useCallback((rows: Array<{ values: Record<string, string>; missing: string[] }>) => {
    if (rows.length === 0) return;
    const headerRow = ["Missing columns", ...rejectedLeadColumns.map((c) => c.label)];
    const dataRows = rows.map((r) => [r.missing.join(", "), ...rejectedLeadColumns.map((c) => r.values[c.key] || "")]);
    downloadCsv([headerRow, ...dataRows], `${(clientName || "leads").replace(/\s+/g, "_")}_rejected_leads_${rows.length}_${new Date().toISOString().slice(0, 10)}.csv`);
  }, [rejectedLeadColumns, clientName]);

  function colLetter(n: number): string {
    let s = "";
    let x = n;
    while (x >= 0) {
      s = String.fromCharCode(65 + (x % 26)) + s;
      x = Math.floor(x / 26) - 1;
    }
    return s;
  }

  const filteredIds = useMemo(() => filtered.map((r) => r.id), [filtered]);
  // Cap rendered DOM rows so switching to a 10k+ lead list stays snappy. Selection,
  // export and counts still operate on the full filtered set, not just what's shown.
  const RENDER_CAP = 600;
  const orderedFiltered = useMemo(() => {
    if (!pickMode) return filtered;
    const sel: LeadRow[] = [];
    const rest: LeadRow[] = [];
    for (const r of filtered) (selected.has(r.id) ? sel : rest).push(r);
    return [...sel, ...rest];
  }, [filtered, pickMode, selected]);
  const visibleRows = useMemo(() => orderedFiltered.slice(0, RENDER_CAP), [orderedFiltered]);
  const capped = filtered.length > RENDER_CAP;
  // In LinkedIn pick mode, select-all and its counters only span rows with a LinkedIn URL.
  const selectableIds = useMemo(() => (requireLinkedin ? filtered.filter(rowPickable).map((r) => r.id) : filteredIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, filteredIds, requireLinkedin]);
  const selectedVisible = useMemo(() => selectableIds.filter((id) => selected.has(id)), [selectableIds, selected]);
  const allVisibleSelected = selectableIds.length > 0 && selectedVisible.length === selectableIds.length;
  const someVisibleSelected = selectedVisible.length > 0 && !allVisibleSelected;

  function toggleRow(id: string) {
    if (requireLinkedin) {
      const r = filtered.find((x) => x.id === id);
      if (r && !rowPickable(r)) return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of selectableIds) next.delete(id);
      } else {
        for (const id of selectableIds) next.add(id);
      }
      return next;
    });
  }
  function clearSelection() { setSelected(new Set()); }

  function exportRows(scope: "selected" | "all") {
    const source = scope === "selected" ? filtered.filter((r) => selected.has(r.id)) : filtered;
    if (source.length === 0) return;
    /**
     * Everything the table is showing, not only the format columns.
     *
     * Status, Campaign and Date Imported are pinned columns rendered beside the dynamic
     * ones, and leaving them out meant the export disagreed with the screen it was taken
     * from — the three facts somebody most often exports a selection to act on were the
     * three the file did not carry.
     */
    const headerRow = [...columns.map((c) => c.label), "Status", "Campaign", "Date Imported"];
    const dataRows = source.map((r) => [
      ...columns.map((c) => r.extras?.[c.key] || ""),
      effectiveLeadStatus(r).label,
      (r.campaigns || []).join(", "),
      formatImported(r.addedAt)?.iso || "",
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
    const safe = (clientName || "leads").replace(/\s+/g, "_");
    a.download = `${safe}_leads_${scope === "selected" ? `${source.length}_selected` : `${source.length}`}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      {/* Header (above cards) — mirrors the Accounts toolbar layout */}
      <div className="flex items-end justify-between gap-3 flex-wrap mb-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => { setStatusFilter(new Set()); setEmailFilter(new Set()); setStageFilter("all"); setTitleFilter(new Set()); setSearch(""); }}
            title="Show all leads"
            className="flex items-center gap-2 rounded-lg -mx-1 px-1 hover:bg-slate-50 transition-colors"
          >
            {verifiedOnly ? <BadgeCheck size={18} className="text-emerald-600" /> : <Users size={18} className="text-[#6800FF]" />}
            <h2 className="text-[18px] font-bold text-slate-900">{verifiedOnly ? "Verified Leads" : "Leads"}</h2>
            <span className="text-[13px] font-semibold text-slate-400">{(verifiedOnly ? rows.filter((r) => r.leadVerified).length : rows.length).toLocaleString()}</span>
          </button>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            {verifiedOnly ? "Verified leads — campaigns run from here" : clientName ? `Leads for ${clientName}` : "All leads in this project"}
            {!importOnly && data?.googleSheet && (
              <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#6800FF]">
                <Link2 size={9} /> {data.googleSheet.tabTitle}
              </span>
            )}
            {data?.syncError && (
              <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700">
                <AlertTriangle size={9} /> {data.syncError}
              </span>
            )}
            {updatedAt && <span className="ml-1.5 text-slate-400">· synced {new Date(updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-nowrap flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lead, name, email…"
              className="w-full h-9 pl-8 pr-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <div className="inline-flex items-center gap-1 h-9 px-2.5 bg-white border border-slate-200 rounded-lg shrink-0" title="Filter by the date leads were added">
            <CalendarDays size={13} className="text-slate-400 shrink-0" />
            <input type="date" value={addedFrom} onChange={(e) => setAddedFrom(e.target.value)} className="w-[108px] text-xs bg-transparent focus:outline-none text-slate-600" title="Date imported from" />
            <span className="text-slate-300 text-xs">–</span>
            <input type="date" value={addedTo} onChange={(e) => setAddedTo(e.target.value)} className="w-[108px] text-xs bg-transparent focus:outline-none text-slate-600" title="Date imported to" />
            {(addedFrom || addedTo) && (
              <button onClick={() => { setAddedFrom(""); setAddedTo(""); }} className="text-slate-400 hover:text-rose-600 shrink-0" title="Clear date filter"><X size={12} /></button>
            )}
          </div>
          <button onClick={fetchData} disabled={refreshing} className="inline-flex items-center justify-center w-9 h-9 shrink-0 text-slate-500 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          </button>
          <button onClick={() => exportRows(selected.size > 0 ? "selected" : "all")} disabled={filtered.length === 0} className="inline-flex items-center gap-1.5 h-9 px-3 shrink-0 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-60" title={selected.size > 0 ? `Export ${selected.size} selected` : "Export all visible leads as CSV"}>
            <Download size={12} /> {selected.size > 0 ? `Export ${selected.size}` : "Export"}
          </button>
          {!pickMode && !readOnly && (
            <div className="relative shrink-0">
              <button onClick={() => setAddLeadsMenuOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">
                <Plus size={12} /> Add Leads <ChevronDown size={11} />
              </button>
              {addLeadsMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setAddLeadsMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-40 bg-white border border-slate-200 rounded-lg shadow-lg min-w-[240px] py-1">
                    <button onClick={() => { setTemplateOpen(true); setAddLeadsMenuOpen(false); }} disabled={uploading} className="w-full text-left px-3 py-2 text-[12px] text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-60">
                      <FileText size={12} className="text-slate-500" /> {verifiedOnly ? "Import to Verified" : "Import (required format)"}
                    </button>
                    {isSuperadmin && (
                      <>
                        <div className="border-t border-slate-100 my-1" />
                        <button
                          onClick={async () => {
                            setAddLeadsMenuOpen(false);
                            const total = data?.totals?.uploaded ?? 0;
                            const typed = window.prompt(`This will permanently remove all ${total.toLocaleString()} leads for this client, disconnect any linked Google Sheet, clear all column mappings, and unlink leads from accounts. Smartlead campaign data is NOT affected.\n\nType DELETE to confirm:`);
                            if (typed !== "DELETE") return;
                            setUploadError("");
                            setUploadFlash("");
                            try {
                              const res = await fetch("/api/leads/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId }) });
                              const j = await res.json().catch(() => ({}));
                              if (!res.ok) { setUploadError(j.error || "Reset failed"); return; }
                              setUploadFlash(`Removed all leads for this client${j.sheetDeleted ? " (Google Sheet disconnected)" : ""}. Connect a sheet or upload a file to start over.`);
                              await fetchData();
                            } catch (e) {
                              setUploadError(e instanceof Error ? e.message : "Network error");
                            }
                          }}
                          className="w-full text-left px-3 py-2 text-[12px] text-rose-700 hover:bg-rose-50 inline-flex items-center gap-2 font-semibold"
                        >
                          <Trash2 size={12} /> Remove all data…
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
            }}
          />
        </div>
      </div>

      {(uploadError || uploadFlash) && (
        <div className={`mb-3 text-xs px-3 py-2 rounded-lg border flex items-center justify-between gap-3 ${uploadError ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
          <span>{uploadError || uploadFlash}</span>
          {!uploadError && rejectedLeadRows.length > 0 && (
            <button onClick={openRejected} className="shrink-0 inline-flex items-center gap-1 font-semibold text-rose-700 hover:text-rose-800 underline">
              View {rejectedLeadRows.length} rejected
            </button>
          )}
        </div>
      )}

      {!hideStats && (
      <FlipStats kind="leads" projectId={projectId} actor={actorEmail}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* Total first, then the three buckets it splits into — the same shape the
              Accounts tab reads in. Every imported lead is in exactly one bucket: net new
              until somebody verifies it, or junk, or DNC. Total keeps counting a lead
              after it moves to the Verified Database, which is why it never drops when
              Net New does. */}
          {(() => {
            const totalLeads = rows.length;
            const verifiedLeads = rows.filter((r) => r.leadVerified).length;
            const on = stageFilter === "all";
            return (
              <button
                onClick={() => setStageFilter("all")}
                title="Every lead in this project"
                className={`text-left rounded-2xl border bg-white px-4 py-3.5 transition-all ${on ? "border-[#6800FF] ring-2 ring-[#6800FF]/15" : "border-slate-200 hover:border-slate-300"}`}
              >
                <div className="flex items-start justify-between">
                  <span className="w-8 h-8 rounded-md flex items-center justify-center bg-slate-100 text-slate-600"><Users size={15} /></span>
                </div>
                <p className="text-[26px] font-bold text-slate-900 mt-2 tabular-nums leading-none">{totalLeads.toLocaleString()}</p>
                <p className="text-[11.5px] font-semibold text-slate-500 mt-1">Total leads</p>
                <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700" title="Already pushed to the Verified Database">
                    <BadgeCheck size={10} /> {verifiedLeads.toLocaleString()} verified
                  </span>
                </div>
              </button>
            );
          })()}
          {LEAD_CARDS.map((card) => {
            // Counted off the loaded rows rather than the server's stageCounts so the
            // cards move the instant a verify / junk / DNC lands, instead of a beat later
            // when the list refetches.
            const value = bucketCounts[card.key] ?? 0;
            const pct = rows.length ? Math.round((value / rows.length) * 100) : 0;
            const t = CARD_TONE[card.tone] || CARD_TONE.slate;
            const Icon = card.icon;
            const on = card.clickable && stageFilter === card.key;
            const content = (
              <>
                <div className="flex items-start justify-between">
                  <span className={`w-8 h-8 rounded-md flex items-center justify-center ${t.chip}`}><Icon size={15} /></span>
                  <span className="text-[11px] font-semibold text-slate-400">{`${pct}%`}</span>
                </div>
                <p className="text-[26px] font-bold text-slate-900 mt-2 tabular-nums leading-none">{value.toLocaleString()}</p>
                <p className="text-[11.5px] font-semibold text-slate-500 mt-1 truncate" title={card.label}>{card.label}</p>
                <div className="mt-2.5 h-1 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${t.bar}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
              </>
            );
            return card.clickable ? (
              <button key={card.key} onClick={() => setStageFilter(on ? "all" : card.key)} className={`text-left rounded-2xl border bg-white px-4 py-3.5 transition-all ${on ? "border-[#6800FF] ring-2 ring-[#6800FF]/15" : "border-slate-200 hover:border-slate-300"}`}>{content}</button>
            ) : (
              <div key={card.key} className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">{content}</div>
            );
          })}
        </div>
      </FlipStats>
      )}



    {/* The Required Format is the contract — a header outside it is not imported, and
        saying so beats leaving somebody to hunt for a column that never arrived. */}
    {(data?.columnsOutsideFormat?.length || 0) > 0 && (
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-900">
        <b>{data!.columnsOutsideFormat!.length}</b> column{data!.columnsOutsideFormat!.length === 1 ? "" : "s"} in the uploaded file {data!.columnsOutsideFormat!.length === 1 ? "was" : "were"} not imported — not part of the required format:{" "}
        <span className="font-semibold">{data!.columnsOutsideFormat!.join(", ")}</span>.
        <span className="text-amber-700"> Add them in Required Format if they belong, then re-sync.</span>
      </div>
    )}

    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* One row at every width, matching the Accounts bar. */}
      <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 flex-nowrap">
        <button onClick={() => setFiltersOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <Filter size={12} /> Filters
          {appliedFilterCount > 0 && <span className="ml-0.5 text-[10px] font-bold text-white bg-[#6800FF] px-1.5 py-0.5 rounded-full leading-none">{appliedFilterCount}</span>}
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11.5px] text-slate-500 mr-1 hidden sm:inline whitespace-nowrap">Showing <span className="font-semibold text-slate-700">{filtered.length.toLocaleString()}</span> of {(verifiedOnly ? rows.filter((r) => r.leadVerified).length : rows.length).toLocaleString()}</span>
        </div>
      </div>

      {!readOnly && selected.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-3rem)] max-w-5xl">
          <div className="w-full bg-white/95 backdrop-blur border border-slate-200 rounded-2xl shadow-xl ring-1 ring-black/5 px-4 py-2.5 flex items-center gap-x-4 gap-y-2 flex-wrap justify-between">
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-lg bg-[#6800FF] text-white text-[11px] font-bold tabular-nums shrink-0">{selected.size.toLocaleString()}</span>
              <span className="text-[12.5px] font-semibold text-slate-800">lead{selected.size === 1 ? "" : "s"} selected</span>
              <button onClick={clearSelection} className="text-[11.5px] font-semibold text-slate-400 hover:text-slate-700 border-l border-slate-200 pl-2.5 transition-colors">Clear</button>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
            {pickMode ? (
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#6800FF]"><Check size={12} /> {selectedLeadInputs.length} staged for this campaign</span>
            ) : verifiedOnly ? (
              <>
                <button onClick={createCampaignFromSelection} disabled={creatingCampaign || selectedLeadInputs.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50" title={selectedLeadInputs.length === 0 ? "Select leads with an email" : "Create a new campaign from the selected leads"}>
                  {creatingCampaign ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Create Campaign{selectedLeadInputs.length > 0 ? ` (${selectedLeadInputs.length})` : ""}
                </button>
                <button onClick={() => setCampaignOpen(true)} disabled={selectedEmails.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#6800FF] bg-white border border-[#6800FF]/40 hover:bg-violet-50 rounded-lg disabled:opacity-50" title={selectedEmails.length === 0 ? "Selected leads have no email" : "Add to an existing campaign"}>
                  <Zap size={12} /> Add to Campaign{selectedEmails.length > 0 ? ` (${selectedEmails.length})` : ""}
                </button>
                {canRemoveVerified && (
                  <button onClick={() => verifyLeads(false)} disabled={movingStage} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg disabled:opacity-50">
                    <X size={12} /> Remove from Verified DB
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Move to</span>
                {/* One segmented control rather than loose outlined buttons: the stages are a
                    single choice, and giving each its own box made them read as heavy as the
                    actions they sit beside. */}
                <div className="inline-flex items-center rounded-lg border border-slate-200 divide-x divide-slate-200 overflow-hidden">
                  {MOVE_TO_STAGES.map((s) => (
                    <button key={s.key} disabled={movingStage} onClick={() => moveToStage(s.key)} className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition-colors" title={`Move to ${s.label}`}>
                      {s.key === "junk" ? "Junk" : s.label.replace(" Enrichment in progress", "").replace(" Lead List", "")}
                    </button>
                  ))}
                </div>
                {(isAdmin || canDnc) && !readOnly && (
                  <>
                    <span className="w-px h-5 bg-slate-200 mx-0.5" />
                    <button onClick={() => verifyLeads(true)} disabled={movingStage} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors" title="Push selected leads to the Verified Database">
                      <BadgeCheck size={12} /> Push to Verified DB
                    </button>
                  </>
                )}
              </>
            )}
            {(isAdmin || canDnc) && !pickMode && (
              selectedDncCount > 0 && selectedDncCount === selected.size ? (
                <button onClick={() => setLeadDnc(false)} disabled={movingStage} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 rounded-lg disabled:opacity-50 transition-colors">
                  <X size={12} /> Remove from DNC
                </button>
              ) : (
                <button onClick={() => setLeadDnc(true)} disabled={movingStage} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg disabled:opacity-50 transition-colors" title="Add selected leads to Do-Not-Contact">
                  <Ban size={12} /> Add to DNC
                </button>
              )
            )}
            <span className="w-px h-5 bg-slate-200 mx-0.5" />
            {/* Export is the one action here that changes nothing, so it carries the least
                weight of the three. */}
            <button onClick={() => exportRows("selected")} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors" title="Download the selected leads as CSV">
              <Download size={12} /> Export CSV
            </button>
            </div>
          </div>
        </div>
      )}

      {campaignOpen && (
        <LeadsCampaignModal
          actor={actorEmail}
          projectId={projectId}
          emails={selectedEmails}
          creating={creatingCampaign}
          onCreateNew={() => { void createCampaignFromSelection(); }}
          onClose={() => setCampaignOpen(false)}
          onDone={() => { setCampaignOpen(false); setSelected(new Set()); }}
        />
      )}

      {filtersOpen && (
        <AccountsFiltersModal
          viewLabel={verifiedOnly ? "Verified Leads" : "Leads"}
          groups={leadFilterGroups}
          resultCount={filtered.length}
          initialKey={filtersInitialKey}
          rejected={rejectedLeadRows.length > 0 ? {
            label: "Rejected leads",
            emptyHint: "Not imported — missing one or more mandatory columns. Fill these in and re-upload.",
            columns: rejectedLeadColumns,
            rows: rejectedLeadRows,
            onExport: exportRejectedLeads,
          } : undefined}
          onClearAll={clearAllLeadFilters}
          onClose={() => { setFiltersOpen(false); setFiltersInitialKey(undefined); }}
        />
      )}

      {templateOpen && (
        <SheetTemplateModal
          kind="leads"
          projectId={projectId}
          actorEmail={actorEmail}
          clientName={clientName}
          onUpload={handleUpload}
          uploading={uploading}
          uploadFlash={uploadFlash}
          uploadError={uploadError}
          toVerified={verifiedOnly}
          onClose={() => setTemplateOpen(false)}
        />
      )}

      {verifyBlock && (
        <>
          <div className="fixed inset-0 z-[60] bg-black/40" onClick={() => setVerifyBlock(null)} />
          <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[85vh] overflow-hidden flex flex-col">
            <header className="px-6 py-4 border-b border-slate-100 flex items-start gap-3">
              <span className="mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex-shrink-0"><Ban size={16} /></span>
              <div className="flex-1 min-w-0">
                <h2 className="text-[15px] font-bold text-slate-900">{verifyBlock.blocked.length} lead{verifyBlock.blocked.length === 1 ? "" : "s"} can&apos;t be added to the Verified Database</h2>
                <p className="text-[12.5px] text-slate-500 mt-0.5">Do-Not-Contact and Not-Interested leads are excluded so they&apos;re never contacted again.</p>
              </div>
              <button onClick={() => setVerifyBlock(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
            </header>
            <div className="flex-1 overflow-y-auto px-6 py-3">
              <div className="divide-y divide-slate-100">
                {verifyBlock.blocked.map((b, i) => (
                  <div key={i} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-slate-900 truncate">{b.name}</div>
                      <div className="text-[11.5px] text-slate-500 truncate">{b.email}</div>
                    </div>
                    <span className="text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-100 rounded-full px-2.5 py-1 whitespace-nowrap flex-shrink-0">{b.reason}</span>
                  </div>
                ))}
              </div>
            </div>
            <footer className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[12.5px] text-slate-500">
                {verifyBlock.eligibleIds.length > 0
                  ? `${verifyBlock.eligibleIds.length} eligible lead${verifyBlock.eligibleIds.length === 1 ? "" : "s"} can still be added.`
                  : "No eligible leads remain in this selection."}
              </span>
              <div className="flex items-center gap-2">
                <button onClick={() => setVerifyBlock(null)} className="px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
                <button
                  onClick={() => void pushVerified(verifyBlock.eligibleIds)}
                  disabled={verifyBlock.eligibleIds.length === 0 || movingStage}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                >
                  {movingStage ? <Loader2 size={13} className="animate-spin" /> : <BadgeCheck size={13} />} Verify {verifyBlock.eligibleIds.length} eligible
                </button>
              </div>
            </footer>
          </div>
        </>
      )}

      {editLead && (
        <EditRowModal
          title={`Edit lead${editLead.leadCode ? ` · ${editLead.leadCode}` : ""}`}
          subtitle={editLead.extras?.["full_name"] || editLead.extras?.["email"] || ""}
          fields={(data?.columns || []).filter((c) => c.key !== "website").map((c) => ({ key: c.key, label: c.label, type: c.type }))}
          values={editLead.extras || {}}
          onSave={async (updates) => {
            const res = await fetch("/api/leads/edit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, rowId: editLead.id, updates }) });
            const j = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(j.error || "Save failed");
            // Patch just the edited row from the server's response.
            //
            // Refetching the whole list here is what emptied the table: an edit kicks off
            // an account re-link in the background, and a list read landing inside that
            // window sees a half-rebuilt account set — so every column came back blank
            // until the user hit refresh. The edit already returns the saved row, so
            // there is nothing to go back for.
            const savedId = editLead.id;
            const savedExtras = (j.extras || {}) as Record<string, string>;
            mutate((prev) => {
              if (!prev) return prev as unknown as LeadListResponse;
              return {
                ...prev,
                rows: (prev.rows || []).map((r) =>
                  String(r.id) === String(savedId) ? { ...r, ...savedExtras, extras: savedExtras } : r,
                ),
              };
            });
            // Only when the edit could change which ACCOUNT a lead belongs to is a
            // reload warranted, and even then it waits for the re-link to settle.
            if (j.relinked) window.setTimeout(() => { void fetchData(); }, 2500);
          }}
          onClose={() => setEditLead(null)}
        />
      )}

      {!pickMode && wizard && (
        <CampaignSetupWizard
          smartleadCampaignId={wizard.smartleadCampaignId}
          campaignName={wizard.campaignName}
          clientName={clientName || ""}
          localCampaignId={wizard.localCampaignId}
          initialStagedLeads={wizard.staged}
          projectId={projectId}
          actorEmail={actorEmail}
          onClose={() => setWizard(null)}
          onDone={() => { setWizard(null); setSelected(new Set()); void fetchData(); }}
        />
      )}

      {!importOnly && viewMode === "sheet" && data?.googleSheet ? (
        <div className="p-4">
          <SheetEmbed
            sheetUrl={data.googleSheet.sheetUrl}
            spreadsheetId={data.googleSheet.spreadsheetId}
            tabSheetId={data.googleSheet.tabSheetId}
            tabTitle={data.googleSheet.tabTitle}
          />
        </div>
      ) : (
      <>
      <div className={pickMode ? (pickMode.fill ? "min-h-[60vh] max-h-[calc(100vh-290px)] overflow-auto" : "min-h-[320px] max-h-[58vh] overflow-auto") : "min-h-[calc(100vh-240px)] max-h-[calc(100vh-150px)] overflow-auto"}>
        {loading && rows.length === 0 ? (
          <PageLoader label="Loading leads" />
        ) : error ? (
          <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-sm text-slate-400">
            <Users size={22} className="text-slate-300 mx-auto mb-2" />
            {rows.length > 0 ? "No matches for your search." : (
              <>
                No leads yet for this client.<br />
                <span className="text-[11px] text-slate-400">Connect a Google Sheet or upload an XLSX to get started.</span>
              </>
            )}
          </div>
        ) : (
          <table className="w-full border-collapse text-[12.5px]" style={{ minWidth: "100%" }}>
            <thead>
              <tr className="sticky top-0 z-20 bg-white">
                <th className="sticky left-0 z-30 bg-white w-10 px-3 py-2.5 text-center border-b border-r border-slate-200">
                  {!readOnly && (
                  <input
                    type="checkbox"
                    aria-label="Select all visible leads"
                    checked={allVisibleSelected}
                    ref={(el) => { if (el) el.indeterminate = someVisibleSelected; }}
                    onChange={toggleAllVisible}
                    className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]"
                  />
                  )}
                </th>
                {columns.map((c, idx) => {
                  const w = idx !== 0 ? colWidths[c.key] : undefined;
                  const th = (
                  <th
                    key={c.key}
                    draggable={!isColResizing}
                    onDragStart={(e) => { dragColIdx.current = idx; e.dataTransfer.effectAllowed = "move"; }}
                    onDragOver={(e) => { e.preventDefault(); if (dragOverIdx !== idx) setDragOverIdx(idx); }}
                    onDragLeave={() => setDragOverIdx((v) => (v === idx ? null : v))}
                    onDrop={() => { const from = dragColIdx.current; dragColIdx.current = null; setDragOverIdx(null); if (from !== null) reorderColumns(from, idx); }}
                    onDragEnd={() => { dragColIdx.current = null; setDragOverIdx(null); }}
                    title="Drag to reorder column"
                    style={w ? { width: w, minWidth: w, maxWidth: w } : undefined}
                    className={`relative px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-r border-slate-200 cursor-move select-none whitespace-nowrap ${idx === 0 ? "sticky left-10 z-30 bg-white w-[230px] min-w-[230px] max-w-[230px]" : (w ? "" : "min-w-[160px]")} ${dragOverIdx === idx ? "bg-violet-50 border-l-2 border-l-[#6800FF]" : ""}`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <GripVertical size={11} className="text-slate-300 shrink-0" />
                      <span>{c.label}</span>
                      {!c.sourceHeader && (
                        <span className="ml-0.5 text-[9px] font-normal text-amber-600 normal-case" title="No matching column found in your sheet. Rename the sheet header to match this label.">· unmapped</span>
                      )}
                    </span>
                    {idx !== 0 && (
                      <span
                        onMouseDown={startColResize(c.key, w || 160)}
                        onClick={(e) => e.stopPropagation()}
                        draggable={false}
                        onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        title="Drag to resize column"
                        className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-[#6800FF]/40 z-10"
                      />
                    )}
                  </th>
                  );
                  if (idx !== 0) return th;
                  return (
                    <Fragment key={c.key}>
                      {th}
                      <th className="sticky left-[270px] z-30 bg-white px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-r border-slate-200 w-[124px] min-w-[124px] max-w-[124px] whitespace-nowrap">Status</th>
                      <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-r border-slate-200 min-w-[170px] whitespace-nowrap">Campaign</th>
                    </Fragment>
                  );
                })}
                <th className="px-3 py-2.5 text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 w-[130px] min-w-[130px] whitespace-nowrap" title="When this lead was first imported into Data Building">Date Imported</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r, i) => {
                const isSelected = selected.has(r.id);
                const isFocused = highlightId === r.id;
                const noLinkedin = requireLinkedin && !rowPickable(r);
                return (
                <tr
                  key={r.id || i}
                  ref={(el) => { if (el && r.id) rowRefs.current.set(r.id, el); }}
                  className={`group transition-colors ${isFocused ? "bg-violet-50 ring-2 ring-inset ring-[#6800FF]" : isSelected ? "bg-violet-50/40" : "hover:bg-slate-50/70"} ${noLinkedin ? "opacity-55" : ""}`}
                >
                  <td className={`sticky left-0 z-10 w-10 px-3 py-2.5 text-center border-b border-r border-slate-100 border-r-slate-200 ${isSelected || isFocused ? "bg-violet-50" : "bg-white group-hover:bg-slate-50"}`}>
                    {!readOnly && (
                    <input
                      type="checkbox"
                      aria-label={`Select lead ${i + 1}`}
                      checked={isSelected}
                      disabled={noLinkedin}
                      onChange={() => toggleRow(r.id)}
                      title={noLinkedin ? "No LinkedIn profile URL — can't be added to a LinkedIn campaign" : undefined}
                      className={`w-3.5 h-3.5 accent-[#6800FF] ${noLinkedin ? "cursor-not-allowed" : "cursor-pointer"}`}
                    />
                    )}
                  </td>
                  {columns.map((c, ci) => {
                    const v = r.extras?.[c.key] || "";
                    const cw = ci !== 0 ? colWidths[c.key] : undefined;
                    const cwStyle = cw ? { width: cw, minWidth: cw, maxWidth: cw } : undefined;
                    if (ci === 0) {
                      const st = effectiveLeadStatus(r);
                      return (
                        <Fragment key={c.key}>
                        <td className={`sticky left-10 z-10 px-3 py-2 border-b border-r border-slate-100 border-r-slate-200 w-[230px] min-w-[230px] max-w-[230px] ${isSelected || isFocused ? "bg-violet-50" : "bg-white group-hover:bg-slate-50"}`}>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <LeadAvatar name={v} />
                            <div className="min-w-0 flex-1">
                              <span className="text-[13px] font-semibold text-slate-800 truncate block">{v || "—"}</span>
                              <span className="flex items-center gap-1.5">
                                {r.leadCode && <span className="text-[10px] font-medium text-slate-400 tabular-nums">{r.leadCode}</span>}
                                {requireLinkedin && (noLinkedin
                                  ? <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded" title="No LinkedIn profile URL on this lead">No LinkedIn</span>
                                  : <span className="text-[9px] font-bold uppercase tracking-wider text-[#0a66c2] bg-[#0a66c2]/10 px-1.5 py-0.5 rounded" title="Has a LinkedIn profile URL">in</span>)}
                              </span>
                            </div>
            {canEditRows && (
                              <button onClick={(e) => { e.stopPropagation(); setEditLead(r); }} title="Edit this lead" className="shrink-0 p-1 rounded-md text-slate-400 hover:text-[#6800FF] hover:bg-[#f0e6ff] transition-colors">
                                <Pencil size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className={`sticky left-[270px] z-10 px-3 py-2 border-b border-r border-slate-100 border-r-slate-200 w-[124px] min-w-[124px] max-w-[124px] ${isSelected || isFocused ? "bg-violet-50" : "bg-white group-hover:bg-slate-50"}`}>
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${st.cls}`} title={r.replyStatus?.repliedAt ? `${st.label} · ${new Date(r.replyStatus.repliedAt).toLocaleDateString()}` : st.label}>
                            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} /> {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 border-b border-r border-slate-100 border-r-slate-200">
                          {(r.campaigns && r.campaigns.length > 0) ? (
                            <div className="flex flex-wrap gap-1">
                              {r.campaigns.map((c, ci2) => (
                                <span key={ci2} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 whitespace-nowrap max-w-[200px] truncate" title={c}>
                                  <Zap size={9} className="shrink-0" /> {c}
                                </span>
                              ))}
                            </div>
                          ) : <span className="text-slate-300">—</span>}
                        </td>
                        </Fragment>
                      );
                    }
                    if (!v) return <td key={c.key} style={cwStyle} className="px-3 py-2 border-b border-r border-slate-100 border-r-slate-200 text-slate-300">—</td>;
                    if (c.type === "url") {
                      const href = v.startsWith("http") ? v : `https://${v}`;
                      return (
                        <td key={c.key} style={cwStyle} className="px-3 py-2 border-b border-r border-slate-100 border-r-slate-200 text-[#6800FF] truncate max-w-[280px]">
                          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{v}</a>
                        </td>
                      );
                    }
                    return (
                      <td key={c.key} style={cwStyle} className="px-3 py-2 border-b border-r border-slate-100 border-r-slate-200 text-slate-700 truncate max-w-[280px]">{v}</td>
                    );
                  })}
                  {(() => {
                    const dt = formatImported(r.addedAt);
                    return (
                      <td className="px-3 py-2 border-b border-slate-100 text-slate-600 text-[11.5px] whitespace-nowrap" title={dt?.iso}>
                        {dt ? (
                          <span className="inline-flex items-baseline gap-1">
                            <span className="font-medium text-slate-700">{dt.primary}</span>
                            {dt.secondary && <span className="text-slate-400 text-[10px]">{dt.secondary}</span>}
                          </span>
                        ) : <span className="text-slate-300">—</span>}
                      </td>
                    );
                  })()}
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {capped && (
          <p className="text-center text-[11.5px] text-slate-500 py-3 border-t border-slate-100">
            Showing the first <b>{RENDER_CAP.toLocaleString()}</b> of <b>{filtered.length.toLocaleString()}</b> leads — use search or a stage filter to narrow. Export, select-all and counts still cover all {filtered.length.toLocaleString()}.
          </p>
        )}
      </div>
      </>
      )}

      {sheetModalOpen && !importOnly && (
        <LeadsConnectSheetModal
          actor={actorEmail}
          projectId={projectId}
          current={data?.googleSheet || null}
          onClose={() => setSheetModalOpen(false)}
          onConnected={async () => { setSheetModalOpen(false); setSheetsRefreshKey((k) => k + 1); await fetchData(); }}
        />
      )}

      {columnsModalOpen && (
        <SharedManageColumnsModal
          apiPath="/api/leads/columns"
          scopeLabel="Leads"
          persistAllColumns
          actor={actorEmail}
          projectId={projectId}
          current={(data?.columns || []).filter((c) => !c.system) as ManageColumn[]}
          initialHidden={data?.hiddenDefaultKeys || []}
          onClose={() => setColumnsModalOpen(false)}
          onSaved={async () => { setColumnsModalOpen(false); await fetchData(); }}
        />
      )}
    </section>
    </div>
  );
}

type PreviewColumn = {
  key: string;
  label: string;
  type: "text" | "url";
  sourceHeader: string;
  system?: boolean;
  custom?: boolean;
};

// One entry per column in the user's sheet — the user picks which to import,
// their label/type, and optionally which is the Email / Website (account link).
type LeadSheetField = { header: string; include: boolean; label: string; type: "text" | "url"; role: "email" | "website" | "none" };

function guessLeadType(h: string): "text" | "url" {
  return /linkedin|url|website|link|http/i.test(h) ? "url" : "text";
}

function LeadsConnectSheetModal({ actor, projectId, current, onClose, onConnected }: {
  actor: string;
  projectId: string;
  current: LeadGoogleSheetMeta | null;
  onClose: () => void;
  onConnected: () => Promise<void> | void;
}) {
  const [step, setStep] = useState<"url" | "tab" | "map">("url");
  const [sheetUrl, setSheetUrl] = useState(current?.sheetUrl || "");
  const [tabs, setTabs] = useState<SheetTab[] | null>(null);
  const [spreadsheetId, setSpreadsheetId] = useState<string>("");
  const [selectedTab, setSelectedTab] = useState<string>(current?.tabTitle || "");
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [serviceAccountEmail, setServiceAccountEmail] = useState<string>("");
  const [hasServiceAccount, setHasServiceAccount] = useState<boolean | null>(null);
  const [saEnvPresent, setSaEnvPresent] = useState(false);
  const [saParseError, setSaParseError] = useState("");
  const [errorReason, setErrorReason] = useState<"no-service-account" | "service-account-no-access" | "public-link-missing" | "other" | "">("");
  const [emailCopied, setEmailCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/leads/sheet-status", { cache: "no-store" });
        const json = await res.json();
        if (cancelled) return;
        setHasServiceAccount(!!json.serviceAccount);
        setServiceAccountEmail(json.serviceAccountEmail || "");
        setSaEnvPresent(!!json.serviceAccountEnvPresent);
        setSaParseError(json.serviceAccountParseError || "");
      } catch {}
    })();
    return () => { cancelled = true; };
  }, []);

  function copyServiceAccountEmail() {
    if (!serviceAccountEmail) return;
    navigator.clipboard?.writeText(serviceAccountEmail).then(() => {
      setEmailCopied(true);
      setTimeout(() => setEmailCopied(false), 1500);
    }).catch(() => {});
  }

  const [previewLoading, setPreviewLoading] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [samplePreview, setSamplePreview] = useState<Record<string, unknown>>({});
  const [fields, setFields] = useState<LeadSheetField[]>([]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState("");
  const [success, setSuccess] = useState("");

  async function loadTabs() {
    setLoadingTabs(true);
    setError("");
    setErrorHint("");
    setErrorReason("");
    setSuccess("");
    try {
      const res = await fetch("/api/leads/connect-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, sheetUrl }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to read sheet");
        if (json.hint) setErrorHint(json.hint);
        if (json.reason) setErrorReason(json.reason);
        if (json.serviceAccountEmail) setServiceAccountEmail(json.serviceAccountEmail);
        if (typeof json.hasServiceAccount === "boolean") setHasServiceAccount(json.hasServiceAccount);
        setTabs(null);
        return;
      }
      setTabs(json.tabs);
      setSpreadsheetId(json.spreadsheetId);
      setServiceAccountEmail(json.serviceAccountEmail || "");
      if (!selectedTab && json.tabs?.length) setSelectedTab(json.tabs[0].title);
      setStep("tab");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally { setLoadingTabs(false); }
  }

  async function loadPreview() {
    if (!selectedTab) return;
    setPreviewLoading(true);
    setError("");
    setErrorHint("");
    try {
      const res = await fetch("/api/leads/preview-tab", {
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
      const cat: PreviewColumn[] = json.columns || [];
      const emailHeader = cat.find((c) => c.key === "email")?.sourceHeader || hdrs.find((h) => /e-?mail/i.test(h)) || "";
      const websiteHeader = cat.find((c) => ["website", "domain", "company_website"].includes(c.key))?.sourceHeader || hdrs.find((h) => /website|domain/i.test(h)) || "";
      setHeaders(hdrs);
      setSamplePreview(json.samplePreview || {});
      setFields(hdrs.map((h) => ({
        header: h,
        include: true,
        label: h,
        type: guessLeadType(h),
        role: h === emailHeader ? "email" : h === websiteHeader ? "website" : "none",
      })));
      setStep("map");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally { setPreviewLoading(false); }
  }

  function patchField(header: string, patch: Partial<LeadSheetField>) {
    setFields((prev) => prev.map((f) => (f.header === header ? { ...f, ...patch } : f)));
  }
  function setFieldRole(header: string, role: LeadSheetField["role"]) {
    setFields((prev) => prev.map((f) => {
      if (f.header === header) return { ...f, role, include: true };
      if (role !== "none" && f.role === role) return { ...f, role: "none" };
      return f;
    }));
  }

  async function connect() {
    if (!selectedTab) return;
    setSaving(true); setError(""); setErrorHint(""); setSuccess("");
    try {
      const tabMeta = tabs?.find((t) => t.title === selectedTab);
      const included = fields.filter((f) => f.include);
      const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "field";
      const used = new Set<string>();
      const userColumns: Array<{ key: string; label: string; type: "text" | "url"; sourceHeader: string }> = [];
      const columnOverrides: Record<string, string> = {};
      for (const f of included) {
        const key = f.role === "email" ? "email" : f.role === "website" ? "website" : slug(f.label);
        let k = key; let i = 2;
        while (used.has(k)) { k = `${key}_${i++}`; }
        used.add(k);
        userColumns.push({ key: k, label: f.label.trim() || f.header, type: f.type, sourceHeader: f.header });
        columnOverrides[k] = f.header;
      }
      const res = await fetch("/api/leads/save-tab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, sheetUrl, spreadsheetId, tabTitle: selectedTab, tabSheetId: tabMeta?.sheetId, columnOverrides, userColumns }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Sync failed");
        setSaving(false);
        return;
      }
      setSuccess(`Synced ${json.uploaded ?? 0} leads from "${selectedTab}". Imported ${fields.filter((f) => f.include).length} of ${fields.length} columns.`);
      await onConnected();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center"><Link2 size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Connect Google Sheet · Leads</h2>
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
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${active ? "bg-[#6800FF] text-white" : reached ? "bg-[#f0e6ff] text-[#6800FF]" : "bg-slate-200 text-slate-500"}`}>{idx + 1}</span>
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
                    className="flex-1 px-3 py-2 text-[12.5px] font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
                  />
                  <button onClick={loadTabs} disabled={loadingTabs || !sheetUrl.trim()} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors disabled:opacity-50">
                    {loadingTabs ? <Loader2 size={12} className="animate-spin" /> : null} Load tabs
                  </button>
                </div>
              </div>
              {hasServiceAccount === false && saEnvPresent && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-3 text-[11.5px] text-rose-900 leading-relaxed">
                  <p className="font-bold mb-1.5 flex items-center gap-1.5"><AlertTriangle size={12} /> Service account env var present, but couldn&apos;t be parsed</p>
                  <p>The <code className="font-mono bg-rose-100 px-1 rounded">GOOGLE_SERVICE_ACCOUNT_JSON</code> variable is set, but the server couldn&apos;t read it as a valid JSON keyfile.</p>
                  {saParseError && (
                    <p className="mt-1.5"><b>Parse error:</b> <code className="font-mono bg-white border border-rose-200 px-1 py-0.5 rounded">{saParseError}</code></p>
                  )}
                  <p className="mt-2"><b>Common causes</b></p>
                  <ul className="mt-1 space-y-1 list-disc pl-4">
                    <li>The JSON was pasted across multiple lines without single-quoting. Wrap the whole value in <b>single quotes</b> in <code className="font-mono">.env.local</code>:
                      <pre className="mt-1 px-2 py-1.5 rounded bg-white border border-rose-200 text-[10.5px] font-mono whitespace-pre-wrap break-all">{"GOOGLE_SERVICE_ACCOUNT_JSON='{\"type\":\"service_account\",\"client_email\":…}'"}</pre>
                    </li>
                    <li>Or base64-encode the JSON file and paste that single line: <code className="font-mono bg-rose-100 px-1 rounded">base64 -i key.json | pbcopy</code></li>
                    <li>Make sure to <b>restart the dev server</b> after changing <code className="font-mono">.env.local</code> — Next.js loads env vars at boot.</li>
                  </ul>
                </div>
              )}
              {hasServiceAccount === false && !saEnvPresent && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-[11.5px] text-amber-900 leading-relaxed">
                  <p className="font-bold text-amber-900 mb-1.5 flex items-center gap-1.5"><AlertTriangle size={12} /> Restricted-sheet support not configured</p>
                  <p>This server only has a public API key set. <b>Restricted</b> sheets (anyone at @thyleads.com with the link) won&apos;t open — you&apos;ll get a 403.</p>
                  <p className="mt-2"><b className="text-amber-900">Two options:</b></p>
                  <ul className="mt-1 space-y-1 list-disc pl-4">
                    <li>Set the sheet to <b>Anyone with the link can view</b> (fastest, public).</li>
                    <li>Or add a Google service account: paste the JSON keyfile into <code className="font-mono bg-amber-100 px-1 rounded">GOOGLE_SERVICE_ACCOUNT_JSON</code> in <code className="font-mono">.env.local</code> (single-quoted, single line), then restart the dev server.</li>
                  </ul>
                </div>
              )}
              {hasServiceAccount === true && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-3 text-[11.5px] text-emerald-900 leading-relaxed">
                  <p className="font-bold text-emerald-900 mb-1.5 flex items-center gap-1.5"><CheckCircle2 size={12} /> Restricted-sheet support is on</p>
                  <p>Two ways to share the sheet:</p>
                  <ul className="mt-1.5 space-y-1.5 list-disc pl-4">
                    <li><b>Anyone at @thyleads.com with the link</b> (recommended for confidential sheets).</li>
                    <li><b>Anyone with the link</b> (public, simplest).</li>
                  </ul>
                  {serviceAccountEmail && (
                    <p className="mt-2 flex items-center gap-2 flex-wrap">
                      Or share the sheet as <b>Viewer</b> directly with the service account:
                      <code className="font-mono bg-white border border-emerald-300 px-1.5 py-0.5 rounded text-emerald-900">{serviceAccountEmail}</code>
                      <button
                        type="button"
                        onClick={copyServiceAccountEmail}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100 text-[10.5px] font-semibold"
                      >
                        {emailCopied ? <Check size={10} /> : <Save size={10} />}
                        {emailCopied ? "Copied" : "Copy"}
                      </button>
                    </p>
                  )}
                </div>
              )}
              {hasServiceAccount === null && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-[11.5px] text-slate-600 leading-relaxed">
                  Checking the server&apos;s Sheets configuration…
                </div>
              )}
            </>
          )}

          {step === "tab" && tabs && (
            <>
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pick a tab</label>
                <p className="text-[11px] text-slate-500 mt-0.5 mb-2">{tabs.length} {tabs.length === 1 ? "tab" : "tabs"} found in this sheet.</p>
                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {tabs.map((t) => (
                    <button key={t.title} onClick={() => setSelectedTab(t.title)} className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 ${selectedTab === t.title ? "border-[#6800FF] bg-[#f0e6ff]" : "border-slate-200 hover:bg-slate-50"}`}>
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${selectedTab === t.title ? "border-[#6800FF] bg-[#6800FF]" : "border-slate-300"}`} />
                        <span className="text-[13px] font-semibold text-slate-900 truncate">{t.title}</span>
                      </span>
                      <span className="text-[10px] text-slate-500 tabular-nums shrink-0">{t.rowCount} rows · {t.columnCount} cols</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === "map" && (
            <>
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-[11.5px] text-slate-600 leading-relaxed">
                <p className="font-semibold text-slate-800 mb-1">Choose which columns to import</p>
                <p>These are <b>your sheet&apos;s own columns</b> — tick the ones you want and rename them if you like. Mark the <b>Email</b> column (used for outreach) and the <b>Website</b> column (links each lead to its account).</p>
              </div>
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{fields.filter((f) => f.include).length} of {fields.length} columns selected</span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setFields((prev) => prev.map((f) => ({ ...f, include: true })))} className="text-[10.5px] font-semibold text-[#6800FF] hover:underline">Select all</button>
                  <button onClick={() => setFields((prev) => prev.map((f) => (f.role !== "none" ? f : { ...f, include: false })))} className="text-[10.5px] font-semibold text-slate-500 hover:underline">Clear</button>
                </div>
              </div>
              <div className="space-y-1.5">
                {fields.map((f) => {
                  const sample = String(samplePreview[f.header] ?? "");
                  return (
                    <div key={f.header} className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors ${f.include ? (f.role !== "none" ? "border-[#6800FF]/50 bg-violet-50/40" : "border-slate-200 bg-white") : "border-slate-200 bg-slate-50/60 opacity-60"}`}>
                      <button type="button" onClick={() => patchField(f.header, { include: !f.include })} className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${f.include ? "bg-[#6800FF] border-[#6800FF]" : "border-slate-300 bg-white"}`} aria-label={f.include ? "Exclude column" : "Include column"}>
                        {f.include && <Check size={10} className="text-white" strokeWidth={3} />}
                      </button>
                      <div className="min-w-0 w-[30%]">
                        <p className="text-[12.5px] font-semibold text-slate-800 truncate" title={f.header}>{f.header}</p>
                        {sample && <p className="text-[10px] text-slate-400 truncate" title={sample}>e.g. {sample}</p>}
                      </div>
                      <input value={f.label} onChange={(e) => patchField(f.header, { label: e.target.value })} disabled={!f.include} placeholder="Field label" className="flex-1 min-w-0 px-2.5 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] disabled:bg-slate-100 disabled:text-slate-400" />
                      <select value={f.type} onChange={(e) => patchField(f.header, { type: e.target.value as LeadSheetField["type"] })} disabled={!f.include} className="px-2 py-1.5 text-[11.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] disabled:bg-slate-100 shrink-0">
                        <option value="text">Text</option>
                        <option value="url">URL</option>
                      </select>
                      <select value={f.role} onChange={(e) => setFieldRole(f.header, e.target.value as LeadSheetField["role"])} className={`px-2 py-1.5 text-[11.5px] font-semibold rounded-lg border focus:outline-none focus:border-[#6800FF] shrink-0 ${f.role !== "none" ? "border-[#6800FF] text-[#6800FF] bg-violet-50" : "border-slate-200 bg-white text-slate-500"}`}>
                        <option value="none">Field</option>
                        <option value="email">Email ✉</option>
                        <option value="website">Website</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {error && (
            <div className="text-[12px] px-3.5 py-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800">
              <p className="font-semibold flex items-start gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}</p>
              {errorHint && <p className="text-[11.5px] text-rose-700/90 mt-1.5 leading-relaxed">{errorHint}</p>}
              {errorReason === "no-service-account" && (
                <div className="mt-2.5 px-3 py-2 rounded-md bg-white border border-rose-200 text-rose-900 leading-relaxed">
                  <p className="font-semibold text-[11.5px] mb-1">Quick fix</p>
                  <ol className="text-[11.5px] list-decimal pl-4 space-y-0.5">
                    <li>Open the sheet → <b>Share</b> → <b>General access</b> → set to <b>&ldquo;Anyone with the link can view&rdquo;</b>.</li>
                    <li>Click <b>Load tabs</b> again.</li>
                  </ol>
                  <p className="text-[11px] text-rose-700/80 mt-1.5">Want to keep sheets restricted? Add a Google service account to the server.</p>
                </div>
              )}
              {errorReason === "service-account-no-access" && serviceAccountEmail && (
                <div className="mt-2.5 px-3 py-2 rounded-md bg-white border border-rose-200 text-rose-900 leading-relaxed">
                  <p className="font-semibold text-[11.5px] mb-1">Quick fix</p>
                  <ol className="text-[11.5px] list-decimal pl-4 space-y-0.5">
                    <li>Open the sheet → <b>Share</b>.</li>
                    <li>Either: <b>General access</b> → <b>Anyone at thyleads.com with the link</b>.</li>
                    <li>Or: add <code className="font-mono bg-rose-50 px-1 rounded">{serviceAccountEmail}</code> as a <b>Viewer</b>.</li>
                    <li>Click <b>Load tabs</b> again.</li>
                  </ol>
                  <button
                    type="button"
                    onClick={copyServiceAccountEmail}
                    className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white text-rose-800 hover:bg-rose-50 text-[10.5px] font-semibold"
                  >
                    {emailCopied ? <Check size={10} /> : <Save size={10} />}
                    {emailCopied ? "Copied" : "Copy service account email"}
                  </button>
                </div>
              )}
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
              <button onClick={loadTabs} disabled={loadingTabs || !sheetUrl.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
                {loadingTabs ? <Loader2 size={12} className="animate-spin" /> : null} Continue →
              </button>
            )}
            {step === "tab" && (
              <button onClick={loadPreview} disabled={previewLoading || !selectedTab} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
                {previewLoading ? <Loader2 size={12} className="animate-spin" /> : null} Continue →
              </button>
            )}
            {step === "map" && (
              <button onClick={connect} disabled={saving || !selectedTab} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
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

function LeadsColumnsModal({ actor, projectId, current, initialHidden, onClose, onSaved }: {
  actor: string;
  projectId: string;
  current: LeadColumn[];
  initialHidden: string[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const initialCustom = current.filter((c) => c.custom);
  const [selected, setSelected] = useState<LeadColumn[]>(initialCustom);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initialHidden));
  const [customLabel, setCustomLabel] = useState("");
  const [customType, setCustomType] = useState<"text" | "url">("text");
  const [customNeedles, setCustomNeedles] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const defaults = current.filter((c) => !c.custom);
  const enabledKeys = new Set(selected.map((c) => c.key));
  const visibleDefaultCount = defaults.length - hidden.size;

  function removeColumn(key: string) {
    setSelected((prev) => prev.filter((c) => c.key !== key));
  }

  function toggleDefault(key: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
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
      const res = await fetch("/api/leads/columns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, columns: selected, hiddenDefaultKeys: Array.from(hidden) }),
      });
      const json = await res.json();
      if (!res.ok) { setErr(json.error || "Failed to save columns"); return; }
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center"><Settings2 size={15} /></span>
            <div>
              <h2 className="text-[14px] font-bold text-slate-900">Manage columns · Leads</h2>
              <p className="text-[11px] text-slate-500">Toggle default columns on/off, plus add your own custom fields.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"><X size={15} /></button>
        </div>
        <div className="px-5 py-4 space-y-5 max-h-[65vh] overflow-y-auto">
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Default columns ({visibleDefaultCount}/{defaults.length} visible)</p>
              {hidden.size > 0 && (
                <button onClick={() => setHidden(new Set())} className="text-[10.5px] font-semibold text-[#6800FF] hover:underline">Show all</button>
              )}
            </div>
            <p className="text-[10.5px] text-slate-500 mb-2">Click a column to hide it from the Leads table. Hidden defaults are not deleted — they&apos;ll skip auto-detect and won&apos;t show in the table, but you can re-enable them anytime.</p>
            <div className="grid grid-cols-3 gap-1.5">
              {defaults.map((c) => {
                const isHidden = hidden.has(c.key);
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => toggleDefault(c.key)}
                    title={isHidden ? `Click to show "${c.label}"` : `Click to hide "${c.label}"`}
                    className={`px-2.5 py-1.5 rounded-lg border text-[12px] truncate text-left transition-colors flex items-center gap-1.5 ${
                      isHidden
                        ? "bg-white border-slate-200 text-slate-400 line-through hover:border-slate-300"
                        : "bg-[#f0e6ff] border-[#6800FF]/30 text-[#6800FF] hover:bg-[#e6d5ff]"
                    }`}
                  >
                    <span className={`shrink-0 w-3.5 h-3.5 rounded border flex items-center justify-center ${isHidden ? "border-slate-300 bg-white" : "border-[#6800FF] bg-[#6800FF] text-white"}`}>
                      {!isHidden && <Check size={9} strokeWidth={3} />}
                    </span>
                    <span className="truncate">{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Custom columns ({selected.length})</p>
            </div>
            {selected.length === 0 ? (
              <p className="text-[11.5px] text-slate-400 italic">No custom columns yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {selected.map((c) => (
                  <li key={c.key} className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-slate-800 truncate">{c.label}</p>
                      <p className="text-[10.5px] text-slate-500 truncate">{c.type} · matches: {(c.needles || []).join(", ") || c.label.toLowerCase()}</p>
                    </div>
                    <button onClick={() => removeColumn(c.key)} className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-slate-200 pt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Add a custom column</p>
            <div className="grid grid-cols-[1fr_120px] gap-2 mb-2">
              <input
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="Column label (e.g. Phone)"
                className="px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
              <select
                value={customType}
                onChange={(e) => setCustomType(e.target.value as "text" | "url")}
                className="px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]"
              >
                <option value="text">Text</option>
                <option value="url">URL</option>
              </select>
            </div>
            <input
              value={customNeedles}
              onChange={(e) => setCustomNeedles(e.target.value)}
              placeholder="Header aliases, comma separated (e.g. phone, mobile, contact number)"
              className="w-full px-3 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10 mb-2"
            />
            <button onClick={addCustom} disabled={!customLabel.trim()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50">
              <Plus size={12} /> Add column
            </button>
          </div>
          {err && <div className="text-[12px] px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700">{err}</div>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors">Cancel</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg transition-colors">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save & re-sync
          </button>
        </div>
      </div>
    </div>
  );
}

type LeadCampaignLite = { smartleadCampaignId?: number | null; name?: string; status?: string };

function LeadsCampaignModal({ actor, projectId, emails, creating, onCreateNew, onClose, onDone }: {
  actor: string;
  projectId: string;
  emails: string[];
  creating?: boolean;
  onCreateNew?: () => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [campaigns, setCampaigns] = useState<LeadCampaignLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<number | null>(null);
  const [pushing, setPushing] = useState(false);
  const [result, setResult] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/client-campaigns?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const j = await res.json();
        const list: LeadCampaignLite[] = (Array.isArray(j.campaigns) ? j.campaigns : []).filter((c: LeadCampaignLite) => c.smartleadCampaignId);
        setCampaigns(list);
      } catch { /* noop */ } finally { setLoading(false); }
    })();
  }, [projectId]);

  const push = async () => {
    if (!picked || pushing || emails.length === 0) return;
    setPushing(true); setResult("");
    try {
      const res = await fetch("/api/accounts/add-to-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, projectId, smartleadCampaignId: picked, campaignName: campaigns.find((c) => c.smartleadCampaignId === picked)?.name || "", emails }),
      });
      const data = await res.json();
      if (!res.ok) { setResult(data.error || "Push failed"); return; }
      setResult(`Pushed ${data.pushed ?? emails.length} lead${(data.pushed ?? emails.length) === 1 ? "" : "s"} to the campaign.`);
      setTimeout(onDone, 900);
    } catch (e) { setResult(e instanceof Error ? e.message : "Network error"); }
    finally { setPushing(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900 inline-flex items-center gap-1.5"><Zap size={15} className="text-[#6800FF]" /> Add to Campaign</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Pushing {emails.length} verified lead{emails.length === 1 ? "" : "s"} to a campaign.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-2">
          {onCreateNew && (
            <button onClick={onCreateNew} disabled={creating} className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-[#6800FF]/50 text-[#6800FF] hover:bg-violet-50 text-[12.5px] font-semibold disabled:opacity-50">
              {creating ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Create a new campaign from these leads
            </button>
          )}
          {loading ? (
            <p className="text-[12px] text-slate-400 py-3 text-center">Loading campaigns…</p>
          ) : campaigns.length === 0 ? (
            <p className="text-[12px] text-slate-400 py-3 text-center">No launched campaigns yet — use “Create a new campaign” above.</p>
          ) : (
            <div className="space-y-1 max-h-[300px] overflow-y-auto">
              {campaigns.map((c) => (
                <button key={c.smartleadCampaignId} onClick={() => setPicked(c.smartleadCampaignId ?? null)} className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left ${picked === c.smartleadCampaignId ? "border-[#6800FF] bg-violet-50/50" : "border-slate-200 hover:border-slate-300"}`}>
                  <span className="text-[13px] font-semibold text-slate-800 truncate">{c.name || "Untitled campaign"}</span>
                  {picked === c.smartleadCampaignId && <Check size={14} className="text-[#6800FF] shrink-0" />}
                </button>
              ))}
            </div>
          )}
          {result && <p className="text-[12px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">{result}</p>}
        </div>
        <div className="px-5 py-3 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button onClick={push} disabled={!picked || pushing || emails.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50">{pushing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />} Push to Campaign</button>
        </div>
      </div>
    </div>
  );
}
