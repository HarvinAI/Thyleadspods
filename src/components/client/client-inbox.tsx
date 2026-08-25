"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Loader2, Mail, MailOpen, RefreshCw, ChevronDown, ChevronRight, Megaphone, Check, Inbox, FileText, Send, Star, Clock, Bell, CalendarClock, Archive, MailQuestion, ArrowUpDown, Filter } from "lucide-react";
import { type ReplyAttachment } from "@/components/inbox/rich-reply-composer";
import { InboxConversation } from "@/components/inbox/inbox-conversation";

type FolderCounts = { inbox: number; unread: number; drafts: number; sent: number; important: number; snoozed: number; reminders: number; scheduled: number; archived: number; untracked: number };
type FolderKey = "inbox" | "unread" | "drafts" | "sent" | "important" | "snoozed" | "reminders" | "scheduled" | "archived" | "untracked";
type FolderIcon = React.ComponentType<{ size?: number; className?: string }>;
const FOR_ME_FOLDERS: { key: FolderKey; label: string; Icon: FolderIcon }[] = [
  { key: "inbox", label: "Inbox", Icon: Inbox },
  { key: "unread", label: "Unread Replies", Icon: MailOpen },
  { key: "drafts", label: "Drafts by Agent", Icon: FileText },
  { key: "sent", label: "Sent", Icon: Send },
  { key: "important", label: "Important", Icon: Star },
  { key: "snoozed", label: "Snoozed", Icon: Clock },
  { key: "reminders", label: "Reminders", Icon: Bell },
  { key: "scheduled", label: "Scheduled", Icon: CalendarClock },
  { key: "archived", label: "Archived", Icon: Archive },
  { key: "untracked", label: "Untracked Replies", Icon: MailQuestion },
];

type CampaignFacet = { id: number; name: string; count: number };
type LeadCategory = { id: number; name: string; description: string };

type CampaignRow = {
  campaign_id: number;
  name: string;
  status: string;
};

type InboxThreadRow = {
  threadKey: string;
  leadId: number;
  campaignId: number;
  campaignName: string;
  leadFirstName: string;
  leadLastName: string;
  leadEmail: string;
  leadCompany: string;
  leadTitle: string;
  category: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyPreview: string;
  lastReplySubject: string;
  locallyReadAt: string | null;
  campaignStatus?: string;
  leadPhone?: string;
  leadStatus?: string;
  starred?: boolean;
  archivedAt?: string | null;
  assignedTo?: string;
};

type InboxMessageRow = {
  messageId?: string;
  type: string;
  subject?: string;
  body?: string;
  fromEmail?: string;
  toEmail?: string;
  time?: string | null;
  createdAt?: string | null;
  manualReply?: boolean;
  sentBy?: string;
};

function fmtMessageTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function isReplyType(t: string | undefined): boolean {
  if (!t) return false;
  const u = t.toString().toUpperCase();
  return u === "REPLY" || u === "RECEIVED" || u === "INBOUND" || u.includes("REPLY");
}

function prettyName(first?: string, last?: string, email?: string): string {
  const full = `${first || ""} ${last || ""}`.trim();
  if (full) return full;
  const local = (email || "").split("@")[0] || "";
  const parts = local.split(/[._\-+]+/).filter((p) => p && /^[a-zA-Z]/.test(p));
  if (parts.length > 0) {
    return parts
      .filter((p) => !/^\d+$/.test(p))
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ") || (email || "Unknown");
  }
  return email || "Unknown";
}

function fmtThreadTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diffDays < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function categoryStyle(cat: string): { bg: string; text: string; border: string } {
  const c = (cat || "").toLowerCase();
  if (/not.*interest|not.*relevant|wrong.*person|do.*not.*contact|bounce|sender.*originat|dnc|unsub|reject|invalid|negative|block/.test(c))
                                                        return { bg: "bg-rose-50",    text: "text-rose-700",    border: "border-rose-200" };
  if (c.includes("out of office") || c.includes("ooo")) return { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200" };
  if (c === "interested" || c.includes("interest"))    return { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" };
  if (c.includes("meeting") || c.includes("follow"))    return { bg: "bg-[#FEF3EE]",  text: "text-[#832F13]",  border: "border-[#FBBA93]" };
  if (c.includes("info"))                               return { bg: "bg-sky-50",     text: "text-sky-700",     border: "border-sky-200" };
  return { bg: "bg-slate-100", text: "text-slate-600", border: "border-slate-200" };
}

function statusDotCls(s: string): string {
  const v = (s || "").toLowerCase();
  if (v === "active") return "bg-emerald-500";
  if (v === "paused") return "bg-amber-500";
  if (v === "completed") return "bg-slate-500";
  return "bg-slate-300";
}

type Member = { name: string; email: string; role?: string };

type PortalInboxPayload = {
  threads?: InboxThreadRow[];
  total?: number;
  unreadCount?: number;
  campaigns?: CampaignFacet[];
  availableCategories?: LeadCategory[];
  categories?: Array<{ key: string; count: number }>;
  folderCounts?: FolderCounts | null;
};
const PORTAL_INBOX_CACHE = new Map<string, PortalInboxPayload>();
const PORTAL_THREAD_MSG_CACHE = new Map<string, InboxMessageRow[]>();
function portalInboxKey(projectId: string, campaign: "all" | number, folder: string, q: string, categories: string[]): string {
  return `${projectId}|${campaign}|${folder}|${q}|${categories.slice().sort().join(",")}`;
}

export default function ClientInbox({ projectId, actorEmail, readOnly = false, headerLeft }: { projectId: string; actorEmail?: string; readOnly?: boolean; headerLeft?: React.ReactNode }) {
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => {
    if (!actorEmail) return;
    void (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok && Array.isArray(json.users)) setMembers(json.users.map((u: Member) => ({ name: u.name, email: u.email, role: u.role })));
      } catch { setMembers([]); }
    })();
  }, [actorEmail]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [configured, setConfigured] = useState(false);
  const [campaignsLoading, setCampaignsLoading] = useState(true);
  const [campaignsError, setCampaignsError] = useState("");

  const [campaignFilter, setCampaignFilter] = useState<"all" | number>("all");
  const [folder, setFolder] = useState<FolderKey>("inbox");
  const [folderCounts, setFolderCounts] = useState<FolderCounts | null>(null);
  const [viewsOpen, setViewsOpen] = useState(true);
  const [viewSortAsc, setViewSortAsc] = useState(true);
  const [categoryFilters, setCategoryFilters] = useState<Set<string>>(new Set());
  const [serverCategories, setServerCategories] = useState<Array<{ key: string; count: number }>>([]);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [threads, setThreads] = useState<InboxThreadRow[]>(() => PORTAL_INBOX_CACHE.get(portalInboxKey(projectId, "all", "inbox", "", []))?.threads ?? []);
  const [threadsLoading, setThreadsLoading] = useState<boolean>(() => !PORTAL_INBOX_CACHE.has(portalInboxKey(projectId, "all", "inbox", "", [])));
  const [threadsError, setThreadsError] = useState("");
  const [threadsTotal, setThreadsTotal] = useState(0);
  const [threadsUnread, setThreadsUnread] = useState(0);
  const [threadsCampaignFacet, setThreadsCampaignFacet] = useState<CampaignFacet[]>([]);
  const [availableCategories, setAvailableCategories] = useState<LeadCategory[]>([]);

  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const selectedThreadKeyRef = useRef<string | null>(null);
  selectedThreadKeyRef.current = selectedThreadKey;
  const [threadMessages, setThreadMessages] = useState<InboxMessageRow[]>([]);
  const [threadMessagesLoading, setThreadMessagesLoading] = useState(false);

  const [campaignsSectionOpen, setCampaignsSectionOpen] = useState(true);

  const [refreshTick, setRefreshTick] = useState(0);
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set());
  const [newCount, setNewCount] = useState(0);
  const prevReplyRef = useRef<Map<string, string> | null>(null);
  const filterSigRef = useRef<string>("");
  const lastFetchRef = useRef<number>(0);

  const applyPayload = useCallback((json: PortalInboxPayload) => {
    setThreads(json.threads || []);
    setThreadsTotal(json.total || 0);
    setThreadsUnread(json.unreadCount || 0);
    setThreadsCampaignFacet(json.campaigns || []);
    setAvailableCategories(json.availableCategories || []);
    setServerCategories(json.categories || []);
    setFolderCounts(json.folderCounts || null);
  }, []);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      setCampaignsLoading(true);
      setCampaignsError("");
      try {
        const res = await fetch(`/api/portal/smartlead?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok && res.status !== 503) setCampaignsError(data.error || "Failed to load campaigns");
        setCampaigns(data.campaigns || []);
        setConfigured(!!data.configured);
      } catch (e) {
        if (!cancelled) setCampaignsError(e instanceof Error ? e.message : "Network error");
      } finally {
        if (!cancelled) setCampaignsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, refreshTick]);

  const loadThreads = useCallback(async (opts?: { silent?: boolean }) => {
    if (!projectId) return;
    const q = appliedSearch.trim();
    const cats = Array.from(categoryFilters);
    const key = portalInboxKey(projectId, campaignFilter, folder, q, cats);
    const cached = PORTAL_INBOX_CACHE.get(key);
    if (cached) applyPayload(cached);
    if (!cached && !opts?.silent) setThreadsLoading(true);
    setThreadsError("");
    try {
      const qs = new URLSearchParams({ projectId });
      if (campaignFilter !== "all") qs.set("campaign", String(campaignFilter));
      if (q) qs.set("q", q);
      qs.set("folder", folder);
      // Sender-originated bounces, do-not-contacts and rejections are left out of the
      // list by default; naming one here is how they are reached.
      if (cats.length > 0) qs.set("category", cats.join(","));
      qs.set("limit", "150");
      const res = await fetch(`/api/portal/inbox?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { if (!cached) setThreadsError(json.error || "Failed to load replies"); return; }
      PORTAL_INBOX_CACHE.set(key, json);
      lastFetchRef.current = Date.now();
      applyPayload(json);
    } catch (e) {
      if (!cached) setThreadsError(e instanceof Error ? e.message : "Network error");
    } finally {
      setThreadsLoading(false);
    }
  }, [projectId, campaignFilter, appliedSearch, folder, categoryFilters, applyPayload]);

  useEffect(() => { void loadThreads(); }, [loadThreads, refreshTick]);

  useEffect(() => {
    const t = setTimeout(() => setAppliedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!projectId) return;
    const t = setInterval(() => { if (!document.hidden) void loadThreads({ silent: true }); }, 30_000);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastFetchRef.current < 15_000) return;
      void loadThreads({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [projectId, loadThreads]);

  useEffect(() => {
    const next = new Map<string, string>();
    for (const t of threads) if (t.lastReplyAt) next.set(t.threadKey, t.lastReplyAt);
    const sig = `${projectId}|${campaignFilter}|${Array.from(categoryFilters).sort().join(",")}|${folder}|${search}`;
    if (filterSigRef.current !== sig || prevReplyRef.current === null) {
      filterSigRef.current = sig;
      prevReplyRef.current = next;
      return;
    }
    const prev = prevReplyRef.current;
    const changed: string[] = [];
    for (const [k, v] of next) {
      const old = prev.get(k);
      if (old === undefined || (v && old && new Date(v).getTime() > new Date(old).getTime())) changed.push(k);
    }
    prevReplyRef.current = next;
    if (changed.length === 0) return;
    setNewCount((c) => c + changed.length);
    setFlashKeys((cur) => {
      const n = new Set(cur);
      for (const k of changed) n.add(k);
      return n;
    });
    const timer = setTimeout(() => {
      setFlashKeys((cur) => {
        const n = new Set(cur);
        for (const k of changed) n.delete(k);
        return n;
      });
    }, 2600);
    return () => clearTimeout(timer);
  }, [threads, projectId, campaignFilter, categoryFilters, folder, search]);

  const loadThreadMessages = useCallback(async (key: string) => {
    setSelectedThreadKey(key);
    const cachedMsgs = PORTAL_THREAD_MSG_CACHE.get(key);
    setThreadMessages(cachedMsgs ?? []);
    setThreadMessagesLoading(!cachedMsgs);
    try {
      const [leadIdStr, campaignIdStr] = key.split(":");
      const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) return;
      PORTAL_THREAD_MSG_CACHE.set(key, json.messages || []);
      if (selectedThreadKeyRef.current === key) setThreadMessages(json.messages || []);
      const target = threads.find((t) => t.threadKey === key);
      if (target && !target.locallyReadAt) {
        void fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId, action: "mark-read" }),
        }).then(() => {
          const stamp = new Date().toISOString();
          setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, locallyReadAt: stamp } : t));
          setThreadsUnread((u) => Math.max(0, u - 1));
        }).catch(() => {});
      }
    } finally {
      if (selectedThreadKeyRef.current === key) setThreadMessagesLoading(false);
    }
  }, [projectId, threads]);

  const setThreadCategory = useCallback(async (key: string, categoryId: number, categoryName: string) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const prevCat = threads.find((t) => t.threadKey === key)?.category ?? "";
    setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: categoryName } : t));
    try {
      const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, actor: actorEmail, action: "set-category", categoryId, categoryName }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to update category");
    } catch (e) {
      setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: prevCat } : t));
      throw e;
    }
  }, [projectId, threads, actorEmail]);

  const clearThreadCategory = useCallback(async (key: string) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const prevCat = threads.find((t) => t.threadKey === key)?.category ?? "";
    setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: "" } : t));
    try {
      const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, actor: actorEmail, action: "clear-category" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to remove category");
    } catch (e) {
      setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: prevCat } : t));
      throw e;
    }
  }, [projectId, threads, actorEmail]);

  const [syncing, setSyncing] = useState(false);

  const runSync = useCallback(async () => {
    if (!projectId || syncing) return;
    setSyncing(true);
    try {
      const res = await fetch(`/api/portal/inbox/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!res.ok) { setSyncing(false); return; }
      // Poll the global sync state; refetch threads as emails land, stop when done.
      const started = Date.now();
      const poll = async () => {
        let stillSyncing = false;
        try {
          const s = await fetch(`/api/portal/inbox/sync`, { cache: "no-store" });
          const j = await s.json().catch(() => ({}));
          stillSyncing = !!j?.sync?.syncingAt;
        } catch { /* ignore */ }
        setRefreshTick((t) => t + 1);
        if (stillSyncing && Date.now() - started < 5 * 60_000) {
          setTimeout(poll, 6000);
        } else {
          setSyncing(false);
        }
      };
      setTimeout(poll, 4000);
    } catch {
      setSyncing(false);
    }
  }, [projectId, syncing]);

  const postThread = useCallback(async (key: string, payload: Record<string, unknown>) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, actor: actorEmail, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || "Request failed");
    return json;
  }, [projectId, actorEmail]);

  const replyToThread = useCallback(async (key: string, replyBody: string, to: string, cc: string, bcc: string, attachments: ReplyAttachment[], messageId?: string) => {
    const json = await postThread(key, { action: "reply", body: replyBody, isHtml: true, to, cc, bcc, attachments, replyToMessageId: messageId || "" });
    if (Array.isArray(json.messages)) setThreadMessages(json.messages);
  }, [postThread]);

  const forwardThread = useCallback(async (key: string, htmlBody: string, to: string, cc: string, bcc: string) => {
    const subj = threadMessages.find((m) => m.subject)?.subject || "";
    await postThread(key, { action: "forward", to, cc, bcc, subject: subj ? `Fwd: ${subj.replace(/^(re:|fwd:)\s*/i, "")}` : "Fwd: conversation", body: htmlBody });
  }, [postThread, threadMessages]);

  const generateReply = useCallback(async (key: string) => {
    const json = await postThread(key, { action: "generate-reply" });
    return String(json.html || "");
  }, [postThread]);

  const scheduleThread = useCallback(async (key: string, htmlBody: string, whenISO: string, timezone: string, cc: string, bcc: string, attachments: ReplyAttachment[], messageId?: string) => {
    await postThread(key, { action: "schedule-send", body: htmlBody, whenISO, timezone, cc, bcc, attachments, replyToMessageId: messageId || "" });
    setRefreshTick((t) => t + 1);
  }, [postThread]);

  const toggleStarThread = useCallback(async (key: string, next: boolean) => {
    setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, starred: next } : t));
    await postThread(key, { action: "toggle-star", starred: next }).catch(() => {});
  }, [postThread]);

  const toggleArchiveThread = useCallback(async (key: string, next: boolean) => {
    setThreads((prev) => prev.filter((t) => t.threadKey !== key));
    if (selectedThreadKey === key) { setSelectedThreadKey(null); setThreadMessages([]); }
    await postThread(key, { action: "toggle-archive", archived: next }).catch(() => {});
    setRefreshTick((t) => t + 1);
  }, [postThread, selectedThreadKey]);

  const threadCountByCampaignId = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of threadsCampaignFacet) m.set(c.id, c.count);
    return m;
  }, [threadsCampaignFacet]);

  // Counted across the whole mailbox by the server rather than over the page in hand:
  // the hidden categories are not in the default page at all, so a facet built from it
  // could never offer the very views that reach them.
  const categoryFacet = useMemo(
    () => (serverCategories.length > 0 ? serverCategories : []),
    [serverCategories],
  );

  // The server already returned exactly the categories asked for, so there is nothing
  // left to filter here — narrowing again would only hide threads on later pages.
  const visibleThreads = threads;

  const selectedThread = useMemo(
    () => threads.find((t) => t.threadKey === selectedThreadKey) || null,
    [threads, selectedThreadKey],
  );

  if (campaignsLoading) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-center py-20 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin mr-2" /> Loading inbox…
        </div>
      </section>
    );
  }
  if (campaignsError) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-6 text-sm text-amber-700 bg-amber-50">{campaignsError}</div>
      </section>
    );
  }
  if (!configured) {
    return (
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-8 text-sm text-slate-500 leading-relaxed">
          No campaigns linked to this client yet. Pick campaigns from the &ldquo;Campaign Details&rdquo; tab to populate the inbox.
        </div>
      </section>
    );
  }

  return (
    <section className="h-full flex flex-col bg-white overflow-hidden">
      <header className="bg-white border-b border-slate-200 px-5 py-2.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          {headerLeft && <div className="flex items-center gap-2.5 pr-2.5 mr-0.5 border-r border-slate-200">{headerLeft}</div>}
          <div className="w-8 h-8 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center">
            <Inbox size={15} />
          </div>
          <div>
            <h2 className="text-[14px] font-bold text-slate-900">Inbox</h2>
            <p className="text-[11px] text-slate-500">
              {threadsTotal.toLocaleString()} threads · {threadsUnread.toLocaleString()} unread
            </p>
          </div>
          {newCount > 0 && (
            <button
              onClick={() => { setNewCount(0); void loadThreads(); }}
              title="Jump to newest — clear new-reply counter"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100 transition-colors animate-pulse"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {newCount} new
            </button>
          )}
        </div>
        <button
          onClick={runSync}
          disabled={syncing}
          title="Sync all replies"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg transition-colors disabled:opacity-60 shadow-sm"
        >
          <RefreshCw size={13} className={syncing ? "animate-spin" : ""} /> {syncing ? "Syncing all emails…" : "Sync emails"}
        </button>
      </header>

      <div className="flex-1 flex min-h-0">
        <aside className="w-56 shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
          <div className="p-3 space-y-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 px-2">For me</p>
              <div className="space-y-0.5">
                {FOR_ME_FOLDERS.map(({ key, label, Icon }) => {
                  const active = folder === key;
                  const count = folderCounts?.[key] ?? (key === "inbox" ? threadsTotal : key === "unread" ? threadsUnread : 0);
                  return (
                    <button
                      key={key}
                      onClick={() => setFolder(key)}
                      className={`w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center justify-between gap-2 transition-colors ${
                        active ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon size={15} className={active ? "text-[#C94C1E] shrink-0" : "text-slate-400 shrink-0"} />
                        <span className="truncate">{label}</span>
                      </span>
                      {count > 0 && <span className={`text-[11px] tabular-nums shrink-0 ${active ? "text-[#C94C1E]" : "text-slate-400"}`}>{count}</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setViewsOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600"
                >
                  {viewsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Views
                  {categoryFilters.size > 0 && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#C94C1E] text-white text-[9px] tabular-nums">{categoryFilters.size}</span>
                  )}
                </button>
                <div className="flex items-center gap-2">
                  {categoryFilters.size > 0 && (
                    <button onClick={() => setCategoryFilters(new Set())} className="text-[10px] font-semibold text-slate-400 hover:text-red-600">Clear</button>
                  )}
                  <button onClick={() => setViewSortAsc((v) => !v)} className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-400 hover:text-slate-600" title="Sort views">
                    <ArrowUpDown size={11} /> {viewSortAsc ? "A–Z" : "Z–A"}
                  </button>
                </div>
              </div>
              {viewsOpen && (
                <div className="space-y-0.5">
                  {categoryFacet.length === 0 && <p className="text-[11px] text-slate-400 px-2 py-1">No views yet</p>}
                  {[...categoryFacet].sort((a, b) => viewSortAsc ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key)).map((c) => {
                    const checked = categoryFilters.has(c.key);
                    return (
                      <button
                        key={c.key}
                        onClick={() => {
                          setCategoryFilters((prev) => {
                            const next = new Set(prev);
                            if (next.has(c.key)) next.delete(c.key); else next.add(c.key);
                            return next;
                          });
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center justify-between gap-2 transition-colors ${
                          checked ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0 flex-1">
                          <Filter size={13} className={checked ? "text-[#C94C1E] shrink-0" : "text-slate-400 shrink-0"} />
                          <span className="truncate">{c.key}</span>
                        </span>
                        <span className={`text-[11px] tabular-nums shrink-0 ${checked ? "text-[#C94C1E]" : "text-slate-400"}`}>{c.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setCampaignsSectionOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600"
                >
                  {campaignsSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Campaigns
                  {campaignFilter !== "all" && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#C94C1E] text-white text-[9px]">1</span>
                  )}
                </button>
                {campaignFilter !== "all" && (
                  <button onClick={() => setCampaignFilter("all")} className="text-[10px] font-semibold text-slate-400 hover:text-red-600">Clear</button>
                )}
              </div>
              {campaignsSectionOpen && (
                <div className="space-y-0.5">
                  <SidebarItem label="All campaigns" count={threadsTotal} active={campaignFilter === "all"} onClick={() => setCampaignFilter("all")} />
                  {campaigns.map((c) => {
                    const active = campaignFilter === c.campaign_id;
                    const replyCount = threadCountByCampaignId.get(c.campaign_id) || 0;
                    return (
                      <button
                        key={c.campaign_id}
                        onClick={() => setCampaignFilter(c.campaign_id)}
                        className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                          active ? "bg-[#C94C1E] text-white font-semibold" : "text-slate-700 hover:bg-slate-50"
                        }`}
                        title={c.name}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${active ? "bg-white/70" : statusDotCls(c.status)}`} />
                          <span className="truncate">{c.name}</span>
                        </span>
                        <span className={`text-[10px] tabular-nums shrink-0 ${active ? "text-white/80" : "text-slate-400"}`}>{replyCount}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        <section className="w-[300px] shrink-0 border-r border-slate-200 bg-white flex flex-col">
          <div className="px-3 pt-3 pb-2 border-b border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[14px] font-bold text-slate-900">
                {campaignFilter === "all"
                  ? "All replies"
                  : campaigns.find((c) => c.campaign_id === campaignFilter)?.name || "Campaign"}
              </h3>
              <span className="text-[10px] text-slate-400 tabular-nums">{visibleThreads.length} of {threadsTotal}</span>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lead, subject, company…"
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {threadsLoading && visibleThreads.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-sm text-slate-400">
                <Loader2 size={14} className="animate-spin mr-2" /> Loading…
              </div>
            ) : threadsError ? (
              <div className="p-4 m-3 text-xs text-amber-800 bg-amber-50 rounded-lg">{threadsError}</div>
            ) : visibleThreads.length === 0 ? (
              <div className="text-center py-14 px-4 text-sm text-slate-400">
                <Inbox size={22} className="text-slate-300 mx-auto mb-2" />
                {search || folder !== "inbox" || categoryFilters.size > 0
                  ? "No threads match these filters."
                  : campaignFilter !== "all" ? "No replies for this campaign yet." : "No replies received yet."}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visibleThreads.map((t) => {
                  const unread = !t.locallyReadAt;
                  const name = prettyName(t.leadFirstName, t.leadLastName, t.leadEmail);
                  const active = selectedThreadKey === t.threadKey;
                  const cat = categoryStyle(t.category);
                  const AvatarIcon = unread ? Mail : MailOpen;
                  const flashing = flashKeys.has(t.threadKey);
                  return (
                    <li key={t.threadKey} className={flashing ? "inbox-flash" : undefined}>
                      <button
                        onClick={() => loadThreadMessages(t.threadKey)}
                        className={`w-full text-left px-4 py-3 flex gap-3 transition-colors border-l-2 ${
                          active
                            ? "bg-[#FEF3EE] border-l-[#C94C1E]"
                            : flashing
                              ? "border-l-emerald-400 bg-emerald-50/40"
                              : "border-l-transparent hover:bg-slate-50"
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-[#C94C1E] border-[#C94C1E] text-white"
                              : unread ? "bg-[#FEF3EE] border-[#FBBA93] text-[#C94C1E]" : "bg-white border-slate-200 text-slate-400"
                          }`}
                          aria-hidden
                        >
                          <AvatarIcon size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <p className={`text-[13.5px] truncate ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{name}</p>
                            <span className="text-[11px] text-slate-400 shrink-0 ml-auto tabular-nums whitespace-nowrap" title={t.lastReplyAt ? new Date(t.lastReplyAt).toLocaleString() : ""}>{fmtThreadTime(t.lastReplyAt)}</span>
                          </div>
                          {t.leadEmail && (
                            <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{t.leadEmail}</p>
                          )}
                          <p className={`text-[12px] mt-1.5 truncate ${unread ? "font-medium text-slate-700" : "text-slate-600"}`}>{t.lastReplySubject || "Got reply from the lead"}</p>
                          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                            {t.category && (
                              <span className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold rounded-md px-1.5 py-0.5 border ${cat.bg} ${cat.text} ${cat.border}`}>
                                {t.category}
                                {!readOnly && (
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try { await clearThreadCategory(t.threadKey); } catch {}
                                  }}
                                  onKeyDown={async (e) => {
                                    if (e.key !== "Enter" && e.key !== " ") return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    try { await clearThreadCategory(t.threadKey); } catch {}
                                  }}
                                  className="ml-0.5 w-3.5 h-3.5 rounded-full hover:bg-white/60 flex items-center justify-center text-[11px] leading-none cursor-pointer"
                                  title="Remove category"
                                  aria-label="Remove category"
                                >
                                  ×
                                </span>
                                )}
                              </span>
                            )}
                            {campaignFilter === "all" && t.campaignName && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-1.5 py-0.5 truncate max-w-[180px]" title={t.campaignName}>
                                <Megaphone size={9} className="text-slate-400 shrink-0" />
                                <span className="truncate">{t.campaignName}</span>
                              </span>
                            )}
                            {t.replyCount > 1 && (
                              <span className="inline-flex items-center text-[10.5px] font-semibold rounded-md px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {t.replyCount} replies
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="flex-1 bg-white min-w-0 flex flex-col">
          {selectedThread ? (
            <InboxConversation
              readOnly={readOnly}
              thread={{ ...selectedThread, campaignStatus: selectedThread.campaignStatus || "", lastReplyAt: selectedThread.lastReplyAt || "" }}
              messages={threadMessages.map((m, i) => ({
                messageId: m.messageId || `${selectedThread.threadKey}-${i}`,
                threadKey: selectedThread.threadKey,
                leadId: selectedThread.leadId,
                campaignId: selectedThread.campaignId,
                time: m.time || m.createdAt || null,
                type: m.type || "",
                subject: m.subject || "",
                body: m.body || "",
                fromEmail: m.fromEmail || "",
                toEmail: m.toEmail || "",
                manualReply: !!m.manualReply,
                sentBy: m.sentBy || "",
              }))}
              loading={threadMessagesLoading}
              onBack={() => { setSelectedThreadKey(null); setThreadMessages([]); }}
              onToggleStar={(next) => toggleStarThread(selectedThread.threadKey, next)}
              onToggleArchive={(next) => toggleArchiveThread(selectedThread.threadKey, next)}
              members={members}
              onAssign={(assignee) => { void postThread(selectedThread.threadKey, { action: "assign", assignee }).then(() => { setThreads((prev) => prev.map((t) => t.threadKey === selectedThread.threadKey ? { ...t, assignedTo: assignee } : t)); }).catch(() => {}); }}
              availableCategories={availableCategories}
              onChangeCategory={(categoryId, categoryName) => setThreadCategory(selectedThread.threadKey, categoryId, categoryName)}
              onClearCategory={() => clearThreadCategory(selectedThread.threadKey)}
              onForceRefresh={() => loadThreadMessages(selectedThread.threadKey)}
              onReply={(html, to, cc, bcc, atts, messageId) => replyToThread(selectedThread.threadKey, html, to, cc, bcc, atts, messageId)}
              onForward={(html, to, cc, bcc) => forwardThread(selectedThread.threadKey, html, to, cc, bcc)}
              onGenerateReply={() => generateReply(selectedThread.threadKey)}
              onSchedule={(html, whenISO, tz, cc, bcc, atts, messageId) => scheduleThread(selectedThread.threadKey, html, whenISO, tz, cc, bcc, atts, messageId)}
            />
          ) : (
            <EmptyThreadPane />
          )}
        </section>
      </div>
    </section>
  );
}

function SidebarItem({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
        active ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className="truncate">{label}</span>
      <span className={`text-[10px] tabular-nums shrink-0 ${active ? "text-[#C94C1E]" : "text-slate-400"}`}>{count}</span>
    </button>
  );
}

function EmptyThreadPane() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-8 py-12">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#FEF3EE] to-[#FDDECB] text-[#C94C1E] flex items-center justify-center shadow-lg shadow-[#C94C1E]/20 mb-4">
        <Inbox size={28} />
      </div>
      <p className="text-[14px] font-bold text-slate-800">Pick a reply to read the full conversation</p>
      <p className="text-[12px] text-slate-500 mt-1 max-w-md">
        Filter by campaign, category, or read state from the left, then open any thread to see every message.
      </p>
    </div>
  );
}

