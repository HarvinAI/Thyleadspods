"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Mail, Search, Loader2, RefreshCw, AlertTriangle, Globe, Server, CheckCircle2, XCircle, Flame, Megaphone, ExternalLink, Clock, CalendarCheck, ChevronDown, ChevronRight, ChevronUp, Ban, Pencil, Check, X, ArrowUpDown } from "lucide-react";

export type MailboxIssue = { code: string; label: string; severity: "error" | "warn" | "ban"; detail?: string };

export type BanInfo = { banned: boolean; provider: "google" | "microsoft" | "other" | null; reason: string };

export type WarmupInfo = {
  status: string;
  dailySent: number;
  totalSent: number;
  totalSpam: number;
  reputation: string;
  targetPerDay: number;
  dailyRampup: number;
  startDate: string | null;
  daysActive: number | null;
  estimatedCompletion: string | null;
  daysRemaining: number | null;
  progressPct: number;
  isComplete: boolean;
};

export type Mailbox = {
  id: number | string;
  fromName: string;
  fromEmail: string;
  username: string;
  domain: string;
  smtpHost: string;
  dailySent: number;
  dailyLimit: number;
  smtpOk: boolean;
  imapOk: boolean;
  warmupStatus: string;
  warmupDailySent: number;
  warmupTotalSent: number;
  warmup: WarmupInfo;
  ban: BanInfo;
  issues: MailboxIssue[];
  campaigns: { id: number; name: string; status: string }[];
};

type DomainRow = {
  domain: string;
  mailboxCount: number;
  dailyCapacity: number;
  dailySent: number;
  servers: string[];
  healthy: number;
  issues: number;
};

type ServerRow = {
  server: string;
  mailboxCount: number;
  dailyCapacity: number;
  dailySent: number;
  domains: string[];
  healthy: number;
  issues: number;
};

type MailboxesResponse = {
  configured: boolean;
  reason?: string;
  mailboxes: Mailbox[];
  domains: DomainRow[];
  servers: ServerRow[];
  campaigns: { id: number; name: string; status: string }[];
  totals: { mailboxes: number; domains: number; servers: number; healthy: number; issues: number; attention: number; warmupActive: number; warmupComplete: number; banned: number; bannedGoogle: number; bannedMicrosoft: number; unassigned?: number; dailyCapacity: number; dailySent: number };
  warming?: boolean;
  fetchedAt?: string | null;
};

type Tab = "mailboxes" | "domains" | "servers";
type SortKey = "mailbox" | "usage" | "warmup" | "health" | "campaigns";
type HealthFilter = "all" | "ok" | "issues" | "banned" | "unassigned";

const EMPTY_TOTALS = { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0, warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, unassigned: 0, dailyCapacity: 0, dailySent: 0 };

