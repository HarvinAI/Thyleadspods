"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Loader2, Mail, MailOpen, RefreshCw, ChevronDown, ChevronRight, Megaphone, Check, Inbox, Send } from "lucide-react";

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
};

type InboxMessageRow = {
  type: string;
  subject?: string;
  body?: string;
  fromEmail?: string;
  toEmail?: string;
  time?: string | null;
  createdAt?: string | null;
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
  if (c.includes("meeting") || c.includes("follow"))    return { bg: "bg-violet-50",  text: "text-violet-700",  border: "border-violet-200" };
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

export default function ClientInbox({ projectId }: { projectId: string }) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [configured, setConfigured] = useState(false);
  const [campaignsLoading, setCampaignsLoading] = useState(true);
  const [campaignsError, setCampaignsError] = useState("");

  const [campaignFilter, setCampaignFilter] = useState<"all" | number>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [categoryFilters, setCategoryFilters] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  const [threads, setThreads] = useState<InboxThreadRow[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState("");
  const [threadsTotal, setThreadsTotal] = useState(0);
  const [threadsUnread, setThreadsUnread] = useState(0);
  const [threadsCampaignFacet, setThreadsCampaignFacet] = useState<CampaignFacet[]>([]);
  const [availableCategories, setAvailableCategories] = useState<LeadCategory[]>([]);

  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<InboxMessageRow[]>([]);
  const [threadMessagesLoading, setThreadMessagesLoading] = useState(false);

  const [categoriesSectionOpen, setCategoriesSectionOpen] = useState(true);
  const [campaignsSectionOpen, setCampaignsSectionOpen] = useState(true);

  const [refreshTick, setRefreshTick] = useState(0);
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set());
  const [newCount, setNewCount] = useState(0);
  const prevReplyRef = useRef<Map<string, string> | null>(null);
  const filterSigRef = useRef<string>("");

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

  const loadThreads = useCallback(async () => {
    if (!projectId) return;
    setThreadsLoading(true);
    setThreadsError("");
    try {
      const qs = new URLSearchParams({ projectId });
      if (campaignFilter !== "all") qs.set("campaign", String(campaignFilter));
      if (search.trim()) qs.set("q", search.trim());
      if (unreadOnly) qs.set("unread", "1");
      qs.set("limit", "150");
      const res = await fetch(`/api/portal/inbox?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setThreadsError(json.error || "Failed to load replies"); return; }
      setThreads(json.threads || []);
      setThreadsTotal(json.total || 0);
      setThreadsUnread(json.unreadCount || 0);
      setThreadsCampaignFacet(json.campaigns || []);
      setAvailableCategories(json.availableCategories || []);
    } catch (e) {
      setThreadsError(e instanceof Error ? e.message : "Network error");
    } finally {
      setThreadsLoading(false);
    }
  }, [projectId, campaignFilter, search, unreadOnly]);

  useEffect(() => { void loadThreads(); }, [loadThreads, refreshTick]);

  useEffect(() => {
    if (!projectId) return;
    const t = setInterval(() => { void loadThreads(); }, 10_000);
    const onVisible = () => { if (document.visibilityState === "visible") void loadThreads(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [projectId, loadThreads]);

  useEffect(() => {
    const next = new Map<string, string>();
    for (const t of threads) if (t.lastReplyAt) next.set(t.threadKey, t.lastReplyAt);
    const sig = `${projectId}|${campaignFilter}|${Array.from(categoryFilters).sort().join(",")}|${unreadOnly}|${search}`;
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
  }, [threads, projectId, campaignFilter, categoryFilters, unreadOnly, search]);

  const loadThreadMessages = useCallback(async (key: string) => {
    setSelectedThreadKey(key);
    setThreadMessagesLoading(true);
    try {
      const [leadIdStr, campaignIdStr] = key.split(":");
      const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) return;
      setThreadMessages(json.messages || []);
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
      setThreadMessagesLoading(false);
    }
  }, [projectId, threads]);

  const setThreadCategory = useCallback(async (key: string, categoryId: number, categoryName: string) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, action: "set-category", categoryId, categoryName }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || "Failed to update category");
    setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: categoryName } : t));
  }, [projectId, threads]);

  const clearThreadCategory = useCallback(async (key: string) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, action: "clear-category" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || "Failed to remove category");
    setThreads((prev) => prev.map((t) => t.threadKey === key ? { ...t, category: "" } : t));
  }, [projectId]);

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

  const replyToThread = useCallback(async (key: string, replyBody: string, cc: string, bcc: string) => {
    const [leadIdStr, campaignIdStr] = key.split(":");
    const res = await fetch(`/api/portal/inbox/thread/${leadIdStr}/${campaignIdStr}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, action: "reply", body: replyBody, cc, bcc }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || "Failed to send reply");
    if (Array.isArray(json.messages)) setThreadMessages(json.messages);
  }, [projectId]);

  const threadCountByCampaignId = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of threadsCampaignFacet) m.set(c.id, c.count);
    return m;
  }, [threadsCampaignFacet]);

  const categoryFacet = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of threads) {
      const k = t.category?.trim();
      if (!k) continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return Array.from(m.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  }, [threads]);

  const visibleThreads = useMemo(() => {
    if (categoryFilters.size === 0) return threads;
    return threads.filter((t) => categoryFilters.has(t.category || ""));
  }, [threads, categoryFilters]);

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
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center">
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
          title="Sync all emails from Smartlead"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg transition-colors disabled:opacity-60 shadow-sm"
        >
          <RefreshCw size={13} className={syncing ? "animate-spin" : ""} /> {syncing ? "Syncing all emails…" : "Sync emails"}
        </button>
      </header>

      <div className="flex min-h-[calc(100vh-180px)] max-h-[calc(100vh-120px)]">
        <aside className="w-56 shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
          <div className="p-3 space-y-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5 px-2">Status</p>
              <div className="space-y-0.5">
                <SidebarItem label="All threads" count={threadsTotal} active={!unreadOnly} onClick={() => setUnreadOnly(false)} />
                <SidebarItem label="Unread" count={threadsUnread} active={unreadOnly} onClick={() => setUnreadOnly(true)} />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5 px-2">
                <button
                  onClick={() => setCategoriesSectionOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700"
                >
                  {categoriesSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Categories
                  {categoryFilters.size > 0 && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#6800FF] text-white text-[9px] tabular-nums">{categoryFilters.size}</span>
                  )}
                </button>
                {categoryFilters.size > 0 && (
                  <button onClick={() => setCategoryFilters(new Set())} className="text-[10px] font-semibold text-slate-400 hover:text-red-600">Clear</button>
                )}
              </div>
              {categoriesSectionOpen && (
                <div className="space-y-0.5">
                  {categoryFacet.length === 0 && <p className="text-[11px] text-slate-400 px-2 py-1">No categories yet</p>}
                  {categoryFacet.map((c) => {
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
                  onClick={() => setCampaignsSectionOpen((v) => !v)}
                  className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-700"
                >
                  {campaignsSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  Campaigns
                  {campaignFilter !== "all" && (
                    <span className="ml-1 px-1.5 py-px rounded-full bg-[#6800FF] text-white text-[9px]">1</span>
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
                          active ? "bg-[#6800FF] text-white font-semibold" : "text-slate-700 hover:bg-slate-50"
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

        <section className="w-[400px] shrink-0 border-r border-slate-200 bg-white flex flex-col">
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
                className="w-full pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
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
                {search || unreadOnly || categoryFilters.size > 0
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
                              : unread ? "bg-violet-50 border-violet-200 text-[#6800FF]" : "bg-white border-slate-200 text-slate-400"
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
                              <span className={`inline-flex items-center gap-0.5 text-[10.5px] font-semibold rounded-md pl-1.5 pr-0.5 py-0.5 border ${cat.bg} ${cat.text} ${cat.border}`}>
                                {t.category}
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

        <section className="flex-1 bg-slate-50/40 min-w-0 flex flex-col">
          {selectedThread ? (
            <ThreadView
              thread={selectedThread}
              messages={threadMessages}
              loading={threadMessagesLoading}
              onBack={() => { setSelectedThreadKey(null); setThreadMessages([]); }}
              availableCategories={availableCategories}
              onChangeCategory={(categoryId, categoryName) => setThreadCategory(selectedThread.threadKey, categoryId, categoryName)}
              onClearCategory={() => clearThreadCategory(selectedThread.threadKey)}
              onReply={(replyBody, cc, bcc) => replyToThread(selectedThread.threadKey, replyBody, cc, bcc)}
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
        active ? "bg-[#f0e6ff] text-[#6800FF] font-semibold" : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span className="truncate">{label}</span>
      <span className={`text-[10px] tabular-nums shrink-0 ${active ? "text-[#6800FF]" : "text-slate-400"}`}>{count}</span>
    </button>
  );
}

function EmptyThreadPane() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-8 py-12">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#6800FF] to-[#9F5BFF] text-white flex items-center justify-center shadow-lg shadow-[#6800FF]/20 mb-4">
        <Inbox size={28} />
      </div>
      <p className="text-[14px] font-bold text-slate-800">Pick a reply to read the full conversation</p>
      <p className="text-[12px] text-slate-500 mt-1 max-w-md">
        Filter by campaign, category, or read state from the left, then open any thread to see every message.
      </p>
    </div>
  );
}

function ThreadView({ thread, messages, loading, onBack, availableCategories, onChangeCategory, onClearCategory, onReply }: {
  thread: InboxThreadRow;
  messages: InboxMessageRow[];
  loading: boolean;
  onBack: () => void;
  availableCategories: LeadCategory[];
  onChangeCategory: (categoryId: number, categoryName: string) => Promise<void>;
  onClearCategory: () => Promise<void>;
  onReply: (body: string, cc: string, bcc: string) => Promise<void>;
}) {
  const fullName = prettyName(thread.leadFirstName, thread.leadLastName, thread.leadEmail);
  const cat = categoryStyle(thread.category);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState("");

  async function pick(c: LeadCategory) {
    setUpdateError("");
    setUpdating(true);
    try {
      await onChangeCategory(c.id, c.name);
      setPickerOpen(false);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to update");
    } finally {
      setUpdating(false);
    }
  }

  async function clearCat() {
    setUpdateError("");
    setUpdating(true);
    try {
      await onClearCategory();
      setPickerOpen(false);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : "Failed to remove");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <button onClick={onBack} className="lg:hidden p-1.5 -ml-1 rounded text-slate-400 hover:bg-slate-100" title="Back">
            <X size={15} />
          </button>
          <div className="shrink-0 w-10 h-10 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center text-[13px] font-bold uppercase">
            {(fullName.charAt(0) || "?").toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[15px] font-bold text-slate-900 truncate">{fullName}</h3>
              <div className="relative">
                <button
                  onClick={() => setPickerOpen((v) => !v)}
                  disabled={updating || availableCategories.length === 0}
                  className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 border transition-colors hover:opacity-90 disabled:opacity-60 ${cat.bg} ${cat.text} ${cat.border}`}
                  title={availableCategories.length === 0 ? "No categories configured" : "Change category"}
                >
                  {updating && <Loader2 size={9} className="animate-spin" />}
                  {thread.category || "Set category"}
                  <ChevronDown size={10} />
                </button>
                {pickerOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPickerOpen(false)} />
                    <div className="absolute z-40 left-0 mt-1 w-64 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                      {thread.category && (
                        <button
                          onClick={() => void clearCat()}
                          className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 hover:bg-rose-50 text-rose-700 border-b border-slate-100"
                        >
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-rose-300 bg-rose-50 text-rose-600">
                            ×
                          </span>
                          <span className="flex-1 truncate font-medium">Remove category (no category)</span>
                        </button>
                      )}
                      {availableCategories.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-400">No categories configured.</p>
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
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {thread.leadEmail}
              {thread.leadCompany && <span className="text-slate-400"> · {thread.leadCompany}</span>}
              {thread.leadTitle && <span className="text-slate-400"> · {thread.leadTitle}</span>}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5 truncate flex items-center gap-1">
              <Megaphone size={9} />
              {thread.campaignName || `Campaign #${thread.campaignId}`}
            </p>
            {updateError && <p className="text-[10px] text-rose-600 mt-1">{updateError}</p>}
          </div>
        </div>
        <button onClick={onBack} className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 rounded-md transition-colors">
          <X size={12} /> Close
        </button>
      </div>

      <div className="flex-1 overflow-y-auto bg-slate-50/40 p-6 space-y-3">
        {loading && messages.length === 0 ? (
          <div className="flex items-center justify-center py-20 text-sm text-slate-500">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading messages…
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-12 text-sm text-slate-400">No messages in this thread yet.</div>
        ) : (
          messages.map((m, i) => {
            const isReply = isReplyType(m.type);
            return (
              <div
                key={i}
                className={`rounded-xl border p-4 shadow-sm ${isReply ? "bg-white border-violet-200 ring-1 ring-violet-100" : "bg-white border-slate-200"}`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-slate-900 truncate flex items-center gap-1.5">
                      <span className={`inline-block w-1.5 h-1.5 rounded-full ${isReply ? "bg-violet-500" : "bg-slate-300"}`} />
                      {isReply ? "Reply from" : "Sent to"}: <span className="font-mono text-slate-600">{isReply ? (m.fromEmail || "—") : (m.toEmail || "—")}</span>
                    </p>
                    {m.subject && <p className="text-[11px] text-slate-500 truncate mt-0.5">{isReply ? "Re: " : ""}{m.subject}</p>}
                  </div>
                  <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                    {fmtMessageTime(m.time || m.createdAt) || "—"}
                  </span>
                </div>
                <EmailBody html={m.body || ""} />
              </div>
            );
          })
        )}
      </div>

      <ReplyComposer leadEmail={thread.leadEmail || ""} onReply={onReply} />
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
      setBody(""); setCc(""); setBcc(""); setShowCcBcc(false);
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
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-[11px] text-slate-400">Reply to <span className="font-medium text-slate-600">{leadEmail || "lead"}</span></p>
        <button onClick={() => setShowCcBcc((v) => !v)} className="text-[11px] font-medium text-slate-400 hover:text-[#6800FF]">{showCcBcc ? "Hide Cc/Bcc" : "Cc/Bcc"}</button>
      </div>
      {showCcBcc && (
        <div className="grid grid-cols-2 gap-2 mb-2">
          <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc (comma-separated)" className="px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder="Bcc (comma-separated)" className="px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        </div>
      )}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void send(); } }}
        rows={3}
        placeholder="Write your reply…"
        className="w-full px-3 py-2.5 text-[13px] border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#6800FF]/25 focus:border-[#6800FF] resize-none"
      />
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
        <button onClick={send} disabled={!canSend} className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] rounded-lg hover:bg-[#5800DD] disabled:opacity-50 transition-colors">
          {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send
        </button>
      </div>
    </div>
  );
}

function EmailBody({ html }: { html: string }) {
  if (!html) return <p className="text-xs text-slate-400 italic">No body content.</p>;
  return (
    <div
      className="prose prose-sm max-w-none text-slate-700 text-[13px] leading-relaxed [&_p]:my-2 [&_a]:text-[#6800FF] [&_a]:underline"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
