"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { Inbox, Search, RefreshCw, Loader2, Mail, MailOpen, Megaphone, ChevronDown, ChevronRight, Check, Star, Send, FileText, Clock, Bell, CalendarClock, Archive, MailQuestion, ArrowUpDown, Filter } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { LinkedInInbox } from "@/components/heyreach/linkedin-inbox";
import LinkedInInboxView from "@/components/enterprise/sdr/inbox/linkedin-inbox";
import { useToast } from "@/components/enterprise/sdr/inbox/parts";
import { InboxConversation } from "@/components/inbox/inbox-conversation";
import { HeadInboxFrame, HeadChannelToggle, HeadCustomLabels, HeadThreadAvatar } from "@/components/enterprise/head/inbox/head-inbox-parts";

type Thread = {
  threadKey: string;
  leadId: number;
  campaignId: number;
  campaignName: string;
  campaignStatus: string;
  leadFirstName: string;
  leadLastName: string;
  leadEmail: string;
  leadCompany: string;
  leadTitle: string;
  leadPhone?: string;
  category: string;
  replyCount: number;
  lastReplyAt: string;
  lastReplyPreview: string;
  lastReplySubject: string;
  locallyReadAt: string | null;
  leadStatus?: string;
  starred?: boolean;
  archivedAt?: string | null;
  assignedTo?: string;
  provider?: string;
};

type ProviderFacet = { key: string; threads: number; replies: number };

type Member = { name: string; email: string; role: string };

type FolderCounts = {
  inbox: number; unread: number; drafts: number; sent: number; important: number;
  snoozed: number; reminders: number; scheduled: number; archived: number; untracked: number;
};
type FolderKey = "inbox" | "unread" | "drafts" | "sent" | "important" | "snoozed" | "reminders" | "scheduled" | "archived" | "untracked";

type CampaignFacet = { id: number; name: string; count: number; client?: string };
type CategoryFacet = { key: string; count: number };
type ClientFacet = { name: string; count: number; campaigns: { id: number; name: string; count: number }[] };

type SyncProgress = {
  stage?: string;
  campaignsTotal?: number;
  campaignsProcessed?: number;
  currentCampaign?: string;
  leadsScanned?: number;
  threadsPersisted?: number;
  refreshTotal?: number;
  refreshDone?: number;
};

type ListResponse = {
  threads: Thread[];
  total: number;
  unreadCount: number;
  folderCounts?: FolderCounts;
  facets: { campaigns: CampaignFacet[]; categories: CategoryFacet[]; clients?: ClientFacet[]; providers?: ProviderFacet[] };
  availableCategories?: { id: number; name: string; description: string }[];
  sync: {
    lastSyncedAt: string | null;
    syncingAt: string | null;
    heartbeatAt?: string | null;
    cancelRequested?: boolean;
    progress?: SyncProgress | null;
    stale: boolean;
    lastError: string;
    lastSyncCompletedAt?: string | null;
    lastSyncNewThreads?: number;
    lastSyncRefreshed?: number;
  };
  queue?: { rateLimitedFor?: number; pendingCategoryUpdates?: number };
};

type Message = {
  messageId: string;
  threadKey: string;
  leadId: number;
  campaignId: number;
  time: string | null;
  type: string;
  subject: string;
  body: string;
  fromEmail: string;
  toEmail: string;
};

type ThreadResponse = { thread: Thread | null; messages: Message[] };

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

function relativeTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso).getTime();
  const diff = Date.now() - d;
  if (diff < 60_000) return "just now";
  if (diff < 3600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.round(diff / 86_400_000)}d ago`;
  return new Date(iso).toLocaleDateString();
}

function fmtThreadTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  let h = d.getHours();
  const ampm = h >= 12 ? "pm" : "am";
  h = h % 12;
  if (h === 0) h = 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  const hh = String(h).padStart(2, "0");
  const year = d.getFullYear() === new Date().getFullYear() ? "" : `, ${d.getFullYear()}`;
  return `${month} ${day}${year} at ${hh}:${mm} ${ampm}`;
}

function categoryStyle(cat: string): { bg: string; text: string; border: string } {
  const v = (cat || "").toLowerCase();
  if (/not.*interest|not.*relevant|wrong.*person|do.*not.*contact|bounce|sender.*originat|unsub|reject|invalid|negative|block/.test(v))
                                                       return { bg: "bg-rose-50",    text: "text-rose-700",    border: "border-rose-200" };
  if (/out.*of.*office|ooo|vacation|holiday/.test(v))   return { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200" };
  if (/interest|positive|book|meeting|qualified|follow/.test(v)) return { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" };
  if (/info|later/.test(v))                             return { bg: "bg-[#FAEFF1]",  text: "text-[#561C24]",  border: "border-[#E7B2B9]" };
  return { bg: "bg-[#FAEFF1]", text: "text-[#8B2E3A]", border: "border-[#8B2E3A]/20" };
}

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

const INBOX_CACHE = new Map<string, ListResponse>();
const THREAD_CACHE = new Map<string, ThreadResponse>();
function inboxKey(p: { campaign: string; client: string; category: string; folder: string; q: string; provider: string }): string {
  return `${p.folder}|${p.campaign}|${p.client}|${p.category}|${p.q}|${p.provider}`;
}
const DEFAULT_INBOX_KEY = "inbox|all|all|all||all";

export default function MasterInbox({ variant, headTop, initialChannel }: { variant?: "head"; headTop?: (channel: Channel) => ReactNode; initialChannel?: Channel } = {}) {
  const { user, hydrated } = useAuth();
  const isHead = variant === "head";
  const [channel, setChannel] = useState<Channel>(initialChannel || "email");
  const [data, setData] = useState<ListResponse | null>(() => INBOX_CACHE.get(DEFAULT_INBOX_KEY) ?? null);
  const [loading, setLoading] = useState<boolean>(() => !INBOX_CACHE.has(DEFAULT_INBOX_KEY));
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedKeyRef = useRef<string | null>(null);
  const [threadData, setThreadData] = useState<ThreadResponse | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [campaign, setCampaign] = useState<string>("all");
  const [client, setClient] = useState<string>("all");
  const [categories, setCategories] = useState<Set<string>>(new Set());
  const [expandedClients, setExpandedClients] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState<FolderKey>("inbox");
  const [provider, setProvider] = useState<string>("all");
  const [members, setMembers] = useState<Member[]>([]);
  const [viewsOpen, setViewsOpen] = useState(true);
  const [viewSortAsc, setViewSortAsc] = useState(true);
  const [campaignsOpen, setCampaignsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set());
  const [newCount, setNewCount] = useState(0);
  const [syncMsg, setSyncMsg] = useState("");
  const prevReplyRef = useRef<Map<string, string> | null>(null);
  const filterSigRef = useRef<string>("");
  const lastSyncStampRef = useRef<string | null>(null);
  const lastFetchRef = useRef<number>(0);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await fetchList({ silent: true });
    } finally {
      setRefreshing(false);
    }
  }

  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "inbox");

  const fetchList = useCallback(async (opts?: { silent?: boolean }) => {
    if (!user?.email) return;
    const cat = categories.size > 0 ? Array.from(categories).join(",") : "all";
    const q = appliedSearch.trim();
    const key = inboxKey({ campaign, client, category: cat, folder, q, provider });
    const cached = INBOX_CACHE.get(key);
    if (cached) setData(cached);
    if (!cached && !opts?.silent) setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ actor: user.email, campaign, client, category: cat, folder });
      if (q) params.set("q", q);
      if (provider !== "all") params.set("provider", provider);
      const res = await fetch(`/api/inbox?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { if (!cached) setError(json.error || "Failed to load inbox"); return; }
      lastFetchRef.current = Date.now();
      const prevCached = INBOX_CACHE.get(key);
      if (prevCached && JSON.stringify(prevCached) === JSON.stringify(json)) return;
      INBOX_CACHE.set(key, json);
      setData(json);
    } catch (e) {
      if (!cached) setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [user?.email, campaign, client, categories, folder, appliedSearch, provider]);

  useEffect(() => { if (canAccess) void fetchList(); }, [fetchList, canAccess]);

  useEffect(() => {
    const t = setTimeout(() => setAppliedSearch(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!canAccess || !user?.email) return;
    void (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok && Array.isArray(json.users)) setMembers(json.users.map((u: Member) => ({ name: u.name, email: u.email, role: u.role })));
      } catch { setMembers([]); }
    })();
  }, [canAccess, user?.email]);

  useEffect(() => {
    if (!canAccess) return;
    const isSyncing = !!data?.sync?.syncingAt;
    const interval = isSyncing ? 10_000 : 30_000;
    const t = setInterval(() => { if (!document.hidden) void fetchList({ silent: true }); }, interval);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastFetchRef.current < 15_000) return;
      void fetchList({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canAccess, fetchList, data?.sync?.syncingAt]);

  useEffect(() => {
    const threads = data?.threads;
    if (!threads) return;
    const next = new Map<string, string>();
    for (const t of threads) next.set(t.threadKey, t.lastReplyAt);

    const sig = `${campaign}|${client}|${Array.from(categories).sort().join(",")}|${folder}|${appliedSearch}`;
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
  }, [data, campaign, client, categories, folder, appliedSearch]);

  useEffect(() => {
    const stamp = data?.sync?.lastSyncCompletedAt;
    if (!stamp) return;
    if (lastSyncStampRef.current === null) { lastSyncStampRef.current = stamp; return; }
    if (lastSyncStampRef.current === stamp) return;
    lastSyncStampRef.current = stamp;
    const nw = data?.sync?.lastSyncNewThreads || 0;
    const rf = data?.sync?.lastSyncRefreshed || 0;
    setSyncMsg(nw === 0 && rf === 0 ? "Already updated" : `Synced${rf ? ` · ${rf} replies` : ""}${nw ? ` · ${nw} new` : ""}`);
    const tmr = setTimeout(() => setSyncMsg(""), 4000);
    return () => clearTimeout(tmr);
  }, [data?.sync?.lastSyncCompletedAt, data?.sync?.lastSyncNewThreads, data?.sync?.lastSyncRefreshed]);

  const loadThread = useCallback(async (key: string) => {
    if (!user?.email) return;
    const [leadId, campaignId] = key.split(":");
    setSelectedKey(key);
    selectedKeyRef.current = key;
    const cached = THREAD_CACHE.get(key);
    setThreadData(cached ?? null);
    setThreadLoading(!cached);
    try {
      const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (selectedKeyRef.current !== key) return;
      if (!res.ok) { if (!cached) setError(json.error || "Failed to load thread"); return; }
      THREAD_CACHE.set(key, json);
      setThreadData(json);
      void fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email, action: "mark-read" }),
      });
      setData((prev) => prev ? {
        ...prev,
        threads: prev.threads.map((t) => t.threadKey === key
          ? {
              ...t,
              ...(json?.thread ? {
                category: json.thread.category ?? t.category,
                leadFirstName: json.thread.leadFirstName ?? t.leadFirstName,
                leadLastName: json.thread.leadLastName ?? t.leadLastName,
                leadEmail: json.thread.leadEmail ?? t.leadEmail,
                campaignName: json.thread.campaignName ?? t.campaignName,
              } : {}),
              locallyReadAt: new Date().toISOString(),
            }
          : t),
        unreadCount: Math.max(0, prev.unreadCount - (prev.threads.find((t) => t.threadKey === key && !t.locallyReadAt) ? 1 : 0)),
      } : prev);
    } catch (e) {
      if (selectedKeyRef.current === key) setError(e instanceof Error ? e.message : "Network error");
    } finally {
      if (selectedKeyRef.current === key) setThreadLoading(false);
    }
  }, [user?.email]);

  async function triggerSync() {
    if (!user?.email) return;
    setSyncing(true);
    try {
      await fetch(`/api/inbox/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user.email }),
      });
      await fetchList();
    } finally {
      setSyncing(false);
    }
  }

  async function forceUnlock() {
    if (!user?.email) return;
    await fetch(`/api/inbox/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "force-unlock" }),
    });
    await fetchList();
  }

  const applyCategory = useCallback((key: string, category: string) => {
    setData((prev) => prev ? {
      ...prev,
      threads: prev.threads.map((t) => t.threadKey === key ? { ...t, category } : t),
    } : prev);
    setThreadData((prev) => prev && prev.thread && prev.thread.threadKey === key ? { ...prev, thread: { ...prev.thread, category } } : prev);
  }, []);

  const toggleStar = useCallback(async (key: string, next: boolean) => {
    if (!user?.email) return;
    const [leadId, campaignId] = key.split(":");
    setData((prev) => prev ? { ...prev, threads: prev.threads.map((t) => t.threadKey === key ? { ...t, starred: next } : t) } : prev);
    setThreadData((prev) => prev && prev.thread && prev.thread.threadKey === key ? { ...prev, thread: { ...prev.thread, starred: next } } : prev);
    await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "toggle-star", starred: next }),
    }).catch(() => {});
  }, [user?.email]);

  const toggleArchive = useCallback(async (key: string, next: boolean) => {
    if (!user?.email) return;
    const [leadId, campaignId] = key.split(":");
    setData((prev) => prev ? { ...prev, threads: prev.threads.filter((t) => t.threadKey !== key) } : prev);
    if (selectedKey === key) { setSelectedKey(null); setThreadData(null); }
    await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "toggle-archive", archived: next }),
    }).catch(() => {});
    void fetchList();
  }, [user?.email, selectedKey, fetchList]);

  const assignThread = useCallback(async (key: string, assignee: string) => {
    if (!user?.email) return;
    const [leadId, campaignId] = key.split(":");
    setData((prev) => prev ? { ...prev, threads: prev.threads.map((t) => t.threadKey === key ? { ...t, assignedTo: assignee } : t) } : prev);
    setThreadData((prev) => prev && prev.thread && prev.thread.threadKey === key ? { ...prev, thread: { ...prev.thread, assignedTo: assignee } } : prev);
    await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: user.email, action: "assign", assignee }),
    }).catch(() => {});
  }, [user?.email]);

  const filteredThreads = data?.threads ?? [];
  const clientByCampaign = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of (data?.facets.campaigns ?? [])) { if (c.name && c.client) m.set(c.name, c.client); }
    return m;
  }, [data?.facets.campaigns]);

  const selectedThread = useMemo(() => {
    if (!selectedKey || !data) return null;
    const fromList = data.threads.find((t) => t.threadKey === selectedKey);
    const fromFetch = threadData?.thread;
    if (fromFetch) return fromList ? { ...fromList, ...fromFetch } : fromFetch;
    return fromList || null;
  }, [selectedKey, data, threadData]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) {
    return (
      <div className="p-8">
        <p className="text-sm text-slate-600">You don&apos;t have access to the Master Inbox.</p>
      </div>
    );
  }

  const syncControl = (() => {
            const isSyncing = !!data?.sync?.syncingAt;
            const p = data?.sync?.progress || {};
            const refreshing = p.stage === "refreshing";
            const total = refreshing ? (p.refreshTotal || 0) : (p.campaignsTotal || 0);
            const done = refreshing ? (p.refreshDone || 0) : (p.campaignsProcessed || 0);
            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
            const stuck = !!data?.sync?.heartbeatAt && Date.now() - new Date(data.sync.heartbeatAt!).getTime() > 90_000;
            const rateMs = data?.queue?.rateLimitedFor || 0;

            if (isSyncing && !stuck) {
              return (
                <div className="flex flex-col text-[11px] text-slate-600 min-w-[180px]">
                  <div className="flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin text-[#8B2E3A]" />
                    <span className="font-semibold text-slate-700">{refreshing ? "Pulling new replies…" : "Finding new threads…"}</span>
                    {total > 0 && <span className="text-slate-400 tabular-nums">{done}/{total}</span>}
                    {!refreshing && (p.threadsPersisted || 0) > 0 && <span className="text-slate-400">· {p.threadsPersisted} new</span>}
                    {rateMs > 1500 && <span className="text-amber-600">· syncing…</span>}
                  </div>
                  {total > 0 && (
                    <div className="h-1 mt-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#8B2E3A] rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div className="flex items-center gap-2">
                {syncMsg && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <Check size={12} /> {syncMsg}
                  </span>
                )}
                <button
                  onClick={stuck ? async () => { await forceUnlock(); await triggerSync(); } : triggerSync}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg transition-colors disabled:opacity-60 shadow-sm"
                >
                  <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
                  {syncing ? "Starting…" : stuck ? "Resync (stalled)" : "Sync emails"}
                </button>
              </div>
            );
          })();

  if (isHead && channel === "linkedin") {
    return (
      <HeadInboxFrame top={headTop?.(channel)} toggle={<HeadChannelToggle value={channel} onChange={setChannel} />}>
        <HeadLinkedInInbox />
      </HeadInboxFrame>
    );
  }

  if (channel === "linkedin") {
    return (
      <div className="h-full flex flex-col bg-[#F8F8F7]">
        <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0a66c2]/10 text-[#0a66c2] flex items-center justify-center"><Inbox size={16} /></div>
            <div>
              <h1 className="text-base font-bold text-slate-900">LinkedIn Inbox</h1>
              <p className="text-[11px] text-slate-500">Read &amp; reply to LinkedIn conversations across your sender accounts</p>
            </div>
          </div>
          <ChannelToggle value={channel} onChange={setChannel} />
        </header>
        <div className="flex-1 min-h-0">
          <LinkedInInbox actorEmail={user?.email || ""} />
        </div>
      </div>
    );
  }

  const threePane = (
      <div className="flex-1 flex min-h-0">
        <aside className="w-64 shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
          <div className="p-3 space-y-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 px-2">For me</p>
              <div className="space-y-0.5">
                {FOR_ME_FOLDERS.map(({ key, label, Icon }) => {
                  const active = folder === key;
                  const count = data?.folderCounts?.[key] ?? (key === "inbox" ? (data?.total ?? 0) : key === "unread" ? (data?.unreadCount ?? 0) : 0);
                  return (
                    <button
                      key={key}
                      onClick={() => setFolder(key)}
                      className={`w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center justify-between gap-2 transition-colors ${
                        active ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon size={15} className={active ? "text-[var(--select)] shrink-0" : "text-slate-400 shrink-0"} />
                        <span className="truncate">{label}</span>
                      </span>
                      {count > 0 && (
                        <span className={`text-[11px] tabular-nums shrink-0 ${active ? "text-[var(--select)]" : "text-slate-400"}`}>{count}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isHead && (data?.facets.providers ?? []).length > 1 && (
              <div>
                <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Source</div>
                <div className="space-y-0.5">
                  <SidebarItem
                    label="All sources"
                    count={(data?.facets.providers ?? []).reduce((n, p) => n + p.replies, 0)}
                    active={provider === "all"}
                    onClick={() => setProvider("all")}
                  />
                  {[...(data?.facets.providers ?? [])].sort((a, b) => b.replies - a.replies).map((p) => (
                    <SidebarItem
                      key={p.key}
                      label={`${p.key.charAt(0).toUpperCase()}${p.key.slice(1)} · ${p.threads} thread${p.threads === 1 ? "" : "s"}`}
                      count={p.replies}
                      active={provider === p.key}
                      onClick={() => setProvider(provider === p.key ? "all" : p.key)}
                    />
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setViewsOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600"
                >
                  {viewsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Views
                  {categories.size > 0 && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#8B2E3A] text-white text-[9px] tabular-nums">{categories.size}</span>
                  )}
                </button>
                <div className="flex items-center gap-2">
                  {categories.size > 0 && (
                    <button onClick={() => setCategories(new Set())} className="text-[10px] font-semibold text-slate-400 hover:text-red-600">Clear</button>
                  )}
                  <button
                    onClick={() => setViewSortAsc((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-400 hover:text-slate-600"
                    title="Sort views by name"
                  >
                    <ArrowUpDown size={11} /> {viewSortAsc ? "A–Z" : "Z–A"}
                  </button>
                </div>
              </div>
              {viewsOpen && (
              <div className="space-y-0.5">
                {(data?.facets.categories ?? []).length === 0 && (
                  <p className="text-[11px] text-slate-400 px-2 py-1">No views yet</p>
                )}
                {[...(data?.facets.categories ?? [])]
                  .sort((a, b) => viewSortAsc ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key))
                  .map((c) => {
                  const checked = categories.has(c.key);
                  return (
                    <button
                      key={c.key}
                      onClick={() => {
                        setCategories((prev) => {
                          const next = new Set(prev);
                          if (next.has(c.key)) next.delete(c.key);
                          else next.add(c.key);
                          return next;
                        });
                      }}
                      className={`w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center justify-between gap-2 transition-colors ${
                        checked ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 flex-1">
                        <Filter size={13} className={checked ? "text-[var(--select)] shrink-0" : "text-slate-400 shrink-0"} />
                        <span className="truncate">{c.key}</span>
                      </span>
                      <span className={`text-[11px] tabular-nums shrink-0 ${checked ? "text-[var(--select)]" : "text-slate-400"}`}>{c.count}</span>
                    </button>
                  );
                })}
              </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setCampaignsOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600"
                >
                  {campaignsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Campaigns
                  {client !== "all" && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#8B2E3A] text-white text-[9px]">1</span>
                  )}
                </button>
                {(client !== "all" || campaign !== "all") && (
                  <button
                    onClick={() => { setClient("all"); setCampaign("all"); }}
                    className="text-[10px] font-semibold text-slate-400 hover:text-red-600"
                  >
                    Clear
                  </button>
                )}
              </div>
              {campaignsOpen && (
              <div className="space-y-0.5">
                <SidebarItem
                  label="All campaigns"
                  count={data?.total ?? 0}
                  active={client === "all" && campaign === "all"}
                  onClick={() => { setClient("all"); setCampaign("all"); }}
                />
                {(data?.facets.clients ?? []).map((cli) => {
                  const isExpanded = expandedClients.has(cli.name);
                  const isClientActive = client === cli.name && campaign === "all";
                  return (
                    <div key={cli.name}>
                      <div className="flex items-stretch">
                        <button
                          onClick={() => {
                            setClient(cli.name);
                            setCampaign("all");
                          }}
                          className={`flex-1 min-w-0 text-left px-2 py-1.5 rounded-l-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                            isClientActive ? "bg-[#FAEFF1] text-[#8B2E3A] font-semibold" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="truncate">{cli.name}</span>
                          <span className={`text-[10px] tabular-nums shrink-0 ${isClientActive ? "text-[#8B2E3A]" : "text-slate-400"}`}>{cli.count}</span>
                        </button>
                        <button
                          onClick={() => {
                            setExpandedClients((prev) => {
                              const next = new Set(prev);
                              if (next.has(cli.name)) next.delete(cli.name);
                              else next.add(cli.name);
                              return next;
                            });
                          }}
                          className="px-1.5 rounded-r-lg text-slate-400 hover:bg-slate-50"
                          aria-label={isExpanded ? "Collapse campaigns" : "Show campaigns"}
                        >
                          {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>
                      </div>
                      {isExpanded && (
                        <div className="ml-3 mt-0.5 pl-2 border-l border-slate-200 space-y-0.5">
                          {cli.campaigns.length === 0 && (
                            <p className="text-[10px] text-slate-400 px-2 py-1">No campaigns</p>
                          )}
                          {cli.campaigns.map((c) => {
                            const isActive = campaign === String(c.id);
                            return (
                              <button
                                key={c.id}
                                onClick={() => {
                                  setClient(cli.name);
                                  setCampaign(String(c.id));
                                }}
                                className={`w-full text-left px-2 py-1 rounded text-[11px] flex items-center justify-between gap-2 transition-colors ${
                                  isActive ? "bg-[var(--select-fill)] text-[var(--select-ink)] font-semibold" : "text-slate-600 hover:bg-slate-50"
                                }`}
                              >
                                <span className="truncate">{c.name}</span>
                                <span className={`text-[10px] tabular-nums shrink-0 ${isActive ? "text-white/80" : "text-slate-400"}`}>{c.count}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
            {isHead && <HeadCustomLabels />}
          </div>
        </aside>

        <section className="w-[320px] shrink-0 border-r border-slate-200 bg-white flex flex-col">
          <div className="px-3 pt-3 pb-1 flex items-center justify-between">
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900 truncate">{FOR_ME_FOLDERS.find((f) => f.key === folder)?.label ?? "Inbox"}</h2>
              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{data?.total != null ? `${data.total} of ${data?.folderCounts?.inbox ?? data.total}` : ""}</span>
            </div>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh inbox"
              aria-label="Refresh inbox"
              className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-60"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin text-[#8B2E3A]" : "text-slate-500"} />
            </button>
          </div>
          <div className="px-3 pb-2.5 border-b border-slate-200">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lead, company, subject…"
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading && filteredThreads.length === 0 ? (
              <div className="divide-y divide-slate-100" role="status" aria-live="polite">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="px-4 py-3.5 flex items-center gap-3">
                    <div className="skln w-9 h-9 rounded-full shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2"><div className="skln h-3 rounded" style={{ width: `${45 + ((i * 11) % 40)}%` }} /><div className="skln h-2.5 w-2/3 rounded" /></div>
                  </div>
                ))}
                <span className="sr-only">Loading…</span>
              </div>
            ) : error ? (
              <div className="p-4 m-3 text-xs text-amber-800 bg-amber-50 rounded-lg">{error}</div>
            ) : filteredThreads.length === 0 ? (
              <div className="text-center py-14 px-4 text-sm text-slate-400">
                <Inbox size={22} className="text-slate-300 mx-auto mb-2" />
                {data?.sync?.lastSyncedAt ? "No threads match these filters." : "No threads yet. Click Sync now to import replies."}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {filteredThreads.map((t) => {
                  const unread = !t.locallyReadAt;
                  const name = prettyName(t.leadFirstName, t.leadLastName, t.leadEmail);
                  const active = selectedKey === t.threadKey;
                  const catStyle = categoryStyle(t.category);
                  const AvatarIcon = unread ? Mail : MailOpen;
                  const flashing = flashKeys.has(t.threadKey);
                  return (
                    <li key={t.threadKey} className={flashing ? "inbox-flash" : undefined}>
                      <button
                        onClick={() => loadThread(t.threadKey)}
                        className={`w-full text-left px-4 py-3 flex gap-3 transition-colors border-l-2 ${
                          active
                            ? "bg-[var(--select-soft)] border-l-[#8B2E3A]"
                            : flashing
                              ? "border-l-emerald-400 bg-emerald-50/40"
                              : "border-l-transparent hover:bg-slate-50"
                        }`}
                      >
                        {isHead ? <HeadThreadAvatar name={name} /> : (
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-[var(--select-fill)] border-[var(--select-border)] text-[var(--select-ink)]"
                              : "bg-white border-slate-200 text-slate-400"
                          }`}
                          aria-hidden
                        >
                          <AvatarIcon size={15} />
                        </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <p className={`text-[13.5px] truncate ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{name}</p>
                            <span className="text-[11px] text-slate-400 shrink-0 ml-auto tabular-nums whitespace-nowrap" title={new Date(t.lastReplyAt).toLocaleString()}>{fmtThreadTime(t.lastReplyAt)}</span>
                          </div>
                          {t.leadEmail && (
                            <p className="text-[11.5px] text-slate-500 truncate mt-0.5">{t.leadEmail}</p>
                          )}
                          <p className="text-[12px] text-slate-600 mt-1.5">Got reply from the lead</p>
                          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                            {t.category && (
                              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-md pl-2 pr-0.5 py-0.5 border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}>
                                {t.category}
                                <span
                                  role="button"
                                  tabIndex={0}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (!user?.email) return;
                                    const [leadId, campaignId] = t.threadKey.split(":");
                                    const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ actor: user.email, action: "clear-category" }),
                                    });
                                    if (!res.ok) return;
                                    setData((prev) => prev ? {
                                      ...prev,
                                      threads: prev.threads.map((tt) => tt.threadKey === t.threadKey ? { ...tt, category: "" } : tt),
                                    } : prev);
                                    if (selectedKey === t.threadKey) {
                                      setThreadData((prev) => prev && prev.thread ? { ...prev, thread: { ...prev.thread, category: "" } } : prev);
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key !== "Enter" && e.key !== " ") return;
                                    e.preventDefault();
                                    e.stopPropagation();
                                    (e.currentTarget as HTMLElement).click();
                                  }}
                                  className="ml-0.5 w-4 h-4 rounded-full hover:bg-white/60 flex items-center justify-center text-[12px] leading-none cursor-pointer"
                                  title="Remove category — syncs to the sending platform"
                                  aria-label="Remove category"
                                >
                                  ×
                                </span>
                              </span>
                            )}
                            {(() => { const cli = clientByCampaign.get(t.campaignName); return cli ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] border border-[#E7B2B9] rounded-md px-2 py-0.5 truncate max-w-[160px]" title={cli}>
                                <span className="truncate">{cli}</span>
                              </span>
                            ) : null; })()}
                            {t.campaignName && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 truncate max-w-[200px]" title={t.campaignName}>
                                <Megaphone size={10} className="text-slate-400 shrink-0" />
                                <span className="truncate">{t.campaignName}</span>
                              </span>
                            )}
                            {t.provider && t.provider !== "smartlead" && t.provider !== "demo" && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a6410] bg-[#D9A441]/15 border border-[#D9A441]/40 rounded-md px-2 py-0.5 capitalize" title={`Reply received via ${t.provider}`}>
                                {t.provider}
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
          {!selectedKey ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400">
              <Mail size={32} className="text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-500">Select a conversation</p>
              <p className="text-xs text-slate-400 mt-1">Pick a thread from the left to view the full email exchange.</p>
            </div>
          ) : (
            <InboxConversation
              thread={selectedThread}
              messages={threadData?.messages || []}
              loading={threadLoading}
              onBack={() => setSelectedKey(null)}
              onToggleStar={(next) => selectedKey && toggleStar(selectedKey, next)}
              onToggleArchive={(next) => selectedKey && toggleArchive(selectedKey, next)}
              members={members}
              onAssign={(assignee) => selectedKey && assignThread(selectedKey, assignee)}
              availableCategories={data?.availableCategories || []}
              onChangeCategory={async (categoryId, categoryName) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const prevCat = selectedThread?.category ?? "";
                applyCategory(selectedKey, categoryName);
                try {
                  const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ actor: user.email, action: "set-category", categoryId, categoryName }),
                  });
                  if (!res.ok) {
                    const j = await res.json().catch(() => ({}));
                    throw new Error(j.error || "Failed to update the sending platform");
                  }
                } catch (e) {
                  applyCategory(selectedKey, prevCat);
                  throw e;
                }
              }}
              onClearCategory={async () => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const prevCat = selectedThread?.category ?? "";
                applyCategory(selectedKey, "");
                try {
                  const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ actor: user.email, action: "clear-category" }),
                  });
                  if (!res.ok) {
                    const j = await res.json().catch(() => ({}));
                    throw new Error(j.error || "Failed to clear in the sending platform");
                  }
                } catch (e) {
                  applyCategory(selectedKey, prevCat);
                  throw e;
                }
              }}
              onForceRefresh={async () => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}?actor=${encodeURIComponent(user.email)}&force=1`, { cache: "no-store" });
                const json = await res.json();
                if (!res.ok) throw new Error(json.error || "Refresh failed");
                if (json.thread) {
                  THREAD_CACHE.set(selectedKey, json);
                  setThreadData(json);
                  setData((prev) => prev ? {
                    ...prev,
                    threads: prev.threads.map((t) => t.threadKey === selectedKey
                      ? { ...t, category: json.thread.category ?? "" }
                      : t),
                  } : prev);
                }
              }}
              onReply={async (replyBody, to, cc, bcc, attachments, messageId) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "reply", body: replyBody, isHtml: true, to, cc, bcc, attachments, replyToMessageId: messageId || "" }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || "Failed to send reply");
                if (Array.isArray(json.messages)) {
                  setThreadData((prev) => prev ? { ...prev, messages: json.messages } : prev);
                }
              }}
              onForward={async (htmlBody, to, cc, bcc) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const subj = threadData?.messages?.find((m) => m.subject)?.subject || "";
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "forward", to, cc, bcc, subject: subj ? `Fwd: ${subj.replace(/^(re:|fwd:)\s*/i, "")}` : "Fwd: conversation", body: htmlBody }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || "Failed to forward");
              }}
              onGenerateReply={async () => {
                if (!user?.email || !selectedKey) return "";
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "generate-reply" }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || "Couldn't generate a reply");
                return String(json.html || "");
              }}
              onSchedule={async (htmlBody, whenISO, timezone, cc, bcc, attachments, messageId) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "schedule-send", body: htmlBody, whenISO, timezone, cc, bcc, attachments, replyToMessageId: messageId || "" }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || "Couldn't schedule the send");
                void fetchList();
              }}
            />
          )}
        </section>
      </div>
  );

  const headerBar = (
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] flex items-center justify-center">
            <Inbox size={16} />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">Master Inbox</h1>
            <p className="text-[11px] text-slate-500">
              {data?.total != null ? `${data.total.toLocaleString()} threads · ` : ""}
              {data?.unreadCount != null ? `${data.unreadCount} unread` : ""}
              {data?.sync?.lastSyncedAt && (
                <span className="text-slate-400"> · Synced {relativeTime(data.sync.lastSyncedAt)}</span>
              )}
            </p>
          </div>
          {newCount > 0 && (
            <button
              onClick={() => { setNewCount(0); void fetchList(); }}
              title="Jump to newest — clear new-reply counter"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100 transition-colors animate-pulse"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {newCount} new
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          <ChannelToggle value={channel} onChange={setChannel} />
          {syncControl}
        </div>
      </header>
  );

  if (isHead) {
    return (
      <HeadInboxFrame top={headTop?.(channel)} toggle={<HeadChannelToggle value={channel} onChange={setChannel} />} sync={syncControl}>
        {threePane}
      </HeadInboxFrame>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#F8F8F7]">
      {headerBar}

      {threePane}
    </div>
  );
}

function SidebarItem({ label, count, active, onClick, hideCount }: { label: string; count: number; active: boolean; onClick: () => void; hideCount?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
        active ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className="truncate">{label}</span>
      {!hideCount && count > 0 && (
        <span className={`text-[10px] tabular-nums shrink-0 ml-2 ${active ? "text-[var(--select)]" : "text-slate-400"}`}>{count}</span>
      )}
    </button>
  );
}

function HeadLinkedInInbox() {
  const { toast, node } = useToast();
  return (
    <>
      <LinkedInInboxView toast={toast} />
      {node}
    </>
  );
}