// Selection and expansion are keyed off this rather than the address alone, so two
// accounts that somehow share a from-address never toggle as one.
function rowKey(m: Mailbox): string {
  const id = m.id === undefined || m.id === null ? "" : String(m.id);
  return id || m.fromEmail;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function ClientMailboxes({ projectId, clientName, actorEmail }: { projectId: string; clientName: string; actorEmail: string }) {
  const [data, setData] = useState<MailboxesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("mailboxes");
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState<string>("");
  const [serverFilter, setServerFilter] = useState<string>("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [forceRefreshing, setForceRefreshing] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("mailbox");
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Daily-limit edits live here rather than inside each row so a bulk update can
  // reflect across every selected row without a full refetch.
  const [limitOverrides, setLimitOverrides] = useState<Record<string, number>>({});
  const [bulkLimit, setBulkLimit] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");

  const fetchData = useCallback(async (opts?: { force?: boolean }) => {
    if (opts?.force) setForceRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ projectId });
      if (actorEmail) qs.set("actor", actorEmail);
      if (opts?.force) qs.set("force", "1");
      const res = await fetch(`/api/portal/mailboxes?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok && res.status !== 503) { setError(json.error || "Failed to load mailboxes"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setForceRefreshing(false);
    }
  }, [projectId, actorEmail]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!data?.warming) return;
    const t = setTimeout(() => { void fetchData(); }, 4000);
    return () => clearTimeout(t);
  }, [data?.warming, data?.fetchedAt, fetchData]);

  const lastSyncedLabel = useMemo(() => {
    if (!data?.fetchedAt) return "";
    const d = new Date(data.fetchedAt);
    if (!Number.isFinite(d.getTime())) return "";
    return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }, [data?.fetchedAt]);

  const mailboxes = data?.mailboxes || [];
  const domains = data?.domains || [];
  const servers = data?.servers || [];
  const totals = data?.totals || EMPTY_TOTALS;

  const limitOf = useCallback((m: Mailbox) => limitOverrides[rowKey(m)] ?? m.dailyLimit, [limitOverrides]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = mailboxes.filter((m) => {
      if (domainFilter && m.domain !== domainFilter) return false;
      if (serverFilter && m.smtpHost !== serverFilter) return false;
      const hasIssue = (m.issues?.length ?? 0) > 0;
      const isBanned = !!m.ban?.banned;
      const isUnassigned = (m.campaigns?.length ?? 0) === 0;
      if (healthFilter === "ok" && (hasIssue || isBanned)) return false;
      if (healthFilter === "issues" && !hasIssue && !isBanned) return false;
      if (healthFilter === "banned" && !isBanned) return false;
      if (healthFilter === "unassigned" && !isUnassigned) return false;
      if (q) {
        const hay = `${m.fromEmail} ${m.fromName} ${m.domain} ${m.smtpHost} ${m.campaigns.map((c) => c.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const usage = (m: Mailbox) => { const lim = limitOf(m); return lim > 0 ? m.dailySent / lim : 0; };
    // Lower score = worse, so ascending sort surfaces the mailboxes needing work first.
    const health = (m: Mailbox) => (m.ban?.banned ? 0 : (m.issues?.length ?? 0) > 0 ? 1 : m.smtpOk && m.imapOk ? 3 : 2);
    const sorted = [...rows].sort((a, b) => {
      switch (sortKey) {
        case "usage": return usage(a) - usage(b);
        case "warmup": return (a.warmup?.progressPct ?? 0) - (b.warmup?.progressPct ?? 0);
        case "health": return health(a) - health(b);
        case "campaigns": return (a.campaigns?.length ?? 0) - (b.campaigns?.length ?? 0);
        default: return (a.fromEmail || "").localeCompare(b.fromEmail || "");
      }
    });
    return sortAsc ? sorted : sorted.reverse();
  }, [mailboxes, search, domainFilter, serverFilter, healthFilter, sortKey, sortAsc, limitOf]);

  const domainOptions = useMemo(() => [...new Set(mailboxes.map((m) => m.domain).filter(Boolean))].sort(), [mailboxes]);
  const serverOptions = useMemo(() => [...new Set(mailboxes.map((m) => m.smtpHost).filter((s) => s && s !== "—"))].sort(), [mailboxes]);

  const visibleKeys = useMemo(() => filtered.map(rowKey), [filtered]);
  const allVisibleSelected = visibleKeys.length > 0 && visibleKeys.every((k) => selected.has(k));
  const toggleAll = () => setSelected((prev) => {
    const next = new Set(prev);
    if (allVisibleSelected) visibleKeys.forEach((k) => next.delete(k));
    else visibleKeys.forEach((k) => next.add(k));
    return next;
  });
  const toggleOne = (key: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const toggleExpanded = (key: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const selectedRows = useMemo(() => filtered.filter((m) => selected.has(rowKey(m))), [filtered, selected]);

  // Smartlead exposes one account at a time, so a bulk change is a sequence of
  // single writes. Partial success is reported rather than swallowed.
  async function applyBulkLimit() {
    const n = Math.max(0, Math.floor(Number(bulkLimit)));
    if (!Number.isFinite(n) || !bulkLimit) { setBulkMsg("Enter a daily limit"); return; }
    const targets = selectedRows.filter((m) => m.id !== undefined && m.id !== "" && String(m.id) !== m.fromEmail);
    if (targets.length === 0) { setBulkMsg("None of the selected mailboxes can be edited"); return; }
    setBulkBusy(true); setBulkMsg("");
    let ok = 0;
    const failed: string[] = [];
    for (const m of targets) {
      try {
        const res = await fetch("/api/admin/mailboxes/daily-limit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: actorEmail, accountId: m.id, dailyLimit: n }),
        });
        const j = await res.json();
        if (!res.ok) { failed.push(m.fromEmail); continue; }
        ok++;
        setLimitOverrides((prev) => ({ ...prev, [rowKey(m)]: Number(j.dailyLimit ?? n) }));
      } catch { failed.push(m.fromEmail); }
    }
    setBulkBusy(false);
    setBulkMsg(failed.length === 0 ? `Updated ${ok} mailbox${ok === 1 ? "" : "es"}` : `Updated ${ok}, failed ${failed.length}`);
    if (failed.length === 0) { setBulkLimit(""); setSelected(new Set()); }
  }

  const showAttentionBanner = (totals.attention ?? 0) > 0;

  const healthyCount = Math.max(0, (totals.mailboxes ?? 0) - (totals.attention ?? 0) - (totals.banned ?? 0));

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      {/* ── Header ── */}
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center shrink-0"><Mail size={18} /></span>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-slate-900 leading-tight">Mailboxes</h2>
            <p className="text-[11.5px] text-slate-500 truncate">Sending infrastructure for {clientName}{lastSyncedLabel && <span className="text-slate-400"> · synced {lastSyncedLabel}</span>}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, domain, server…"
              className="w-56 pl-8 pr-2 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:bg-white focus:ring-2 focus:ring-[#C94C1E]/10"
            />
          </div>
          <button
            onClick={() => fetchData({ force: true })}
            disabled={loading || forceRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 rounded-lg transition-colors"
            title="Bypass cache and pull the latest mailboxes"
          >
            {forceRefreshing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {forceRefreshing ? "Syncing…" : "Sync"}
          </button>
          <button onClick={() => fetchData()} disabled={loading || forceRefreshing} className="inline-flex items-center justify-center w-9 h-9 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh (uses 3-min cache)">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* ── KPI strip — each card is also the fastest way to filter the table ── */}
      <div className="px-5 py-3.5 border-b border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTab icon={Flame}        tone="violet"  label="Daily capacity" value={totals.dailyCapacity} sub={`${totals.dailySent.toLocaleString()} sent today`} />
        <StatTab icon={CheckCircle2} tone="emerald" label="Healthy"        value={healthyCount} active={healthFilter === "ok"} onClick={() => { setTab("mailboxes"); setHealthFilter(healthFilter === "ok" ? "all" : "ok"); }} />
        <StatTab icon={AlertTriangle} tone="amber"  label="Need attention" value={totals.attention} active={healthFilter === "issues"} onClick={() => { setTab("mailboxes"); setHealthFilter(healthFilter === "issues" ? "all" : "issues"); }} />
        <StatTab icon={Ban}          tone="rose"    label="Blocked / Banned" value={totals.banned} active={healthFilter === "banned"} onClick={() => { setTab("mailboxes"); setHealthFilter(healthFilter === "banned" ? "all" : "banned"); }} />
      </div>

      {/* ── Tab nav ── */}
      <div className="px-5 py-2.5 border-b border-slate-100 flex items-center gap-1.5 flex-wrap">
        {([["mailboxes", "Mailboxes", Mail, totals.mailboxes], ["domains", "Domains", Globe, totals.domains], ["servers", "Servers", Server, totals.servers]] as const).map(([key, label, Icon, count]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${tab === key ? "bg-[#C94C1E] text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <Icon size={13} /> {label}
            <span className={`text-[11px] tabular-nums ${tab === key ? "text-white/75" : "text-slate-400"}`}>{count.toLocaleString()}</span>
          </button>
        ))}
      </div>

      {(totals.banned ?? 0) > 0 && (
        <button
          type="button"
          onClick={() => { setHealthFilter("issues"); setTab("mailboxes"); }}
          className="w-full px-5 py-2 text-left bg-rose-50 border-b border-rose-200 flex items-center gap-2 hover:bg-rose-100 transition-colors group"
        >
          <Ban size={13} className="text-rose-700 shrink-0" />
          <span className="text-[12.5px] font-bold text-rose-900">{totals.banned} mailbox{totals.banned === 1 ? "" : "es"} banned by provider</span>
          {totals.bannedGoogle > 0 && <span className="text-[11px] text-rose-800">· Google {totals.bannedGoogle}</span>}
          {totals.bannedMicrosoft > 0 && <span className="text-[11px] text-rose-800">· Microsoft {totals.bannedMicrosoft}</span>}
          <span className="ml-auto text-[11px] font-semibold text-rose-700 group-hover:underline shrink-0">View →</span>
        </button>
      )}
      {showAttentionBanner && (
        <button
          type="button"
          onClick={() => { setHealthFilter("issues"); setTab("mailboxes"); }}
          className="w-full px-5 py-2 text-left bg-amber-50 border-b border-amber-200 flex items-center gap-2 hover:bg-amber-100 transition-colors group"
        >
          <AlertTriangle size={13} className="text-amber-700 shrink-0" />
          <span className="text-[12.5px] font-bold text-amber-900">{totals.attention} mailbox{totals.attention === 1 ? "" : "es"} need attention</span>
          <span className="ml-auto text-[11px] font-semibold text-amber-700 group-hover:underline shrink-0">View →</span>
        </button>
      )}
      {data && data.configured === false && (
        <div className="m-4 p-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
          <AlertTriangle size={13} />
          Mailboxes are not configured on the server.
        </div>
      )}
      {data && data.configured && (data.campaigns?.length ?? 0) === 0 && (
        <div className="m-4 p-3 text-[12px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg">
          No campaigns linked to this client yet. Attach campaign IDs from the Campaign Details tab so we can surface their mailboxes here.
        </div>
      )}

      <div className="min-h-[calc(100vh-340px)] max-h-[calc(100vh-200px)] overflow-auto">
        {loading && mailboxes.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400">
            <Loader2 size={14} className="animate-spin mr-2" /> Loading mailboxes…
          </div>
        ) : error ? (
          <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
        ) : tab === "mailboxes" ? (
          <div>
            {/* ── Toolbar: every filter, the sort and the row count in one bar ── */}
            <div className="sticky top-0 z-20 bg-white border-b border-slate-200">
              <div className="px-4 py-2.5 flex items-center gap-2 flex-wrap">
                <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
                  {(["all", "ok", "issues", "banned", "unassigned"] as const).map((s) => {
                    const active = healthFilter === s;
                    const count = s === "all" ? totals.mailboxes
                      : s === "ok" ? healthyCount
                      : s === "issues" ? (totals.attention ?? 0)
                      : s === "banned" ? (totals.banned ?? 0)
                      : (totals.unassigned ?? 0);
                    const lbl = s === "all" ? "All" : s === "ok" ? "Healthy" : s === "issues" ? "Issues" : s === "banned" ? "Blocked" : "Unassigned";
                    return (
                      <button
                        key={s}
                        onClick={() => setHealthFilter(s)}
                        className={`px-2.5 py-1.5 rounded-md text-[11.5px] font-semibold transition-all inline-flex items-center gap-1.5 ${active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                      >
                        {lbl}
                        <span className={`tabular-nums text-[10.5px] ${active ? "text-slate-400" : "text-slate-400"}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>

                <FilterSelect icon={Globe} value={domainFilter} onChange={setDomainFilter} options={domainOptions} allLabel="All domains" />
                <FilterSelect icon={Server} value={serverFilter} onChange={setServerFilter} options={serverOptions} allLabel="All servers" />

                <div className="inline-flex items-center gap-1 ml-auto">
                  <span className="text-[11px] text-slate-400 tabular-nums mr-1">
                    {filtered.length === mailboxes.length ? `${mailboxes.length} mailboxes` : `${filtered.length} of ${mailboxes.length}`}
                  </span>
                  <div className="relative">
                    <ArrowUpDown size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <select
                      value={sortKey}
                      onChange={(e) => setSortKey(e.target.value as SortKey)}
                      className="appearance-none pl-7 pr-7 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 focus:outline-none focus:border-[#C94C1E] cursor-pointer"
                    >
                      <option value="mailbox">Sort: Mailbox</option>
                      <option value="health">Sort: Health</option>
                      <option value="usage">Sort: Usage</option>
                      <option value="warmup">Sort: Warm-up</option>
                      <option value="campaigns">Sort: Campaigns</option>
                    </select>
                    <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  </div>
                  <button
                    onClick={() => setSortAsc((v) => !v)}
                    title={sortAsc ? "Ascending — click for descending" : "Descending — click for ascending"}
                    className="w-8 h-[30px] inline-flex items-center justify-center text-slate-500 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    {sortAsc ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {(domainFilter || serverFilter || healthFilter !== "all" || search) && (
                    <button
                      onClick={() => { setDomainFilter(""); setServerFilter(""); setHealthFilter("all"); setSearch(""); }}
                      className="inline-flex items-center gap-1 px-2.5 h-[30px] text-[11.5px] font-semibold text-slate-500 hover:text-[#C94C1E] hover:bg-[#FEF3EE] rounded-lg"
                    >
                      <X size={12} /> Clear
                    </button>
                  )}
                </div>
              </div>

              {/* ── Bulk bar — appears in place, never as a hidden menu ── */}
              {selected.size > 0 && (
                <div className="px-4 py-2 bg-[#FEF3EE] border-t border-[#FDDECB] flex items-center gap-2 flex-wrap">
                  <span className="text-[12px] font-bold text-[#832F13]">{selected.size} selected</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-[11.5px] text-slate-600">Set daily limit</span>
                  <input
                    type="number"
                    min={0}
                    value={bulkLimit}
                    onChange={(e) => setBulkLimit(e.target.value.replace(/[^0-9]/g, ""))}
                    placeholder="e.g. 30"
                    className="w-20 px-2 py-1 text-[12px] bg-white border border-[#FBBA93] rounded-md focus:outline-none focus:border-[#C94C1E]"
                  />
                  <button
                    onClick={applyBulkLimit}
                    disabled={bulkBusy || !bulkLimit}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 rounded-md"
                  >
                    {bulkBusy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} Apply
                  </button>
                  {bulkMsg && <span className="text-[11.5px] text-slate-600">{bulkMsg}</span>}
                  <button onClick={() => { setSelected(new Set()); setBulkMsg(""); }} className="ml-auto text-[11.5px] font-semibold text-slate-500 hover:text-slate-800">Clear selection</button>
                </div>
              )}

              {/* ── Column header ── */}
              {filtered.length > 0 && (
                <div className="px-4 py-2 bg-slate-50/70 border-t border-slate-100 flex items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAll}
                    title="Select all shown"
                    className="w-3.5 h-3.5 rounded border-slate-300 text-[#C94C1E] focus:ring-[#C94C1E]/30 cursor-pointer shrink-0"
                  />
                  <span className="flex-1 min-w-[220px]">Mailbox</span>
                  <span className="w-[104px] shrink-0 hidden lg:block">Health</span>
                  <span className="w-[150px] shrink-0 hidden md:block">Warm-up</span>
                  <span className="w-[92px] shrink-0 hidden xl:block">Campaigns</span>
                  <span className="w-[132px] shrink-0 text-right">Today / limit</span>
                  <span className="w-5 shrink-0" />
                </div>
              )}
            </div>

            {filtered.length === 0 ? (
              <EmptyState />
            ) : (
              <ul className="divide-y divide-slate-100">
                {filtered.map((m) => (
                  <PortalMailboxRow
                    key={rowKey(m)}
                    m={m}
                    actorEmail={actorEmail}
                    limit={limitOf(m)}
                    onLimitChange={(v) => setLimitOverrides((prev) => ({ ...prev, [rowKey(m)]: v }))}
                    selected={selected.has(rowKey(m))}
                    onSelect={() => toggleOne(rowKey(m))}
                    open={expanded.has(rowKey(m))}
                    onToggle={() => toggleExpanded(rowKey(m))}
                    onFilterDomain={(d) => { setDomainFilter(d); }}
                    onFilterServer={(s) => { setServerFilter(s); }}
                  />
                ))}
              </ul>
            )}
          </div>
        ) : tab === "domains" ? (
          domains.length === 0 ? <EmptyState /> : (
            <ul className="divide-y divide-slate-100">
              {domains.map((d) => (
                <li key={d.domain} className="px-5 py-3 hover:bg-slate-50 transition-colors flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                    <Globe size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[13.5px] font-semibold text-slate-900 font-mono truncate">{d.domain}</p>
                      <HealthSummary healthy={d.healthy} issues={d.issues} />
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {d.mailboxCount} mailbox{d.mailboxCount === 1 ? "" : "es"}
                      {d.servers.length > 0 && <span className="ml-1">· {d.servers.filter((s) => s && s !== "—").join(", ") || "—"}</span>}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12px] text-slate-700 tabular-nums">{d.dailySent.toLocaleString()} / {d.dailyCapacity.toLocaleString()}</p>
                    <p className="text-[10px] text-slate-400">today / daily cap</p>
                  </div>
                  <button
                    onClick={() => { setDomainFilter(d.domain); setTab("mailboxes"); }}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md shrink-0"
                    title="See mailboxes on this domain"
                  >
                    View
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          servers.length === 0 ? <EmptyState /> : (
            <ul className="divide-y divide-slate-100">
              {servers.map((s) => (
                <li key={s.server} className="px-5 py-3 hover:bg-slate-50 transition-colors flex items-center gap-4">
                  <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <Server size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[13.5px] font-semibold text-slate-900 font-mono truncate">{s.server}</p>
                      <HealthSummary healthy={s.healthy} issues={s.issues} />
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {s.mailboxCount} mailbox{s.mailboxCount === 1 ? "" : "es"}
                      {s.domains.length > 0 && <span className="ml-1">· {s.domains.slice(0, 3).join(", ")}{s.domains.length > 3 ? ` +${s.domains.length - 3}` : ""}</span>}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12px] text-slate-700 tabular-nums">{s.dailySent.toLocaleString()} / {s.dailyCapacity.toLocaleString()}</p>
                    <p className="text-[10px] text-slate-400">today / daily cap</p>
                  </div>
                  <button
                    onClick={() => { setServerFilter(s.server); setTab("mailboxes"); }}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md shrink-0"
                    title="See mailboxes on this server"
                  >
                    View
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </section>
  );
}

function FilterSelect({ icon: Icon, value, onChange, options, allLabel }: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  allLabel: string;
}) {
  if (options.length === 0) return null;
  const active = !!value;
  return (
    <div className="relative">
      <Icon size={12} className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${active ? "text-[#C94C1E]" : "text-slate-400"}`} />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`appearance-none pl-7 pr-7 py-1.5 max-w-[190px] text-[11.5px] font-semibold rounded-lg border cursor-pointer focus:outline-none focus:border-[#C94C1E] ${active ? "bg-[#FEF3EE] border-[#FBBA93] text-[#832F13]" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"}`}
      >
        <option value="">{allLabel}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
      <ChevronDown size={11} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  );
}

// The portal's table row. The admin /mailboxes page still uses MailboxRow below —
// this one is denser, keeps warm-up and the limit editor on the surface, and only
// puts the long-form detail behind the expander.
function PortalMailboxRow({ m, actorEmail, limit, onLimitChange, selected, onSelect, open, onToggle, onFilterDomain, onFilterServer }: {
  m: Mailbox;
  actorEmail?: string;
  limit: number;
  onLimitChange: (v: number) => void;
  selected: boolean;
  onSelect: () => void;
  open: boolean;
  onToggle: () => void;
  onFilterDomain: (d: string) => void;
  onFilterServer: (s: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const banned = !!m.ban?.banned;
  const hasIssues = (m.issues?.length ?? 0) > 0;
  const healthy = m.smtpOk && m.imapOk;
  const capPct = limit > 0 ? Math.min(100, Math.round((m.dailySent / limit) * 100)) : 0;
  const canEdit = !!actorEmail && m.id !== undefined && m.id !== "" && String(m.id) !== m.fromEmail;
  const w = m.warmup;
  const wStatus = (w?.status || "").toLowerCase();

  async function save() {
    const n = Math.max(0, Math.floor(Number(draft)));
    if (!Number.isFinite(n)) { setErr("Enter a number"); return; }
    setSaving(true); setErr("");
    try {
      const res = await fetch("/api/admin/mailboxes/daily-limit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, accountId: m.id, dailyLimit: n }),
      });
      const j = await res.json();
      if (!res.ok) { setErr(j.error || "Failed"); return; }
      onLimitChange(Number(j.dailyLimit ?? n));
      setEditing(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setSaving(false); }
  }

  return (
    <li className={`transition-colors ${banned ? "bg-rose-50/50" : selected ? "bg-[#FEF3EE]/60" : "hover:bg-slate-50/70"}`}>
      <div className="px-4 py-2.5 flex items-center gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          className="w-3.5 h-3.5 rounded border-slate-300 text-[#C94C1E] focus:ring-[#C94C1E]/30 cursor-pointer shrink-0"
        />

        {/* Mailbox identity */}
        <div className="flex-1 min-w-[220px] flex items-center gap-2.5 min-w-0">
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${banned ? "bg-rose-100 text-rose-700" : hasIssues ? "bg-amber-50 text-amber-600" : "bg-[#FEF3EE] text-[#C94C1E]"}`}>
            {banned ? <Ban size={14} /> : <Mail size={14} />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-semibold text-slate-900 truncate">{m.fromEmail}</span>
              {banned && (
                <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 shrink-0" title={m.ban.reason}>
                  <Ban size={8} /> Banned
                </span>
              )}
              {hasIssues && !banned && (
                <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 shrink-0">
                  <AlertTriangle size={8} /> {m.issues.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px] text-slate-400 mt-0.5 min-w-0">
              {m.fromName && <><span className="truncate max-w-[120px]">{m.fromName}</span><span className="text-slate-300">·</span></>}
              <button onClick={() => onFilterDomain(m.domain)} className="truncate hover:text-[#C94C1E] hover:underline" title={`Filter to ${m.domain}`}>{m.domain || "—"}</button>
              {m.smtpHost && m.smtpHost !== "—" && (
                <>
                  <span className="text-slate-300 hidden sm:inline">·</span>
                  <button onClick={() => onFilterServer(m.smtpHost)} className="truncate font-mono hover:text-[#C94C1E] hover:underline hidden sm:inline" title={`Filter to ${m.smtpHost}`}>{m.smtpHost}</button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Health */}
        <div className="w-[104px] shrink-0 hidden lg:flex items-center gap-1">
          <HealthChip label="SMTP" ok={m.smtpOk} />
          <HealthChip label="IMAP" ok={m.imapOk} />
        </div>

        {/* Warm-up — surfaced inline instead of living behind the expander */}
        <div className="w-[150px] shrink-0 hidden md:block">
          {w && (w.status || w.startDate) ? (
            <>
              <div className="flex items-center justify-between gap-1 mb-1">
                <span className={`inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider ${w.isComplete ? "text-emerald-700" : wStatus === "paused" || wStatus === "disabled" ? "text-amber-700" : "text-sky-700"}`}>
                  <Flame size={9} /> {w.isComplete ? "Complete" : wStatus || "—"}
                </span>
                <span className="text-[10px] font-semibold text-slate-500 tabular-nums">{w.progressPct}%</span>
              </div>
              <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
                <div className={`h-full rounded-full ${w.isComplete ? "bg-[#3F7D62]" : "bg-[#D9A441]"}`} style={{ width: `${Math.max(w.progressPct, 2)}%` }} />
              </div>
              <p className="text-[9.5px] text-slate-400 mt-1 truncate">
                {w.isComplete ? `${w.totalSent.toLocaleString()} sent total`
                  : w.daysRemaining != null ? `${w.daysRemaining}d left · ${w.dailySent}/${w.targetPerDay} today`
                  : `${w.dailySent}/${w.targetPerDay} today`}
              </p>
            </>
          ) : (
            <span className="text-[10.5px] text-slate-300">No warm-up</span>
          )}
        </div>

        {/* Campaigns */}
        <div className="w-[92px] shrink-0 hidden xl:block">
          {m.campaigns.length > 0 ? (
            <button
              onClick={onToggle}
              title={m.campaigns.map((c) => c.name).join("\n")}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#C94C1E]"
            >
              <Megaphone size={10} /> {m.campaigns.length}
              <span className="font-normal text-slate-400">campaign{m.campaigns.length === 1 ? "" : "s"}</span>
            </button>
          ) : (
            <span className="text-[10.5px] text-slate-300">Unassigned</span>
          )}
        </div>

        {/* Today / limit */}
        <div className="w-[132px] shrink-0 text-right">
          {editing ? (
            <div className="flex items-center justify-end gap-1">
              <input
                autoFocus
                type="number"
                min={0}
                value={draft}
                onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") { setEditing(false); setErr(""); } }}
                className="w-14 px-1.5 py-1 text-[12px] text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#C94C1E]"
              />
              <button onClick={save} disabled={saving} title="Save" className="w-6 h-6 rounded-md bg-[#C94C1E] text-white flex items-center justify-center disabled:opacity-50">
                {saving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
              </button>
              <button onClick={() => { setEditing(false); setErr(""); }} title="Cancel" className="w-6 h-6 rounded-md text-slate-400 hover:bg-slate-100 flex items-center justify-center"><X size={11} /></button>
            </div>
          ) : (
            <div className="flex items-baseline justify-end gap-1">
              <span className="text-[14px] font-bold text-slate-900 tabular-nums leading-none">{m.dailySent.toLocaleString()}</span>
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">/ {limit.toLocaleString()}</span>
              {canEdit && (
                <button
                  onClick={() => { setDraft(String(limit)); setEditing(true); setErr(""); }}
                  title="Edit daily sending limit (syncs to the sending platform)"
                  className="ml-0.5 text-slate-300 hover:text-[#C94C1E] transition-colors self-center"
                >
                  <Pencil size={10} />
                </button>
              )}
            </div>
          )}
          {err ? (
            <p className="text-[9.5px] text-rose-600 mt-0.5">{err}</p>
          ) : limit > 0 && (
            <div className="mt-1.5 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full ${capPct >= 90 ? "bg-[#9E4B42]" : capPct >= 60 ? "bg-[#D9A441]" : "bg-[#3F7D62]"}`} style={{ width: `${Math.max(capPct, 3)}%` }} />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggle}
          className="w-5 shrink-0 text-slate-300 hover:text-slate-700"
          title={open ? "Hide detail" : "Show detail"}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
      </div>

      {open && (
        <div className="px-4 pb-3.5 pl-[52px] space-y-2.5">
          {hasIssues && (
            <ul className="flex items-center gap-1 flex-wrap">
              {m.issues.map((iss) => {
                const cls = iss.severity === "ban" ? "bg-rose-100 text-rose-800 border-rose-300 font-semibold"
                  : iss.severity === "error" ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-amber-50 text-amber-800 border-amber-200";
                const Icon = iss.severity === "ban" ? Ban : iss.severity === "error" ? XCircle : AlertTriangle;
                return (
                  <li key={iss.code} title={iss.detail || ""} className={`inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded border ${cls}`}>
                    <Icon size={9} /> {iss.label}
                  </li>
                );
              })}
            </ul>
          )}
          {m.campaigns.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {m.campaigns.map((c) => (
                <a
                  key={c.id}
                  href={`https://app.smartlead.ai/app/email-campaign/${c.id}/analytics`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={c.name}
                  className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 hover:text-[#C94C1E] hover:bg-[#FEF3EE] max-w-[220px]"
                >
                  <span className={`w-1 h-1 rounded-full shrink-0 ${c.status === "active" ? "bg-[#3F7D62]" : c.status === "paused" ? "bg-[#D9A441]" : "bg-slate-400"}`} />
                  <span className="truncate">{c.name}</span>
                  <ExternalLink size={8} className="text-slate-400 shrink-0" />
                </a>
              ))}
            </div>
          )}
          {w && <WarmupPanel w={w} />}
        </div>
      )}
    </li>
  );
}

export function MailboxRow({ m, projectLabel, projectHref, actorEmail, editableLimit }: { m: Mailbox; projectLabel?: string; projectHref?: string; actorEmail?: string; editableLimit?: boolean }) {
  const [open, setOpen] = useState(false);
  const [limitOverride, setLimitOverride] = useState<number | null>(null);
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitDraft, setLimitDraft] = useState("");
  const [savingLimit, setSavingLimit] = useState(false);
  const [limitErr, setLimitErr] = useState("");
  const effectiveLimit = limitOverride ?? m.dailyLimit;
  const canEditLimit = !!editableLimit && !!actorEmail && m.id !== undefined && m.id !== "" && String(m.id) !== m.fromEmail;
  const healthy = m.smtpOk && m.imapOk;
  const banned = !!m.ban?.banned;
  const hasIssues = (m.issues?.length ?? 0) > 0;
  const capPct = effectiveLimit > 0 ? Math.min(100, Math.round((m.dailySent / effectiveLimit) * 100)) : 0;

  async function saveLimit() {
    const n = Math.max(0, Math.floor(Number(limitDraft)));
    if (!Number.isFinite(n)) { setLimitErr("Enter a number"); return; }
    setSavingLimit(true); setLimitErr("");
    try {
      const res = await fetch("/api/admin/mailboxes/daily-limit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, accountId: m.id, dailyLimit: n }),
      });
      const j = await res.json();
      if (!res.ok) { setLimitErr(j.error || "Failed"); return; }
      setLimitOverride(Number(j.dailyLimit ?? n));
      setEditingLimit(false);
    } catch (e) { setLimitErr(e instanceof Error ? e.message : "Network error"); }
    finally { setSavingLimit(false); }
  }
  const w = m.warmup;
  const wStatus = (w?.status || "").toLowerCase();
  const warmupBadge = w?.isComplete
    ? { cls: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "warmup · complete" }
    : wStatus === "paused" || wStatus === "disabled" || wStatus === "off"
    ? { cls: "bg-amber-50 text-amber-800 border-amber-200", label: `warmup · ${wStatus}` }
    : wStatus
    ? { cls: "bg-sky-50 text-sky-700 border-sky-200", label: `warmup · ${wStatus}` }
    : null;
  const banProviderLabel = m.ban?.provider === "google" ? "Google" : m.ban?.provider === "microsoft" ? "Microsoft" : "Provider";
  return (
    <li className={`hover:bg-slate-50 transition-colors ${banned ? "bg-rose-50/40" : ""}`}>
      <div className="px-5 py-3 flex items-start gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-1 text-slate-400 hover:text-slate-700 shrink-0"
          title={open ? "Collapse" : "Expand details"}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${banned ? "bg-rose-100 text-rose-700 ring-2 ring-rose-300" : hasIssues ? "bg-rose-50 text-rose-600" : healthy ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-amber-50 text-amber-600"}`}>
          {banned ? <Ban size={16} /> : <Mail size={16} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {m.fromName && <p className="text-[13.5px] font-semibold text-slate-900 truncate">{m.fromName}</p>}
            <p className={`text-[12.5px] font-mono ${m.fromName ? "text-slate-500" : "text-slate-900 font-semibold"} truncate`}>{m.fromEmail}</p>
            {banned && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-rose-100 text-rose-800 border-rose-300" title={m.ban.reason}>
                <Ban size={9} /> Banned · {banProviderLabel}
              </span>
            )}
            <HealthChip label="SMTP" ok={m.smtpOk} />
            <HealthChip label="IMAP" ok={m.imapOk} />
            {warmupBadge && (
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${warmupBadge.cls.replace(/border-\S+/g, "")}`} title={`Warmup: ${m.warmupDailySent} today / ${m.warmupTotalSent} total`}>
                <Flame size={9} /> {warmupBadge.label}
              </span>
            )}
            {hasIssues && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200">
                <AlertTriangle size={9} /> {m.issues.length} issue{m.issues.length === 1 ? "" : "s"}
              </span>
            )}
            {projectLabel && (
              projectHref ? (
                <a href={projectHref} className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-[#FEF3EE] text-[#C94C1E] border-[#FBBA93] hover:bg-[#FDDECB] max-w-[200px] truncate">
                  {projectLabel}
                </a>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-[#FEF3EE] text-[#C94C1E] border-[#FBBA93] max-w-[200px] truncate">
                  {projectLabel}
                </span>
              )
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1"><Globe size={9} />{m.domain || "—"}</span>
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1 font-mono"><Server size={9} />{m.smtpHost || "—"}</span>
            {m.campaigns.length > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1"><Megaphone size={9} />{m.campaigns.length} campaign{m.campaigns.length === 1 ? "" : "s"}</span>
              </>
            )}
          </p>
          {hasIssues && (
            <ul className="mt-2 flex items-center gap-1 flex-wrap">
              {m.issues.map((iss) => {
                const cls = iss.severity === "ban"
                  ? "bg-rose-100 text-rose-800 border-rose-300 font-semibold"
                  : iss.severity === "error"
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-amber-50 text-amber-800 border-amber-200";
                const Icon = iss.severity === "ban" ? Ban : iss.severity === "error" ? XCircle : AlertTriangle;
                return (
                  <li key={iss.code} title={iss.detail || ""} className={`inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded border ${cls}`}>
                    <Icon size={9} />
                    {iss.label}
                  </li>
                );
              })}
            </ul>
          )}
          {m.campaigns.length > 0 && (
            <div className="mt-2 flex items-center gap-1 flex-wrap">
              {m.campaigns.slice(0, 4).map((c) => (
                <a
                  key={c.id}
                  href={`https://app.smartlead.ai/app/email-campaign/${c.id}/analytics`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={c.name}
                  className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 hover:text-[#C94C1E] hover:bg-[#FEF3EE] max-w-[200px]"
                >
                  <span className={`w-1 h-1 rounded-full shrink-0 ${c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-slate-400"}`} />
                  <span className="truncate">{c.name}</span>
                  <ExternalLink size={8} className="text-slate-400 shrink-0" />
                </a>
              ))}
              {m.campaigns.length > 4 && (
                <span className="text-[10.5px] text-slate-400">+{m.campaigns.length - 4}</span>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 text-right min-w-[132px] pl-2">
          {editingLimit ? (
            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              <input
                autoFocus
                type="number"
                min={0}
                value={limitDraft}
                onChange={(e) => setLimitDraft(e.target.value.replace(/[^0-9]/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") void saveLimit(); if (e.key === "Escape") { setEditingLimit(false); setLimitErr(""); } }}
                className="w-16 px-1.5 py-1 text-[12px] text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#C94C1E]"
              />
              <button onClick={saveLimit} disabled={savingLimit} title="Save daily limit" className="w-6 h-6 rounded-md bg-[#C94C1E] text-white flex items-center justify-center disabled:opacity-50">
                {savingLimit ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              </button>
              <button onClick={() => { setEditingLimit(false); setLimitErr(""); }} title="Cancel" className="w-6 h-6 rounded-md text-slate-400 hover:bg-slate-100 flex items-center justify-center"><X size={12} /></button>
            </div>
          ) : (
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="text-[16px] font-extrabold text-slate-900 tabular-nums leading-none">{m.dailySent.toLocaleString()}</span>
              <span className="text-[12px] font-semibold text-slate-400 tabular-nums">/ {effectiveLimit.toLocaleString()}</span>
              {canEditLimit && (
                <button onClick={(e) => { e.stopPropagation(); setLimitDraft(String(effectiveLimit)); setEditingLimit(true); setLimitErr(""); }} title="Edit daily sending limit (syncs to the sending platform)" className="text-slate-300 hover:text-[#C94C1E] transition-colors self-center"><Pencil size={11} /></button>
              )}
            </div>
          )}
          <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400 mt-1">{limitErr ? <span className="text-rose-600 normal-case tracking-normal font-medium">{limitErr}</span> : "sent today / daily limit"}</p>
          {effectiveLimit > 0 && (
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${capPct >= 90 ? "bg-rose-500" : capPct >= 60 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.max(capPct, 4)}%` }} />
            </div>
          )}
        </div>
      </div>
      {open && w && (
        <div className="px-5 pb-4 pl-[68px]">
          <WarmupPanel w={w} />
        </div>
      )}
    </li>
  );
}

function WarmupPanel({ w }: { w: WarmupInfo }) {
  if (!w.status && !w.startDate) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11.5px] text-slate-500">
        No warm-up data reported for this mailbox.
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-slate-200 bg-gradient-to-br from-slate-50 to-white px-3.5 py-3">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
          <Flame size={11} className="text-orange-500" /> Warm-up progress
        </div>
        {w.reputation && (
          <span className="text-[10.5px] text-slate-500">Reputation: <span className="font-semibold text-slate-700">{w.reputation}{/^\d+(\.\d+)?$/.test(w.reputation) ? "%" : ""}</span></span>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11.5px]">
        <WarmupCell icon={Clock} label="Started" value={formatDate(w.startDate)} sub={w.daysActive != null ? `${w.daysActive} day${w.daysActive === 1 ? "" : "s"} ago` : undefined} />
        <WarmupCell icon={CalendarCheck} label="Est. completion" value={w.isComplete ? "Completed" : formatDate(w.estimatedCompletion)} sub={w.isComplete ? undefined : w.daysRemaining != null ? `${w.daysRemaining} day${w.daysRemaining === 1 ? "" : "s"} left` : undefined} />
        <WarmupCell icon={Flame} label="Today" value={`${w.dailySent.toLocaleString()} / ${w.targetPerDay.toLocaleString()}`} sub={w.dailyRampup > 0 ? `Ramp +${w.dailyRampup}/day` : undefined} />
        <WarmupCell icon={Mail} label="Total sent" value={w.totalSent.toLocaleString()} sub={w.totalSpam > 0 ? `${w.totalSpam.toLocaleString()} spam` : undefined} />
      </div>
      <div className="mt-3">
        <div className="flex items-center justify-between text-[10.5px] text-slate-500 mb-1">
          <span>Progress</span>
          <span className="font-semibold text-slate-700 tabular-nums">{w.progressPct}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full ${w.isComplete ? "bg-emerald-500" : w.progressPct >= 80 ? "bg-sky-500" : w.progressPct >= 40 ? "bg-[#C94C1E]" : "bg-orange-500"}`}
            style={{ width: `${w.progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function WarmupCell({ icon: Icon, label, value, sub }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <Icon size={10} /> {label}
      </div>
      <p className="text-[12.5px] font-semibold text-slate-800 mt-0.5 tabular-nums">{value}</p>
      {sub && <p className="text-[10px] text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function HealthChip({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span
      title={ok ? `${label} connection healthy` : `${label} connection failing`}
      className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-md ${ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ok ? "bg-emerald-500" : "bg-rose-500"}`} />
      {label}
    </span>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-20 text-sm text-slate-400">
      <Mail size={28} className="text-slate-300 mx-auto mb-2" />
      No mailboxes match these filters.
    </div>
  );
}

function StatTab({ icon: Icon, label, value, sub, tone, active, onClick }: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: number;
  sub?: string;
  tone: "violet" | "sky" | "amber" | "emerald" | "rose";
  active?: boolean;
  onClick?: () => void;
}) {
  const cls =
    tone === "violet" ? "bg-[#FEF3EE] text-[#C94C1E] border-[#FDDECB]" :
    tone === "sky" ? "bg-sky-50 text-sky-700 border-sky-100" :
    tone === "amber" ? "bg-amber-50 text-amber-700 border-amber-100" :
    tone === "emerald" ? "bg-emerald-50 text-emerald-700 border-emerald-100" :
    "bg-rose-50 text-rose-700 border-rose-100";
  const activeRing =
    tone === "violet" ? "ring-[#C94C1E]" :
    tone === "sky" ? "ring-sky-500" :
    tone === "amber" ? "ring-amber-500" :
    tone === "emerald" ? "ring-emerald-500" :
    "ring-rose-500";
  const inner = (
    <>
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider opacity-80">
        <Icon size={11} /> {label}
      </div>
      <p className="text-[18px] font-bold tabular-nums leading-tight mt-0.5">{value.toLocaleString()}</p>
      {sub && <p className="text-[10px] opacity-70 mt-0.5">{sub}</p>}
    </>
  );
  if (!onClick) {
    return <div className={`rounded-lg border px-3 py-2 ${cls}`}>{inner}</div>;
  }
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-lg border px-3 py-2 transition-all ${cls} ${active ? `ring-2 ring-offset-1 ${activeRing} shadow-sm` : "hover:brightness-95 cursor-pointer"}`}
    >
      {inner}
    </button>
  );
}

function HealthSummary({ healthy, issues }: { healthy: number; issues: number }) {
  if (healthy === 0 && issues === 0) return null;
  const allHealthy = issues === 0;
  const allBad = healthy === 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
        allHealthy ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
        allBad ? "bg-rose-50 text-rose-700 border-rose-200" :
        "bg-amber-50 text-amber-700 border-amber-200"
      }`}
      title={`${healthy} healthy · ${issues} with issues`}
    >
      {allHealthy ? <CheckCircle2 size={9} /> : allBad ? <XCircle size={9} /> : <AlertTriangle size={9} />}
      {allHealthy ? "healthy" : allBad ? "issues" : `${healthy}/${healthy + issues} ok`}
    </span>
  );
}
