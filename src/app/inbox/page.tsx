"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Inbox, Search, RefreshCw, Loader2, Mail, MailOpen, Megaphone, ChevronLeft, ChevronDown, ChevronUp, ChevronRight, ArrowDownRight, ArrowUpRight, Check, Send, X } from "lucide-react";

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
  category: string;
  replyCount: number;
  lastReplyAt: string;
  lastReplyPreview: string;
  lastReplySubject: string;
  locallyReadAt: string | null;
};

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
  facets: { campaigns: CampaignFacet[]; categories: CategoryFacet[]; clients?: ClientFacet[] };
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

function initials(first: string, last: string, email: string): string {
  const a = (first || "").trim().charAt(0).toUpperCase();
  const b = (last || "").trim().charAt(0).toUpperCase();
  if (a || b) return (a + b) || a || b;
  return (email || "?").charAt(0).toUpperCase();
}

function categoryStyle(cat: string): { bg: string; text: string; border: string } {
  const v = (cat || "").toLowerCase();
  if (/not.*interest|not.*relevant|wrong.*person|do.*not.*contact|bounce|sender.*originat|unsub|reject|invalid|negative|block/.test(v))
                                                       return { bg: "bg-rose-50",    text: "text-rose-700",    border: "border-rose-200" };
  if (/out.*of.*office|ooo|vacation|holiday/.test(v))   return { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200" };
  if (/interest|positive|book|meeting|qualified|follow/.test(v)) return { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" };
  if (/info|later/.test(v))                             return { bg: "bg-indigo-50",  text: "text-indigo-700",  border: "border-indigo-200" };
  return { bg: "bg-[#f0e6ff]", text: "text-[#6800FF]", border: "border-[#6800FF]/20" };
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #6800FF 0%, #9b5cff 100%)",
  "linear-gradient(135deg, #0ea5e9 0%, #38bdf8 100%)",
  "linear-gradient(135deg, #10b981 0%, #34d399 100%)",
  "linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%)",
  "linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #a78bfa 100%)",
  "linear-gradient(135deg, #14b8a6 0%, #2dd4bf 100%)",
  "linear-gradient(135deg, #ec4899 0%, #f472b6 100%)",
];
function avatarGradient(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_GRADIENTS[Math.abs(h) % AVATAR_GRADIENTS.length];
}

export default function MasterInboxPage() {
  const { user, hydrated } = useAuth();
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [threadData, setThreadData] = useState<ThreadResponse | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [campaign, setCampaign] = useState<string>("all");
  const [client, setClient] = useState<string>("all");
  const [categories, setCategories] = useState<Set<string>>(new Set());
  const [expandedClients, setExpandedClients] = useState<Set<string>>(new Set());
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(true);
  const [clientsOpen, setClientsOpen] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set());
  const [newCount, setNewCount] = useState(0);
  const [syncMsg, setSyncMsg] = useState("");
  const prevReplyRef = useRef<Map<string, string> | null>(null);
  const filterSigRef = useRef<string>("");
  const lastSyncStampRef = useRef<string | null>(null);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await fetchList();
    } finally {
      setRefreshing(false);
    }
  }

  const canAccess = !!user && ["admin", "superadmin"].includes(user.role);

  const fetchList = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        actor: user.email,
        campaign,
        client,
        category: categories.size > 0 ? Array.from(categories).join(",") : "all",
        unread: unreadOnly ? "1" : "0",
      });
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/inbox?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load inbox"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [user?.email, campaign, client, categories, unreadOnly, search]);

  useEffect(() => { if (canAccess) void fetchList(); }, [fetchList, canAccess]);

  useEffect(() => {
    if (!canAccess) return;
    const isSyncing = !!data?.sync?.syncingAt;
    const interval = isSyncing ? 5_000 : 10_000;
    const t = setInterval(() => { void fetchList(); }, interval);
    const onVisible = () => { if (document.visibilityState === "visible") void fetchList(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [canAccess, fetchList, data?.sync?.syncingAt]);

  useEffect(() => {
    const threads = data?.threads;
    if (!threads) return;
    const next = new Map<string, string>();
    for (const t of threads) next.set(t.threadKey, t.lastReplyAt);

    const sig = `${campaign}|${client}|${Array.from(categories).sort().join(",")}|${unreadOnly}|${search}`;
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
  }, [data, campaign, client, categories, unreadOnly, search]);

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
    setThreadLoading(true);
    setThreadData(null);
    try {
      const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load thread"); return; }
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
              // Merge the freshly-fetched thread fields (notably category, which
              // may have been changed in Smartlead since the list was last polled).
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
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setThreadLoading(false);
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

  const filteredThreads = data?.threads ?? [];

  const selectedThread = useMemo(() => {
    if (!selectedKey || !data) return null;
    const fromList = data.threads.find((t) => t.threadKey === selectedKey);
    const fromFetch = threadData?.thread;
    // Prefer the freshly-fetched thread (has the latest category from Smartlead)
    // but fall back to list data while the fetch is in-flight.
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

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center">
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
          {(() => {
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
                    <Loader2 size={12} className="animate-spin text-[#6800FF]" />
                    <span className="font-semibold text-slate-700">{refreshing ? "Pulling new replies…" : "Finding new threads…"}</span>
                    {total > 0 && <span className="text-slate-400 tabular-nums">{done}/{total}</span>}
                    {!refreshing && (p.threadsPersisted || 0) > 0 && <span className="text-slate-400">· {p.threadsPersisted} new</span>}
                    {rateMs > 1500 && <span className="text-amber-600">· waiting on Smartlead</span>}
                  </div>
                  {total > 0 && (
                    <div className="h-1 mt-1 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-[#6800FF] rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg transition-colors disabled:opacity-60 shadow-sm"
                >
                  <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
                  {syncing ? "Starting…" : stuck ? "Resync (stalled)" : "Sync emails"}
                </button>
              </div>
            );
          })()}
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        <aside className="w-64 shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
          <div className="p-3 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 px-2">Status</p>
              <div className="space-y-0.5">
                <SidebarItem label="All threads" count={data?.total ?? 0} active={!unreadOnly} onClick={() => setUnreadOnly(false)} />
                <SidebarItem label="Unread" count={data?.unreadCount ?? 0} active={unreadOnly} onClick={() => setUnreadOnly(true)} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setCategoriesOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700"
                >
                  {categoriesOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Categories
                  {categories.size > 0 && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#6800FF] text-white text-[9px] tabular-nums">{categories.size}</span>
                  )}
                </button>
                {categories.size > 0 && (
                  <button
                    onClick={() => setCategories(new Set())}
                    className="text-[10px] font-semibold text-slate-400 hover:text-red-600"
                  >
                    Clear
                  </button>
                )}
              </div>
              {categoriesOpen && (
              <div className="space-y-0.5">
                {(data?.facets.categories ?? []).length === 0 && (
                  <p className="text-[11px] text-slate-400 px-2 py-1">No categories yet</p>
                )}
                {(data?.facets.categories ?? []).map((c) => {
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
                      className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                        checked ? "bg-[#f0e6ff] text-[#6800FF] font-semibold" : "text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        <span className={`shrink-0 w-3.5 h-3.5 rounded border flex items-center justify-center ${
                          checked ? "bg-[#6800FF] border-[#6800FF] text-white" : "border-slate-300 bg-white"
                        }`}>
                          {checked && <Check size={10} />}
                        </span>
                        <span className="truncate">{c.key}</span>
                      </span>
                      <span className={`text-[10px] tabular-nums shrink-0 ${checked ? "text-[#6800FF]" : "text-slate-400"}`}>{c.count}</span>
                    </button>
                  );
                })}
              </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setClientsOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700"
                >
                  {clientsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Clients
                  {client !== "all" && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#6800FF] text-white text-[9px]">1</span>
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
              {clientsOpen && (
              <div className="space-y-0.5">
                <SidebarItem
                  label="All clients"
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
                            isClientActive ? "bg-[#f0e6ff] text-[#6800FF] font-semibold" : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <span className="truncate">{cli.name}</span>
                          <span className={`text-[10px] tabular-nums shrink-0 ${isClientActive ? "text-[#6800FF]" : "text-slate-400"}`}>{cli.count}</span>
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
                                  isActive ? "bg-[#6800FF] text-white font-semibold" : "text-slate-600 hover:bg-slate-50"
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
          </div>
        </aside>

        <section className="w-[380px] shrink-0 border-r border-slate-200 bg-white flex flex-col">
          <div className="px-3 pt-3 pb-1 flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-slate-900">Inbox</h2>
            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh inbox"
              aria-label="Refresh inbox"
              className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-60"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin text-[#6800FF]" : "text-slate-500"} />
            </button>
          </div>
          <div className="px-3 pb-2.5 border-b border-slate-200">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lead, company, subject…"
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading && filteredThreads.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-sm text-slate-400">
                <Loader2 size={14} className="animate-spin mr-2" /> Loading…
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
                            ? "bg-[#f0e6ff] border-l-[#6800FF]"
                            : flashing
                              ? "border-l-emerald-400 bg-emerald-50/40"
                              : "border-l-transparent hover:bg-slate-50"
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-[#6800FF] border-[#6800FF] text-white"
                              : "bg-white border-slate-200 text-slate-400"
                          }`}
                          aria-hidden
                        >
                          <AvatarIcon size={15} />
                        </div>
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
                                  title="Remove category — syncs to Smartlead"
                                  aria-label="Remove category"
                                >
                                  ×
                                </span>
                              </span>
                            )}
                            {t.campaignName && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 truncate max-w-[200px]" title={t.campaignName}>
                                <Megaphone size={10} className="text-slate-400 shrink-0" />
                                <span className="truncate">{t.campaignName}</span>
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
            <ThreadView
              thread={selectedThread}
              messages={threadData?.messages || []}
              loading={threadLoading}
              onBack={() => setSelectedKey(null)}
              availableCategories={data?.availableCategories || []}
              onChangeCategory={async (categoryId, categoryName) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "set-category", categoryId, categoryName }),
                });
                if (!res.ok) {
                  const j = await res.json().catch(() => ({}));
                  throw new Error(j.error || "Failed to update Smartlead");
                }
                setData((prev) => prev ? {
                  ...prev,
                  threads: prev.threads.map((t) => t.threadKey === selectedKey ? { ...t, category: categoryName } : t),
                } : prev);
                setThreadData((prev) => prev && prev.thread ? { ...prev, thread: { ...prev.thread, category: categoryName } } : prev);
              }}
              onClearCategory={async () => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "clear-category" }),
                });
                if (!res.ok) {
                  const j = await res.json().catch(() => ({}));
                  throw new Error(j.error || "Failed to clear in Smartlead");
                }
                setData((prev) => prev ? {
                  ...prev,
                  threads: prev.threads.map((t) => t.threadKey === selectedKey ? { ...t, category: "" } : t),
                } : prev);
                setThreadData((prev) => prev && prev.thread ? { ...prev, thread: { ...prev.thread, category: "" } } : prev);
              }}
              onForceRefresh={async () => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}?actor=${encodeURIComponent(user.email)}&force=1`, { cache: "no-store" });
                const json = await res.json();
                if (!res.ok) throw new Error(json.error || "Refresh failed");
                if (json.thread) {
                  setThreadData(json);
                  setData((prev) => prev ? {
                    ...prev,
                    threads: prev.threads.map((t) => t.threadKey === selectedKey
                      ? { ...t, category: json.thread.category ?? "" }
                      : t),
                  } : prev);
                }
              }}
              onReply={async (replyBody, cc, bcc) => {
                if (!user?.email || !selectedKey) return;
                const [leadId, campaignId] = selectedKey.split(":");
                const res = await fetch(`/api/inbox/thread/${leadId}/${campaignId}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ actor: user.email, action: "reply", body: replyBody, cc, bcc }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || "Failed to send reply");
                if (Array.isArray(json.messages)) {
                  setThreadData((prev) => prev ? { ...prev, messages: json.messages } : prev);
                }
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

