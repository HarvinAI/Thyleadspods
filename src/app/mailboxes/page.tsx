"use client";

import { withBase } from "@/lib/base-path";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { Mail, Search, Loader2, RefreshCw, AlertTriangle, CheckCircle2, Flame, Building2, Ban, Filter, Globe, Server, ChevronDown, ChevronUp, Zap, ShieldOff, LayoutGrid, List, ExternalLink, Clock, Unlock } from "lucide-react";
import { ChannelToggle, type Channel } from "@/components/channel-toggle";
import { HeyReachPanel } from "@/components/heyreach/heyreach-panel";
import { MailboxRow, type Mailbox } from "@/components/client/client-mailboxes";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import SdrMailboxes from "@/components/enterprise/sdr/mailboxes/sdr-mailboxes";
import HeadMailboxes from "@/components/enterprise/head/mailboxes/head-mailboxes";

type ProjectRef = { projectId: string; clientName: string };

type AdminMailbox = Mailbox & { projects: ProjectRef[] };

type AdminTotals = {
  mailboxes: number;
  domains: number;
  servers: number;
  healthy: number;
  issues: number;
  attention: number;
  warmupActive: number;
  warmupComplete: number;
  banned: number;
  bannedGoogle: number;
  bannedMicrosoft: number;
  unassigned: number;
  dailyCapacity: number;
  dailySent: number;
  projects: number;
};

type AdminResponse = {
  configured: boolean;
  reason?: string;
  mailboxes: AdminMailbox[];
  projects: ProjectRef[];
  totals: AdminTotals;
  warming?: boolean;
  fetchedAt?: string | null;
};

const EMPTY_TOTALS: AdminTotals = {
  mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0,
  warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0,
  unassigned: 0, dailyCapacity: 0, dailySent: 0, projects: 0,
};

type HealthFilter = "all" | "ok" | "issues" | "banned" | "unassigned";

function providerFor(m: Mailbox): "google" | "microsoft" | "other" {
  const host = (m.smtpHost || "").toLowerCase();
  const email = (m.fromEmail || "").toLowerCase();
  if (/google|gmail|smtp\.gmail|gworkspace|workspace\.google/.test(host) || /@gmail\./.test(email)) return "google";
  if (/office365|outlook|microsoft|smtp\.office|hotmail|protection\.outlook/.test(host) || /@outlook\.|@hotmail\./.test(email)) return "microsoft";
  return "other";
}