function SidebarItem({ label, count, active, onClick, hideCount }: { label: string; count: number; active: boolean; onClick: () => void; hideCount?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
        active ? "bg-[#f0e6ff] text-[#6800FF] font-semibold" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className="truncate">{label}</span>
      {!hideCount && count > 0 && (
        <span className={`text-[10px] tabular-nums shrink-0 ml-2 ${active ? "text-[#6800FF]" : "text-slate-400"}`}>{count}</span>
      )}
    </button>
  );
}

function ThreadView({
  thread,
  messages,
  loading,
  onBack,
  availableCategories,
  onChangeCategory,
  onClearCategory,
  onForceRefresh,
  onReply,
}: {
  thread: Thread | null;
  messages: Message[];
  loading: boolean;
  onBack: () => void;
  availableCategories: { id: number; name: string; description: string }[];
  onChangeCategory: (categoryId: number, categoryName: string) => Promise<void>;
  onClearCategory: () => Promise<void>;
  onForceRefresh: () => Promise<void>;
  onReply: (body: string, cc: string, bcc: string) => Promise<void>;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [updatingCategory, setUpdatingCategory] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [forceRefreshing, setForceRefreshing] = useState(false);
  if (!thread) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
        {loading ? <><Loader2 size={14} className="animate-spin mr-2" /> Loading thread…</> : "Thread unavailable"}
      </div>
    );
  }
  const name = prettyName(thread.leadFirstName, thread.leadLastName, thread.leadEmail);
  const cat = categoryStyle(thread.category);
  async function pick(c: { id: number; name: string }) {
    setUpdateError("");
    setUpdatingCategory(true);
    try {
      await onChangeCategory(c.id, c.name);
      setPickerOpen(false);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to update category");
    } finally {
      setUpdatingCategory(false);
    }
  }
  async function clearCat() {
    setUpdateError("");
    setUpdatingCategory(true);
    try {
      await onClearCategory();
      setPickerOpen(false);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to clear category");
    } finally {
      setUpdatingCategory(false);
    }
  }
  const threadSubject = (messages.find((m) => m.subject)?.subject || thread.lastReplySubject || "").replace(/^(re:|fwd:)\s*/i, "");
  const avatarBg = avatarGradient(thread.leadFirstName + thread.leadLastName + thread.leadEmail);
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <header className="px-6 pt-5 pb-4 border-b border-slate-200">
        <div className="flex items-start gap-4">
          <button onClick={onBack} className="lg:hidden p-1 rounded text-slate-400 hover:bg-slate-100 shrink-0" aria-label="Back">
            <ChevronLeft size={16} />
          </button>
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold text-white shadow-sm shrink-0"
            style={{ background: avatarBg }}
          >
            {initials(thread.leadFirstName, thread.leadLastName, thread.leadEmail)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-slate-900 truncate leading-tight">{name}</h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              <a href={`mailto:${thread.leadEmail}`} className="hover:text-[#6800FF]">{thread.leadEmail}</a>
              {(thread.leadCompany || thread.leadTitle) && <span className="text-slate-300"> · </span>}
              {thread.leadCompany}
              {thread.leadTitle && <span className="text-slate-400"> · {thread.leadTitle}</span>}
            </p>
          </div>
          <div className="shrink-0 flex flex-col items-end gap-1.5">
            <p className="text-[11px] text-slate-400 tabular-nums" title={new Date(thread.lastReplyAt).toLocaleString()}>{fmtThreadTime(thread.lastReplyAt)}</p>
            <button
              onClick={async () => {
                setUpdateError("");
                setForceRefreshing(true);
                try { await onForceRefresh(); }
                catch (e) { setUpdateError(e instanceof Error ? e.message : "Refresh failed"); }
                finally { setForceRefreshing(false); }
              }}
              disabled={forceRefreshing}
              className="inline-flex items-center gap-1 text-[11px] font-semibold rounded-md px-2 py-1 border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              title="Force-refresh category from Smartlead"
            >
              <RefreshCw size={10} className={forceRefreshing ? "animate-spin" : ""} />
              Sync
            </button>
            <div className="relative">
              <button
                onClick={() => setPickerOpen((v) => !v)}
                disabled={updatingCategory || availableCategories.length === 0}
                className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-md px-2 py-1 border transition-colors hover:opacity-90 disabled:opacity-60 ${cat.bg} ${cat.text} ${cat.border}`}
                title="Change category — syncs to Smartlead"
              >
                {updatingCategory && <Loader2 size={10} className="animate-spin" />}
                {thread.category || "Set category"}
                <ChevronDown size={11} />
              </button>
              {pickerOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setPickerOpen(false)} />
                  <div className="absolute z-40 right-0 mt-1 w-64 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                    {thread.category && (
                      <button
                        onClick={() => void clearCat()}
                        className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-rose-50 text-rose-700 border-b border-slate-100"
                      >
                        <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-rose-300 bg-rose-50 text-rose-600">
                          ×
                        </span>
                        <span className="flex-1 truncate font-medium">Clear category (no category)</span>
                      </button>
                    )}
                    {availableCategories.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-slate-400">No categories configured in Smartlead.</p>
                    ) : (
                      availableCategories.map((c) => {
                        const s = categoryStyle(c.name);
                        const selected = thread.category === c.name;
                        return (
                          <button
                            key={c.id}
                            onClick={() => void pick(c)}
                            className={`w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-slate-50 ${selected ? "bg-slate-50" : ""}`}
                          >
                            <span className={`inline-flex items-center justify-center w-4 h-4 rounded-full border ${selected ? `${s.bg} ${s.text} ${s.border}` : "border-slate-200 bg-white text-transparent"}`}>
                              <Check size={10} />
                            </span>
                            <span className="flex-1 truncate font-medium text-slate-700">{c.name}</span>
                            <span className={`w-2 h-2 rounded-full ${s.bg.replace("50", "400").replace("100", "400")}`} />
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
            {updateError && <span className="text-[10px] text-rose-600 max-w-[200px] text-right">{updateError}</span>}
          </div>
        </div>
        {(threadSubject || thread.campaignName) && (
          <div className="mt-3 pl-15 flex items-center gap-2 flex-wrap">
            {threadSubject && <h3 className="text-sm font-semibold text-slate-800 truncate">{threadSubject}</h3>}
            {thread.campaignName && (
              <span className="text-[10px] font-medium text-slate-500 bg-slate-100 rounded px-1.5 py-0.5 truncate max-w-[200px]" title={thread.campaignName}>
                {thread.campaignName}
              </span>
            )}
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto bg-slate-50/40">
        <div className="max-w-3xl mx-auto px-6 py-6 space-y-3">
          {loading && messages.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-sm text-slate-400">
              <Loader2 size={14} className="animate-spin mr-2" /> Loading messages…
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">No messages in this thread yet.</div>
          ) : (
            messages.map((m, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const stripSubject = (s: string) => (s || "").replace(/^(re:|fwd:)\s*/i, "").trim();
              const showSubject = !prev || stripSubject(m.subject) !== stripSubject(prev.subject);
              const isLast = idx === messages.length - 1;
              return <MessageCard key={m.messageId} message={m} showSubject={showSubject} defaultExpanded={isLast} />;
            })
          )}
        </div>
      </div>

      <ReplyComposer leadEmail={thread.leadEmail} onReply={onReply} />
    </div>
  );
}

function ReplyComposer({ leadEmail, onReply }: { leadEmail: string; onReply: (body: string, cc: string, bcc: string) => Promise<void> }) {
  const [body, setBody] = useState("");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const canSend = body.trim().length > 0 && !sending;

  async function send() {
    if (!canSend) return;
    setError("");
    setSending(true);
    try {
      await onReply(body.trim(), cc.trim(), bcc.trim());
      setBody("");
      setCc("");
      setBcc("");
      setShowCcBcc(false);
      setSent(true);
      setTimeout(() => setSent(false), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send reply");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="border-t border-slate-200 bg-white px-6 py-3">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-[11px] text-slate-400">
            Reply to <span className="font-medium text-slate-600">{leadEmail || "lead"}</span>
          </p>
          <button onClick={() => setShowCcBcc((v) => !v)} className="text-[11px] font-medium text-slate-400 hover:text-[#6800FF]">
            {showCcBcc ? "Hide Cc/Bcc" : "Cc/Bcc"}
          </button>
        </div>
        {showCcBcc && (
          <div className="grid grid-cols-2 gap-2 mb-2">
            <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc (comma-separated)" className="px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
            <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder="Bcc (comma-separated)" className="px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          </div>
        )}
        <div className="relative">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void send(); } }}
            rows={3}
            placeholder="Write your reply…"
            className="w-full px-3 py-2.5 pr-3 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#6800FF]/25 focus:border-[#6800FF] resize-none"
          />
        </div>
        <div className="flex items-center justify-between mt-2">
          <div className="text-[11px]">
            {error ? (
              <span className="inline-flex items-center gap-1 text-rose-600"><X size={12} /> {error}</span>
            ) : sent ? (
              <span className="inline-flex items-center gap-1 text-emerald-600"><Check size={12} /> Reply sent</span>
            ) : (
              <span className="text-slate-400">⌘/Ctrl + Enter to send</span>
            )}
          </div>
          <button
            onClick={send}
            disabled={!canSend}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] rounded-lg hover:bg-[#5800DD] disabled:opacity-50 transition-colors"
          >
            {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageCard({ message, showSubject, defaultExpanded }: { message: Message; showSubject?: boolean; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(!!defaultExpanded);
  const isReply = (message.type || "").toUpperCase() === "REPLY";
  const fmtTime = (iso: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const subject = (message.subject || "").trim();
  const previewText = (message.body || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hasBody = !!message.body;

  return (
    <div className={`rounded-xl bg-white border ${isReply ? "border-emerald-200/70" : "border-slate-200"} shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden`}>
      {/* Top row: direction tag + subject (if shown) + time */}
      <div className="px-5 pt-4 pb-2 flex items-start gap-2">
        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${
          isReply ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
        }`}>
          {isReply ? <ArrowDownRight size={10} /> : <ArrowUpRight size={10} />}
          {isReply ? "Reply" : "Sent"}
        </span>
        {showSubject && subject ? (
          <h3 className="text-[14px] font-semibold text-slate-900 leading-snug truncate flex-1 min-w-0" title={subject}>{subject}</h3>
        ) : (
          <span className="flex-1" />
        )}
        <span className="text-[11px] text-slate-400 tabular-nums shrink-0 whitespace-nowrap">{fmtTime(message.time)}</span>
      </div>

      {/* From / To rows */}
      <div className="px-5 pb-2 space-y-1">
        <div className="flex items-center gap-2 text-[12px]">
          <Mail size={11} className="text-slate-400 shrink-0" />
          <span className="font-semibold text-slate-700 truncate" title={message.fromEmail}>{message.fromEmail || "(unknown)"}</span>
        </div>
        {message.toEmail && (
          <div className="flex items-center gap-2 text-[12px] text-slate-500 pl-[18px]">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">To:</span>
            <span className="truncate" title={message.toEmail}>{message.toEmail}</span>
          </div>
        )}
      </div>

      {/* Body — preview or full */}
      <div className="px-5 pb-3 pt-2">
        {hasBody ? (
          expanded ? (
            <div
              className="prose prose-sm max-w-none text-[13.5px] leading-[1.65] text-slate-700 [&_a]:text-[#6800FF] [&_a]:underline [&_p]:my-2.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
              dangerouslySetInnerHTML={{ __html: message.body }}
            />
          ) : (
            <p className="text-[13px] text-slate-600 line-clamp-2 leading-relaxed">{previewText || "(no preview)"}</p>
          )
        ) : (
          <p className="text-xs text-slate-400 italic">No body content.</p>
        )}
      </div>

      {/* Expand / collapse toggle */}
      {hasBody && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="w-full py-2 border-t border-slate-100 hover:bg-slate-50 flex items-center justify-center text-slate-400 hover:text-[#6800FF] transition-colors"
          aria-label={expanded ? "Collapse message" : "Expand message"}
          title={expanded ? "Collapse" : "Show full email"}
        >
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}
    </div>
  );
}