function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function MasterMailboxesPage() {
  const { user, hydrated } = useAuth();
  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "mailboxes");

  const [data, setData] = useState<AdminResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [domainFilter, setDomainFilter] = useState<string>("");
  const [serverFilter, setServerFilter] = useState<string>("");
  const [providerFilter, setProviderFilter] = useState<"all" | "google" | "microsoft" | "other">("all");
  const [warmupFilter, setWarmupFilter] = useState<"all" | "active" | "complete" | "paused">("all");
  const [channel, setChannel] = useState<Channel>("email");
  const [banProvider, setBanProvider] = useState<"all" | "google" | "microsoft">("all");
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"cards" | "table">("table");

  const [forceRefreshing, setForceRefreshing] = useState(false);
  const [unblockedIds, setUnblockedIds] = useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem("mailbox_unblocked_ids");
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch { return new Set(); }
  });
  function markUnblocked(id: string) {
    setUnblockedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try { window.localStorage.setItem("mailbox_unblocked_ids", JSON.stringify(Array.from(next))); } catch {}
      return next;
    });
  }
  const [notifiedAt, setNotifiedAt] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem("mailbox_notified_at");
      return raw ? JSON.parse(raw) as Record<string, number> : {};
    } catch { return {}; }
  });
  function markNotified(keys: string[]) {
    const ts = Date.now();
    setNotifiedAt((prev) => {
      const next = { ...prev };
      for (const k of keys) if (k) next[k] = ts;
      try { window.localStorage.setItem("mailbox_notified_at", JSON.stringify(next)); } catch {}
      return next;
    });
  }
  const fetchData = useCallback(async (opts?: { force?: boolean }) => {
    if (!user?.email) return;
    if (opts?.force) setForceRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ actor: user.email });
      if (opts?.force) qs.set("force", "1");
      const res = await fetch(`/api/admin/mailboxes?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok && res.status !== 503) { setError(json.error || "Failed to load mailboxes"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
      setForceRefreshing(false);
    }
  }, [user?.email]);

  useEffect(() => { if (canAccess) void fetchData(); }, [canAccess, fetchData]);

  useEffect(() => {
    if (!data?.warming) return;
    const t = setTimeout(() => { void fetchData(); }, 4000);
    return () => clearTimeout(t);
  }, [data?.warming, data?.fetchedAt, fetchData]);


  const mailboxes = data?.mailboxes || [];
  const projects = data?.projects || [];
  const totals = data?.totals || EMPTY_TOTALS;

  const providerBreakdown = useMemo(() => {
    const acc = { google: 0, microsoft: 0, other: 0 };
    for (const m of mailboxes) acc[providerFor(m)]++;
    return acc;
  }, [mailboxes]);

  const domainBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of mailboxes) {
      const k = m.domain || "—";
      if (k === "—") continue;
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [mailboxes]);

  const serverBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of mailboxes) {
      const k = m.smtpHost || "—";
      if (k === "—") continue;
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  }, [mailboxes]);

  const projectBreakdown = useMemo(() => {
    const map = new Map<string, { projectId: string; label: string; value: number }>();
    for (const m of mailboxes) {
      for (const p of m.projects) {
        const key = p.projectId;
        const prev = map.get(key);
        if (prev) prev.value++;
        else map.set(key, { projectId: key, label: p.clientName, value: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [mailboxes]);

  const issueByCode = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const m of mailboxes) for (const i of m.issues || []) if (i.severity !== "ban") acc[i.code] = (acc[i.code] || 0) + 1;
    return acc;
  }, [mailboxes]);

  const utilizationPct = totals.dailyCapacity > 0 ? Math.round((totals.dailySent / totals.dailyCapacity) * 100) : 0;
  const healthyPct = totals.mailboxes > 0 ? Math.round((totals.healthy / totals.mailboxes) * 100) : 0;
  const coveragePct = totals.mailboxes > 0 ? Math.round(((totals.mailboxes - totals.unassigned) / totals.mailboxes) * 100) : 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mailboxes.filter((m) => {
      const locallyUnblocked = unblockedIds.has(String(m.id)) || unblockedIds.has(m.fromEmail);
      const hasIssue = (m.issues?.length ?? 0) > 0;
      const explicitBan = !!m.ban?.banned;
      const smtpOrImapDown = m.smtpOk === false || m.imapOk === false;
      const isBanned = (explicitBan || smtpOrImapDown) && !locallyUnblocked;
      const isUnassigned = (m.campaigns?.length ?? 0) === 0;
      if (healthFilter === "ok" && (hasIssue || isBanned)) return false;
      if (healthFilter === "issues" && !hasIssue && !isBanned) return false;
      if (healthFilter === "banned" && !isBanned) return false;
      if (healthFilter === "unassigned" && !isUnassigned) return false;
      if (banProvider !== "all" && (!isBanned || m.ban?.provider !== banProvider)) return false;
      if (providerFilter !== "all" && providerFor(m) !== providerFilter) return false;
      if (projectFilter && !m.projects.some((p) => p.projectId === projectFilter)) return false;
      if (domainFilter && m.domain !== domainFilter) return false;
      if (serverFilter && m.smtpHost !== serverFilter) return false;
      const wStatus = (m.warmup?.status || "").toLowerCase();
      if (warmupFilter === "active" && (m.warmup?.isComplete || !wStatus || ["paused", "disabled", "off"].includes(wStatus))) return false;
      if (warmupFilter === "complete" && !m.warmup?.isComplete) return false;
      if (warmupFilter === "paused" && !["paused", "disabled", "off"].includes(wStatus)) return false;
      if (q) {
        const hay = `${m.fromEmail} ${m.fromName} ${m.domain} ${m.smtpHost} ${m.projects.map((p) => p.clientName).join(" ")} ${m.campaigns.map((c) => c.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const aBan = a.ban?.banned ? 0 : 1;
      const bBan = b.ban?.banned ? 0 : 1;
      if (aBan !== bBan) return aBan - bBan;
      const aIss = (a.issues?.length ?? 0) > 0 ? 0 : 1;
      const bIss = (b.issues?.length ?? 0) > 0 ? 0 : 1;
      if (aIss !== bIss) return aIss - bIss;
      return a.fromEmail.localeCompare(b.fromEmail);
    });
  }, [mailboxes, search, healthFilter, providerFilter, projectFilter, warmupFilter, banProvider, domainFilter, serverFilter, unblockedIds]);

  const effectiveBannedCount = useMemo(() => mailboxes.reduce((n, m) => {
    const locallyUnblocked = unblockedIds.has(String(m.id)) || unblockedIds.has(m.fromEmail);
    const explicitBan = !!m.ban?.banned;
    const smtpOrImapDown = m.smtpOk === false || m.imapOk === false;
    return n + ((explicitBan || smtpOrImapDown) && !locallyUnblocked ? 1 : 0);
  }, 0), [mailboxes, unblockedIds]);

  function clearAll() {
    setHealthFilter("all"); setWarmupFilter("all"); setProjectFilter(""); setDomainFilter(""); setServerFilter(""); setBanProvider("all"); setProviderFilter("all"); setSearch("");
  }
  function clearLocalOverrides() {
    setUnblockedIds(new Set());
    setNotifiedAt({});
    try {
      window.localStorage.removeItem("mailbox_unblocked_ids");
      window.localStorage.removeItem("mailbox_notified_at");
    } catch {}
  }
  const hasAnyFilter = healthFilter !== "all" || warmupFilter !== "all" || projectFilter || domainFilter || serverFilter || banProvider !== "all" || providerFilter !== "all" || search.trim();

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Infra.</p></div>;

  if (channel === "linkedin") {
    return (
      <div className="h-full flex flex-col bg-gradient-to-b from-slate-50 to-white">
        <header className="shrink-0 px-6 pt-5 pb-3 bg-white/80 backdrop-blur border-b border-slate-200 flex items-center justify-between gap-3">
          <h1 className="text-[19px] font-bold text-slate-900 flex items-center gap-2"><Mail size={16} className="text-[#0a66c2]" /> Master Infra</h1>
          <ChannelToggle value={channel} onChange={setChannel} />
        </header>
        <div className="flex-1 overflow-auto px-6 py-4">
          <HeyReachPanel section="infra" actorEmail={user?.email || ""} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-gradient-to-b from-slate-50 to-white">
      <header className="shrink-0 px-6 pt-5 pb-3 bg-white/80 backdrop-blur border-b border-slate-200">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F2D6DA] to-[#F2D6DA] text-[#8B2E3A] inline-flex items-center justify-center"><Mail size={16} /></span>
              <div>
                <h1 className="text-[19px] font-bold text-slate-900 leading-tight">Master Infra</h1>
                <p className="text-[10.5px] text-slate-500 leading-tight">
                  Sending mailboxes · <strong className="text-slate-700">{totals.projects}</strong> client{totals.projects === 1 ? "" : "s"} ·
                  {data?.fetchedAt && <span className="ml-1">synced {fmtRelative(data.fetchedAt)}</span>}
                  {data?.warming && <span className="ml-2 inline-flex items-center gap-1 text-amber-700"><Loader2 size={9} className="animate-spin" /> refreshing…</span>}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <ChannelToggle value={channel} onChange={setChannel} />
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search email, client, domain, server…"
                className="w-80 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10"
              />
            </div>
            <button
              onClick={() => fetchData({ force: true })}
              disabled={loading || forceRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#8B2E3A] to-[#B65463] hover:from-[#70232E] hover:to-[#70232E] disabled:from-slate-300 disabled:to-slate-300 rounded-lg shadow-sm transition-all"
              title="Bypass cache and pull the latest from the sending platform"
            >
              {forceRefreshing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              {forceRefreshing ? "Syncing…" : "Sync"}
            </button>
            <button
              onClick={() => fetchData()}
              disabled={loading || forceRefreshing}
              className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60"
              title="Refresh from server cache (3-min TTL)"
            >
              <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            </button>
            {(unblockedIds.size > 0 || Object.keys(notifiedAt).length > 0) && (
              <button
                onClick={() => { clearLocalOverrides(); void fetchData({ force: true }); }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors"
                title={`Forget ${unblockedIds.size} locally-unblocked + ${Object.keys(notifiedAt).length} notified marks (e.g. from prior Retry clicks). The Banned tab will reflect the sending platform's real state again.`}
              >
                Reset local marks ({unblockedIds.size + Object.keys(notifiedAt).length})
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-auto">
        <div className="px-6 py-5 space-y-4">
          {data && data.configured === false && (
            <div className="p-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
              <AlertTriangle size={13} /> The sending platform is not configured on the server.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <HeadlineCard totals={totals} healthyPct={healthyPct} coveragePct={coveragePct} utilizationPct={utilizationPct} onFilter={setHealthFilter} />
            <NeedsAttentionCard totals={totals} issueByCode={issueByCode} onFilter={setHealthFilter} onBanProvider={(p) => { setHealthFilter("banned"); setBanProvider(p); }} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <PanelCard title="Warm-up status" icon={Flame} accentBg="bg-orange-50" accentText="text-orange-700">
              <WarmupSplit active={totals.warmupActive} complete={totals.warmupComplete} total={totals.mailboxes} onSelect={setWarmupFilter} current={warmupFilter} />
            </PanelCard>
            <PanelCard title="Provider mix" icon={Mail} accentBg="bg-[#FAEFF1]" accentText="text-[#8B2E3A]">
              <ProviderBars
                google={providerBreakdown.google}
                microsoft={providerBreakdown.microsoft}
                other={providerBreakdown.other}
                active={providerFilter}
                onSelect={(p) => setProviderFilter(p === providerFilter ? "all" : p)}
              />
            </PanelCard>
            <PanelCard title="Top domains" icon={Globe} accentBg="bg-sky-50" accentText="text-sky-700">
              <BarList items={domainBreakdown.slice(0, 5)} accent="sky" active={domainFilter} onClick={(label) => setDomainFilter(label === domainFilter ? "" : label)} />
            </PanelCard>
            <PanelCard title="Top servers" icon={Server} accentBg="bg-amber-50" accentText="text-amber-700">
              {serverBreakdown.length === 0 ? <p className="text-[11.5px] text-slate-400">No SMTP host data.</p> : <BarList items={serverBreakdown.slice(0, 5)} accent="amber" active={serverFilter} onClick={(label) => setServerFilter(label === serverFilter ? "" : label)} />}
            </PanelCard>
          </div>

          {projectBreakdown.length > 0 && (
            <PanelCard title="Spread across clients" subtitle={`${projectBreakdown.length} client${projectBreakdown.length === 1 ? "" : "s"} with assigned mailboxes`} icon={Building2} accentBg="bg-slate-100" accentText="text-slate-700">
              <ClientChips items={projectBreakdown} active={projectFilter} onClick={(id) => setProjectFilter(id === projectFilter ? "" : id)} />
            </PanelCard>
          )}

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="sticky top-0 z-10 px-4 py-2.5 border-b border-slate-200 bg-white/95 backdrop-blur flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500"><Filter size={10} /> View</span>
              {(["all", "ok", "issues", "banned", "unassigned"] as const).map((s) => {
                const active = healthFilter === s;
                const count = s === "all" ? totals.mailboxes
                  : s === "ok" ? Math.max(0, totals.mailboxes - totals.attention - effectiveBannedCount)
                  : s === "issues" ? totals.attention
                  : s === "banned" ? effectiveBannedCount
                  : totals.unassigned ?? 0;
                const lbl = s === "all" ? "All" : s === "ok" ? "Healthy" : s === "issues" ? "Issues" : s === "banned" ? "Banned" : "Unassigned";
                const activeCls = s === "banned" ? "bg-rose-600 text-white" : s === "unassigned" ? "bg-slate-700 text-white" : s === "ok" ? "bg-emerald-600 text-white" : "bg-[#8B2E3A] text-white";
                return (
                  <button
                    key={s}
                    onClick={() => { setHealthFilter(s); if (s !== "banned") setBanProvider("all"); }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? activeCls + " shadow-sm" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                  >
                    {s === "banned" && <Ban size={10} />}
                    {lbl}
                    <span className={`tabular-nums ${active ? "opacity-80" : "opacity-60"}`}>({count})</span>
                  </button>
                );
              })}
              <button
                onClick={() => setMoreFiltersOpen((o) => !o)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-slate-500 hover:bg-slate-100 rounded-md"
              >
                {moreFiltersOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />} {moreFiltersOpen ? "Hide" : "More"}
              </button>
              {hasAnyFilter && (
                <button onClick={clearAll} className="px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-50 rounded-md">Clear all</button>
              )}
              <span className="ml-auto inline-flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                {filtered.length} of {totals.mailboxes}
                <span className="w-px h-4 bg-slate-200" />
                <span className="inline-flex items-center bg-slate-100 rounded-md p-0.5">
                  <button onClick={() => setViewMode("table")} title="Table view" className={`p-1 rounded ${viewMode === "table" ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700"}`}><List size={12} /></button>
                  <button onClick={() => setViewMode("cards")} title="Card view" className={`p-1 rounded ${viewMode === "cards" ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700"}`}><LayoutGrid size={12} /></button>
                </span>
              </span>
            </div>

            {moreFiltersOpen && (
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/50 flex items-center gap-3 flex-wrap text-[11px]">
                {(healthFilter === "banned" && totals.banned > 0) && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Ban provider</span>
                    {(["all", "google", "microsoft"] as const).map((p) => {
                      const active = banProvider === p;
                      const lbl = p === "all" ? "Any" : p === "google" ? `Google (${totals.bannedGoogle})` : `Microsoft (${totals.bannedMicrosoft})`;
                      return (
                        <button key={p} onClick={() => setBanProvider(p)} className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${active ? "bg-rose-100 text-rose-800 border border-rose-300" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{lbl}</button>
                      );
                    })}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Client</span>
                  <select
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className="px-2 py-0.5 text-[10.5px] font-semibold text-slate-700 bg-white border border-slate-200 rounded focus:outline-none focus:border-[#8B2E3A]"
                  >
                    <option value="">All</option>
                    {projects.map((p) => <option key={p.projectId} value={p.projectId}>{p.clientName}</option>)}
                  </select>
                </span>
                {(domainFilter || serverFilter || projectFilter || providerFilter !== "all") && (
                  <span className="inline-flex items-center gap-1.5 ml-1">
                    {providerFilter !== "all" && <ActiveChip label={`Provider · ${providerFilter}`} onClear={() => setProviderFilter("all")} />}
                    {domainFilter && <ActiveChip label={`Domain · ${domainFilter}`} onClear={() => setDomainFilter("")} />}
                    {serverFilter && <ActiveChip label={`Server · ${serverFilter}`} onClear={() => setServerFilter("")} />}
                    {projectFilter && <ActiveChip label={`Client · ${projects.find((p) => p.projectId === projectFilter)?.clientName || projectFilter}`} onClear={() => setProjectFilter("")} />}
                  </span>
                )}
              </div>
            )}

            {loading && mailboxes.length === 0 ? (
              <div className="divide-y divide-slate-100" role="status" aria-live="polite">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="px-4 py-3.5 flex items-center gap-3">
                    <div className="skln w-8 h-8 rounded-lg shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2"><div className="skln h-3 rounded" style={{ width: `${40 + ((i * 13) % 45)}%` }} /><div className="skln h-2.5 w-1/3 rounded" /></div>
                    <div className="skln h-6 w-16 rounded-md shrink-0" />
                  </div>
                ))}
                <span className="sr-only">Loading mailboxes…</span>
              </div>
            ) : error ? (
              <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
            ) : filtered.length === 0 ? (
              <div className="text-center py-20 text-sm text-slate-400">
                <Mail size={28} className="text-slate-300 mx-auto mb-2" />
                No mailboxes match these filters.
              </div>
            ) : viewMode === "table" ? (
              <MailboxTable
                mailboxes={filtered}
                actorEmail={user?.email || ""}
                onAfterUnblock={() => fetchData({ force: true })}
                notifiedAt={notifiedAt}
                onAfterNotify={(keys) => markNotified(keys)}
                unblockedIds={unblockedIds}
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {filtered.map((m) => {
                  const primary = m.projects[0];
                  const label = primary
                    ? m.projects.length > 1
                      ? `${primary.clientName} +${m.projects.length - 1}`
                      : primary.clientName
                    : undefined;
                  const href = primary ? `/client/${encodeURIComponent(primary.projectId)}` : undefined;
                  return <MailboxRow key={m.fromEmail} m={m} projectLabel={label} projectHref={href} actorEmail={user?.email} editableLimit />;
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function HeadlineCard({ totals, healthyPct, coveragePct, utilizationPct, onFilter }: { totals: AdminTotals; healthyPct: number; coveragePct: number; utilizationPct: number; onFilter: (f: HealthFilter) => void }) {
  const segments = [
    { key: "ok" as const, label: "Healthy", value: Math.max(0, totals.mailboxes - totals.attention - totals.banned), color: "#10b981" },
    { key: "issues" as const, label: "Issues", value: totals.attention, color: "#f59e0b" },
    { key: "banned" as const, label: "Banned", value: totals.banned, color: "#f43f5e" },
    { key: "unassigned" as const, label: "Unassigned", value: totals.unassigned, color: "#94a3b8" },
  ];
  const sum = Math.max(1, segments.reduce((s, x) => s + x.value, 0));
  const safeUtil = Math.min(100, Math.max(0, utilizationPct));
  return (
    <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 shadow-sm relative overflow-hidden">
      <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-gradient-to-br from-[#F2D6DA]/40 to-[#F2D6DA]/40 blur-2xl pointer-events-none" />
      <div className="relative flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total mailboxes</p>
          <div className="flex items-baseline gap-2 mt-1">
            <p className="text-[36px] font-bold text-slate-900 tabular-nums leading-none">{totals.mailboxes.toLocaleString()}</p>
            <p className="text-[12px] text-slate-500">across {totals.projects} client{totals.projects === 1 ? "" : "s"}</p>
          </div>
          <div className="mt-4 flex h-2 w-full rounded-full overflow-hidden">
            {segments.map((s) => <div key={s.key} className="h-full transition-all" style={{ width: `${(s.value / sum) * 100}%`, background: s.color }} title={`${s.label}: ${s.value}`} />)}
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1.5">
            {segments.map((s) => (
              <button key={s.key} onClick={() => onFilter(s.key)} className="flex items-center justify-between -mx-1 px-1 py-0.5 rounded hover:bg-slate-50 transition-colors text-left" title={`Filter to ${s.label}`}>
                <span className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-700">
                  <span className="w-2 h-2 rounded-full" style={{ background: s.color }} /> {s.label}
                </span>
                <span className="tabular-nums text-[12px] font-bold text-slate-900">{s.value.toLocaleString()}</span>
              </button>
            ))}
          </div>
        </div>
        <BigDonut healthyPct={healthyPct} />
      </div>

      <div className="relative mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MiniMetric icon={Zap} label="Daily capacity" value={totals.dailyCapacity.toLocaleString()} sub={`${totals.dailySent.toLocaleString()} sent today`} progress={safeUtil} progressColor="#0ea5e9" footer={`${safeUtil}% utilization`} />
        <MiniMetric icon={CheckCircle2} label="Coverage" value={`${coveragePct}%`} sub={`${(totals.mailboxes - totals.unassigned).toLocaleString()} on campaigns`} progress={coveragePct} progressColor="#10b981" footer={`${totals.unassigned} unassigned`} />
        <MiniMetric icon={Building2} label="Infrastructure" value={`${totals.domains}`} sub={`domain${totals.domains === 1 ? "" : "s"}`} secondaryValue={`${totals.servers}`} secondaryLabel={`server${totals.servers === 1 ? "" : "s"}`} />
      </div>
    </div>
  );
}

function NeedsAttentionCard({ totals, issueByCode, onFilter, onBanProvider }: { totals: AdminTotals; issueByCode: Record<string, number>; onFilter: (f: HealthFilter) => void; onBanProvider: (p: "google" | "microsoft") => void }) {
  const hasAny = totals.banned > 0 || totals.attention > 0 || totals.unassigned > 0;
  return (
    <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[12.5px] font-bold text-slate-900 inline-flex items-center gap-1.5"><AlertTriangle size={13} className="text-amber-600" /> Needs attention</h3>
        {!hasAny && <span className="text-[10.5px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">All clear</span>}
      </div>

      {!hasAny ? (
        <div className="py-6 text-center">
          <CheckCircle2 size={28} className="text-emerald-400 mx-auto mb-1" />
          <p className="text-[12px] text-slate-500">No banned mailboxes, no failing SMTP/IMAP, and every mailbox is on a campaign.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {totals.banned > 0 && (
            <button onClick={() => onFilter("banned")} className="w-full text-left p-3 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg flex items-start gap-3 transition-colors group">
              <span className="shrink-0 w-9 h-9 rounded-md bg-rose-200/70 text-rose-700 inline-flex items-center justify-center"><Ban size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-rose-900 leading-tight">{totals.banned} banned by provider</p>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  {totals.bannedGoogle > 0 && (
                    <span onClick={(e) => { e.stopPropagation(); onBanProvider("google"); }} className="cursor-pointer inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-rose-300 text-rose-800 hover:bg-white">Google · {totals.bannedGoogle}</span>
                  )}
                  {totals.bannedMicrosoft > 0 && (
                    <span onClick={(e) => { e.stopPropagation(); onBanProvider("microsoft"); }} className="cursor-pointer inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-rose-300 text-rose-800 hover:bg-white">Microsoft · {totals.bannedMicrosoft}</span>
                  )}
                </div>
              </div>
              <ExternalLink size={11} className="text-rose-400 group-hover:text-rose-600 shrink-0" />
            </button>
          )}
          {totals.attention > 0 && (
            <button onClick={() => onFilter("issues")} className="w-full text-left p-3 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg flex items-start gap-3 transition-colors group">
              <span className="shrink-0 w-9 h-9 rounded-md bg-amber-200/70 text-amber-700 inline-flex items-center justify-center"><AlertTriangle size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-amber-900 leading-tight">{totals.attention} mailbox{totals.attention === 1 ? "" : "es"} with issues</p>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  {issueByCode.smtp > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-amber-300 text-amber-800">SMTP · {issueByCode.smtp}</span>}
                  {issueByCode.imap > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-amber-300 text-amber-800">IMAP · {issueByCode.imap}</span>}
                  {issueByCode.warmup_paused > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-amber-300 text-amber-800">Warm-up paused · {issueByCode.warmup_paused}</span>}
                  {issueByCode.warmup_reputation > 0 && <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/80 border border-amber-300 text-amber-800">Low reputation · {issueByCode.warmup_reputation}</span>}
                </div>
              </div>
              <ExternalLink size={11} className="text-amber-400 group-hover:text-amber-600 shrink-0" />
            </button>
          )}
          {totals.unassigned > 0 && (
            <button onClick={() => onFilter("unassigned")} className="w-full text-left p-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg flex items-start gap-3 transition-colors group">
              <span className="shrink-0 w-9 h-9 rounded-md bg-slate-200 text-slate-700 inline-flex items-center justify-center"><ShieldOff size={16} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-bold text-slate-800 leading-tight">{totals.unassigned} mailbox{totals.unassigned === 1 ? "" : "es"} not on any campaign</p>
                <p className="text-[10.5px] text-slate-600 mt-0.5">Sitting in your workspace — assign them in a campaign&apos;s Settings → Mailboxes.</p>
              </div>
              <ExternalLink size={11} className="text-slate-400 group-hover:text-slate-600 shrink-0" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MiniMetric({ icon: Icon, label, value, sub, progress, progressColor, footer, secondaryValue, secondaryLabel }: { icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: string; sub?: string; progress?: number; progressColor?: string; footer?: string; secondaryValue?: string; secondaryLabel?: string }) {
  return (
    <div className="bg-slate-50/70 border border-slate-100 rounded-lg p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1"><Icon size={10} /> {label}</p>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <p className="text-[18px] font-bold text-slate-900 tabular-nums leading-none">{value}</p>
        {secondaryValue && <p className="text-[11px] text-slate-500"><span className="font-bold text-slate-700">{secondaryValue}</span> {secondaryLabel}</p>}
      </div>
      {sub && <p className="text-[10.5px] text-slate-500 mt-0.5">{sub}</p>}
      {progress != null && (
        <div className="mt-2">
          <div className="h-1.5 bg-slate-200/70 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, Math.max(0, progress))}%`, background: progressColor || "#8B2E3A" }} />
          </div>
          {footer && <p className="text-[10px] text-slate-500 mt-1">{footer}</p>}
        </div>
      )}
    </div>
  );
}

function BigDonut({ healthyPct }: { healthyPct: number }) {
  const v = Math.max(0, Math.min(100, healthyPct));
  const r = 36;
  const c = 2 * Math.PI * r;
  const offset = c - (v / 100) * c;
  const color = v >= 80 ? "#10b981" : v >= 50 ? "#f59e0b" : "#f43f5e";
  return (
    <div className="relative shrink-0">
      <svg width="92" height="92" viewBox="0 0 92 92" className="-rotate-90">
        <circle cx="46" cy="46" r={r} stroke="#e2e8f0" strokeWidth="7" fill="none" />
        <circle cx="46" cy="46" r={r} stroke={color} strokeWidth="7" fill="none" strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[18px] font-bold text-slate-900 tabular-nums leading-none">{v}%</span>
        <span className="text-[9px] text-slate-500 uppercase tracking-wider mt-0.5">Healthy</span>
      </div>
    </div>
  );
}

function PanelCard({ title, subtitle, icon: Icon, accentBg, accentText, children }: { title: string; subtitle?: string; icon: React.ComponentType<{ size?: number; className?: string }>; accentBg: string; accentText: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <span className={`w-7 h-7 rounded-md ${accentBg} ${accentText} inline-flex items-center justify-center`}><Icon size={13} /></span>
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-bold text-slate-900 truncate">{title}</h3>
          {subtitle && <p className="text-[10px] text-slate-500 truncate">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function WarmupSplit({ active, complete, total, onSelect, current }: { active: number; complete: number; total: number; onSelect: (f: "all" | "active" | "complete" | "paused") => void; current: "all" | "active" | "complete" | "paused" }) {
  const pending = Math.max(0, total - active - complete);
  const safe = Math.max(1, total);
  const rows: Array<{ key: "active" | "complete" | "paused"; label: string; value: number; color: string }> = [
    { key: "active", label: "Active", value: active, color: "#f97316" },
    { key: "complete", label: "Complete", value: complete, color: "#10b981" },
    { key: "paused", label: "Off / paused", value: pending, color: "#94a3b8" },
  ];
  return (
    <>
      <div className="flex h-2 w-full rounded-full overflow-hidden">
        {rows.map((r) => <div key={r.key} style={{ width: `${(r.value / safe) * 100}%`, background: r.color }} title={`${r.label}: ${r.value}`} />)}
      </div>
      <ul className="mt-2.5 space-y-1.5">
        {rows.map((r) => {
          const isActive = current === r.key;
          return (
            <li key={r.key}>
              <button onClick={() => onSelect(isActive ? "all" : r.key)} className={`w-full flex items-center justify-between text-[11.5px] px-1 py-0.5 rounded hover:bg-slate-50 -mx-1 ${isActive ? "font-bold text-[var(--select)]" : "text-slate-700"}`}>
                <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: r.color }} /> {r.label}</span>
                <span className="tabular-nums font-bold text-slate-900">{r.value}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function ProviderBars({ google, microsoft, other, active, onSelect }: { google: number; microsoft: number; other: number; active: "all" | "google" | "microsoft" | "other"; onSelect: (p: "google" | "microsoft" | "other") => void }) {
  const total = Math.max(1, google + microsoft + other);
  const rows = [
    { key: "google" as const, label: "Google / Gmail", value: google, color: "#ea4335" },
    { key: "microsoft" as const, label: "Microsoft", value: microsoft, color: "#0078d4" },
    { key: "other" as const, label: "Other / Custom", value: other, color: "#64748b" },
  ];
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const pct = (r.value / total) * 100;
        const isActive = active === r.key;
        return (
          <li key={r.key}>
            <button onClick={() => onSelect(r.key)} className="w-full text-left group">
              <div className="flex items-center justify-between text-[11.5px] mb-1">
                <span className={`inline-flex items-center gap-1.5 ${isActive ? "font-bold text-[var(--select)]" : "text-slate-700 group-hover:text-slate-900"}`}>
                  <span className="w-2 h-2 rounded-full" style={{ background: r.color }} /> {r.label}
                </span>
                <span className="tabular-nums font-semibold text-slate-900">{r.value} <span className="text-slate-400 font-normal text-[10px]">{pct.toFixed(0)}%</span></span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: r.color }} />
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function BarList({ items, accent, active, onClick }: { items: Array<{ label: string; value: number }>; accent: "violet" | "sky" | "amber"; active?: string; onClick?: (label: string) => void }) {
  if (items.length === 0) return <p className="text-[11.5px] text-slate-400">No data.</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  const accentBg: Record<string, string> = { violet: "bg-[#8B2E3A]", sky: "bg-sky-500", amber: "bg-amber-500" };
  return (
    <ul className="space-y-1.5">
      {items.map((it) => {
        const pct = (it.value / max) * 100;
        const isActive = active === it.label;
        return (
          <li key={it.label}>
            <button onClick={() => onClick?.(it.label)} className="w-full text-left group" disabled={!onClick}>
              <div className="flex items-center justify-between text-[11.5px] mb-0.5">
                <span className={`truncate max-w-[180px] ${isActive ? "font-bold text-[var(--select)]" : "text-slate-700 group-hover:text-slate-900"}`} title={it.label}>{it.label}</span>
                <span className="tabular-nums text-slate-700 font-semibold ml-2">{it.value}</span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all ${accentBg[accent]}`} style={{ width: `${pct}%` }} />
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ClientChips({ items, active, onClick }: { items: Array<{ projectId: string; label: string; value: number }>; active?: string; onClick: (id: string) => void }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {items.map((it) => {
        const isActive = active === it.projectId;
        return (
          <button key={it.projectId} onClick={() => onClick(it.projectId)} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${isActive ? "bg-[var(--select-fill)] text-[var(--select-ink)]" : "bg-white border border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50"}`}>
            <span className="truncate max-w-[160px]">{it.label}</span>
            <span className={`tabular-nums px-1 rounded text-[10px] ${isActive ? "bg-white/20" : "bg-slate-100"}`}>{it.value}</span>
          </button>
        );
      })}
    </div>
  );
}

function ActiveChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FAEFF1] border border-[#E7B2B9] text-[#561C24] text-[10.5px] font-semibold">
      {label}
      <button onClick={onClear} className="hover:text-rose-600">×</button>
    </span>
  );
}

function MailboxTable({ mailboxes, actorEmail, onAfterUnblock, notifiedAt, onAfterNotify, unblockedIds }: { mailboxes: AdminMailbox[]; actorEmail: string; onAfterUnblock: () => void; notifiedAt: Record<string, number>; onAfterNotify: (keys: string[]) => void; unblockedIds: Set<string> }) {
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  async function unblock(m: AdminMailbox) {
    const id = String(m.id);
    if (!id || id === "undefined") {
      setFlash({ type: "err", msg: "Missing platform id for this mailbox." });
      return;
    }
    if (!confirm(
      `Retry connection for ${m.fromEmail}?\n\n` +
      `This asks the sending platform to re-attempt the SMTP/IMAP connection using the credentials it already has on file. ` +
      `It works for transient failures (rate limits, brief outages).\n\n` +
      `It will NOT work if the provider (Google / Microsoft) is requiring OAuth re-consent or an OTP — ` +
      `that flow can only be completed inside the sending platform's UI by the mailbox owner. ` +
      `If retry doesn't clear the status, use "Open in the sending platform" to finish the verification there.`
    )) return;
    setUnblockingId(id);
    setFlash(null);
    try {
      const res = await fetch(`/api/smartlead/mailboxes/${encodeURIComponent(id)}/unblock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Retry failed");
      const note = data.message ? ` Platform: ${data.message}` : "";
      setFlash({
        type: "ok",
        msg: `↻ Reconnect queued for ${m.fromEmail}. If the mailbox needs OAuth re-consent or an OTP, open it in the sending platform to finish the verification — the API can't complete that flow.${note}`,
      });
      onAfterUnblock();
    } catch (e) {
      setFlash({ type: "err", msg: e instanceof Error ? e.message : "Unblock failed" });
    } finally {
      setUnblockingId(null);
      setTimeout(() => setFlash(null), 6000);
    }
  }

  return (
    <div className="overflow-x-auto">
      {flash && (
        <div className={`mx-4 mt-3 px-3 py-2 text-[12px] rounded-lg border inline-flex items-center gap-1.5 ${flash.type === "ok" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-800 border-rose-200"}`}>
          {flash.msg}
        </div>
      )}
      <table className="w-full text-[12px] border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
        <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-wider">
          <tr>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Mailbox</th>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Provider</th>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Status</th>
            <th className="text-right px-3 py-2.5 border-b border-slate-200">Daily</th>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Warm-up</th>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Clients</th>
            <th className="text-left px-3 py-2.5 border-b border-slate-200">Campaigns</th>
            <th className="text-right px-3 py-2.5 border-b border-slate-200">Actions</th>
          </tr>
        </thead>
        <tbody>
          {mailboxes.map((m) => {
            const provider = providerFor(m);
            const providerLbl = provider === "google" ? "Google" : provider === "microsoft" ? "Microsoft" : "Other";
            const providerCls = provider === "google" ? "bg-red-50 text-red-700" : provider === "microsoft" ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-700";
            const locallyUnblocked = unblockedIds.has(String(m.id)) || unblockedIds.has(m.fromEmail);
            const explicitBan = !!m.ban?.banned;
            const smtpOrImapDown = m.smtpOk === false || m.imapOk === false;
            const banned = (explicitBan || smtpOrImapDown) && !locallyUnblocked;
            const hasIssue = !banned && (m.issues?.length ?? 0) > 0;
            const isUnassigned = (m.campaigns?.length ?? 0) === 0;
            const utilPct = m.dailyLimit > 0 ? Math.round((m.dailySent / m.dailyLimit) * 100) : 0;
            const wStatus = (m.warmup?.status || "").toLowerCase();
            const wActive = !!m.warmup?.status && !m.warmup.isComplete && !["paused", "disabled", "off"].includes(wStatus);
            const wDone = !!m.warmup?.isComplete;
            return (
              <tr key={m.fromEmail} className="hover:bg-slate-50/60 transition-colors">
                <td className="px-3 py-2 border-b border-slate-100">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className={`shrink-0 mt-0.5 w-1.5 h-1.5 rounded-full ${banned ? "bg-rose-500" : hasIssue ? "bg-amber-500" : "bg-emerald-500"}`} />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{m.fromName || m.fromEmail}</p>
                      <p className="text-[10.5px] text-slate-500 font-mono truncate">{m.fromEmail}</p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 border-b border-slate-100">
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${providerCls}`}>{providerLbl}</span>
                  <p className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[140px]" title={m.smtpHost}>{m.smtpHost || "—"}</p>
                </td>
                <td className="px-3 py-2 border-b border-slate-100">
                  {banned ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700"><Ban size={9} /> Banned</span>
                  ) : hasIssue ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700"><AlertTriangle size={9} /> Issues</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700"><CheckCircle2 size={9} /> Healthy</span>
                  )}
                  {banned && (() => {
                    const ts = notifiedAt[String(m.id)] || notifiedAt[m.fromEmail] || 0;
                    if (!ts) return null;
                    const stale = Date.now() - ts > 24 * 60 * 60_000;
                    return (
                      <span
                        className={`mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${stale ? "bg-amber-50 text-amber-700" : "bg-[#FAEFF1] text-[#8B2E3A]"}`}
                        title={`Notified ${new Date(ts).toLocaleString()}${stale ? " — over 24h ago, consider re-notifying" : ""}`}
                      >
                        <CheckCircle2 size={9} /> {stale ? "Notified · stale" : `Notified · ${fmtRelative(new Date(ts).toISOString())}`}
                      </span>
                    );
                  })()}
                  {!m.smtpOk && <p className="text-[10px] text-rose-600 mt-0.5">SMTP fail</p>}
                  {!m.imapOk && <p className="text-[10px] text-rose-600">IMAP fail</p>}
                </td>
                <td className="px-3 py-2 border-b border-slate-100 text-right">
                  <p className="tabular-nums font-bold text-slate-900">{m.dailySent}<span className="text-slate-400 font-normal"> / {m.dailyLimit || "—"}</span></p>
                  {m.dailyLimit > 0 && (
                    <div className="mt-1 w-20 h-1 bg-slate-100 rounded-full overflow-hidden ml-auto">
                      <div className="h-full bg-sky-500" style={{ width: `${Math.min(100, utilPct)}%` }} />
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 border-b border-slate-100">
                  {wActive ? (
                    <div>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-50 text-orange-700"><Flame size={9} /> Active</span>
                      {m.warmup.progressPct > 0 && (
                        <div className="mt-1 w-20 h-1 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-orange-500" style={{ width: `${m.warmup.progressPct}%` }} />
                        </div>
                      )}
                    </div>
                  ) : wDone ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700"><CheckCircle2 size={9} /> Complete</span>
                  ) : ["paused", "disabled", "off"].includes(wStatus) ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600"><Clock size={9} /> Paused</span>
                  ) : (
                    <span className="text-[10.5px] text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2 border-b border-slate-100">
                  {m.projects.length === 0 ? (
                    <span className="text-[10.5px] text-slate-400 italic">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {m.projects.slice(0, 2).map((p) => (
                        <a key={p.projectId} href={withBase(`/client/${encodeURIComponent(p.projectId)}`)} className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] bg-[#FAEFF1] text-[#8B2E3A] hover:bg-[#F2D6DA]" title={p.clientName}>{p.clientName}</a>
                      ))}
                      {m.projects.length > 2 && <span className="text-[10px] text-slate-500">+{m.projects.length - 2}</span>}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 border-b border-slate-100">
                  {isUnassigned ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">Unassigned</span>
                  ) : (
                    <span className="text-[11px] tabular-nums text-slate-700">{m.campaigns.length} campaign{m.campaigns.length === 1 ? "" : "s"}</span>
                  )}
                </td>
                <td className="px-3 py-2 border-b border-slate-100 text-right">
                  {banned ? (
                    <UnblockActions m={m} unblocking={unblockingId === String(m.id)} onRetry={() => unblock(m)} actorEmail={actorEmail} onNotified={onAfterNotify} />
                  ) : (
                    <span className="text-[10.5px] text-slate-300">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function UnblockActions({ m, unblocking, onRetry, actorEmail, onNotified }: { m: AdminMailbox; unblocking: boolean; onRetry: () => void; actorEmail: string; onNotified: (keys: string[]) => void }) {
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [notifyFlash, setNotifyFlash] = useState("");

  async function notifyOwner() {
    if (notifyBusy) return;
    setNotifyBusy(true);
    setNotifyFlash("");
    try {
      const res = await fetch(`/api/admin/mailboxes/${encodeURIComponent(String(m.id))}/notify-owner`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, fromEmail: m.fromEmail, reason: m.ban?.reason || "", projectIds: m.projects.map((p) => p.projectId) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to notify");
      const matchedClients: string[] = data?.matchedClients || [];
      const recipients: string[] = data?.notified?.members || [];
      const clientNote = matchedClients.length > 0 ? ` · matched ${matchedClients.join(", ")}` : "";
      setNotifyFlash(`✓ Notified ${recipients.length} ${recipients.length === 1 ? "person" : "people"}${clientNote}`);
      onNotified([String(m.id), m.fromEmail]);
    } catch (e) {
      setNotifyFlash(e instanceof Error ? e.message : "Failed to notify");
    } finally {
      setNotifyBusy(false);
      setTimeout(() => setNotifyFlash(""), 4000);
    }
  }

  return (
    <div className="inline-flex items-center gap-1 justify-end flex-wrap">
      {notifyFlash && (
        <span className={`text-[10px] font-semibold ${notifyFlash.startsWith("✓") ? "text-emerald-700" : "text-rose-700"}`}>{notifyFlash}</span>
      )}
      <button
        onClick={onRetry}
        disabled={unblocking}
        className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 border border-emerald-200 rounded-md transition-colors"
        title="Ask the sending platform to retry SMTP/IMAP with stored credentials"
      >
        {unblocking ? <Loader2 size={11} className="animate-spin" /> : <Unlock size={11} />}
        {unblocking ? "Retrying…" : "Retry"}
      </button>
      <button
        onClick={notifyOwner}
        disabled={notifyBusy}
        className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 border border-amber-200 rounded-md transition-colors"
        title="Send yourself an in-app reminder to reconnect this mailbox in the sending platform"
      >
        {notifyBusy ? <Loader2 size={11} className="animate-spin" /> : <AlertTriangle size={11} />}
        {notifyBusy ? "Notifying…" : "Notify member"}
      </button>
      <a
        href={`https://app.smartlead.ai/app/email-account/${encodeURIComponent(String(m.id))}/warmup?email=${encodeURIComponent(m.fromEmail || "")}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] border border-[#E7B2B9] rounded-md transition-colors"
        title="Open this mailbox in the sending platform"
      >
        <ExternalLink size={10} /> Open
      </a>
    </div>
  );
}

export default function MasterMailboxesPageRoute() {
  const { user } = useAuth();
  if (user && isSdrUser(user)) return <SdrMailboxes />;
  if (user && isHeadUser(user)) return <HeadMailboxes actorEmail={user.email} />;
  return <MasterMailboxesPage />;
}
