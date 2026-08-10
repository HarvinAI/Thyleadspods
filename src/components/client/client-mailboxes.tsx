"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Mail, Search, Loader2, RefreshCw, AlertTriangle, Globe, Server, CheckCircle2, XCircle, Flame, Megaphone, ExternalLink, Clock, CalendarCheck, ChevronDown, ChevronRight, Ban, Pencil, Check, X } from "lucide-react";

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

const EMPTY_TOTALS = { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0, warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, unassigned: 0, dailyCapacity: 0, dailySent: 0 };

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
  const [healthFilter, setHealthFilter] = useState<"all" | "ok" | "issues" | "banned" | "unassigned">("all");
  const [forceRefreshing, setForceRefreshing] = useState(false);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mailboxes.filter((m) => {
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
  }, [mailboxes, search, domainFilter, serverFilter, healthFilter]);

  const showAttentionBanner = (totals.attention ?? 0) > 0;

  const healthyCount = Math.max(0, (totals.mailboxes ?? 0) - (totals.attention ?? 0) - (totals.banned ?? 0));

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
      {/* ── Header ── */}
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center shrink-0"><Mail size={18} /></span>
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
              className="w-56 pl-8 pr-2 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:bg-white focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <button
            onClick={() => fetchData({ force: true })}
            disabled={loading || forceRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 rounded-lg transition-colors"
            title="Bypass cache and pull the latest mailboxes from Smartlead"
          >
            {forceRefreshing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {forceRefreshing ? "Syncing…" : "Sync"}
          </button>
          <button onClick={() => fetchData()} disabled={loading || forceRefreshing} className="inline-flex items-center justify-center w-9 h-9 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh (uses 3-min cache)">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* ── KPI strip ── */}
      <div className="px-5 py-3.5 border-b border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTab icon={Flame}        tone="violet"  label="Daily capacity" value={totals.dailyCapacity} sub={`${totals.dailySent.toLocaleString()} sent today`} />
        <StatTab icon={CheckCircle2} tone="emerald" label="Healthy"        value={healthyCount} />
        <StatTab icon={AlertTriangle} tone="amber"  label="Need attention" value={totals.attention} />
        <StatTab icon={Ban}          tone="rose"    label="Blocked / Banned" value={totals.banned} />
      </div>

      {/* ── Tab nav ── */}
      <div className="px-5 py-2.5 border-b border-slate-100 flex items-center gap-1.5 flex-wrap">
        {([["mailboxes", "Mailboxes", Mail, totals.mailboxes], ["domains", "Domains", Globe, totals.domains], ["servers", "Servers", Server, totals.servers]] as const).map(([key, label, Icon, count]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold rounded-lg transition-colors ${tab === key ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-slate-100"}`}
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
          className="m-4 mb-0 w-[calc(100%-2rem)] p-3 text-left bg-rose-50 border border-rose-300 rounded-lg flex items-center gap-3 hover:bg-rose-100 transition-colors group"
        >
          <div className="w-9 h-9 rounded-lg bg-rose-200/70 text-rose-700 flex items-center justify-center shrink-0">
            <Ban size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-rose-900 leading-tight">Mailboxes Banned by Provider</p>
            <p className="text-[12px] text-rose-800 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/60 text-rose-800 font-semibold text-[11.5px]">
                {totals.banned} banned
              </span>
              {totals.bannedGoogle > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/60 text-rose-800 text-[11.5px]">
                  Google · {totals.bannedGoogle}
                </span>
              )}
              {totals.bannedMicrosoft > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/60 text-rose-800 text-[11.5px]">
                  Microsoft · {totals.bannedMicrosoft}
                </span>
              )}
            </p>
          </div>
          <span className="text-[11px] font-semibold text-rose-700 group-hover:underline shrink-0">View →</span>
        </button>
      )}
      {showAttentionBanner && (
        <button
          type="button"
          onClick={() => { setHealthFilter("issues"); setTab("mailboxes"); }}
          className="m-4 w-[calc(100%-2rem)] p-3 text-left bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-3 hover:bg-amber-100 transition-colors group"
        >
          <div className="w-9 h-9 rounded-lg bg-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-amber-900 leading-tight">Mailbox Issues Found</p>
            <p className="text-[12px] text-amber-800 mt-0.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-white/60 text-amber-800 font-semibold text-[11.5px]">
                {totals.attention} account{totals.attention === 1 ? "" : "s"} need attention
              </span>
            </p>
          </div>
          <span className="text-[11px] font-semibold text-amber-700 group-hover:underline shrink-0">View →</span>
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
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/40 flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Health</span>
              {(["all", "ok", "issues", "banned", "unassigned"] as const).map((s) => {
                const active = healthFilter === s;
                const count = s === "all" ? totals.mailboxes
                  : s === "ok" ? Math.max(0, (totals.mailboxes ?? 0) - (totals.attention ?? 0) - (totals.banned ?? 0))
                  : s === "issues" ? (totals.attention ?? 0)
                  : s === "banned" ? (totals.banned ?? 0)
                  : (totals.unassigned ?? 0);
                const lbl = s === "all" ? "All" : s === "ok" ? "Healthy" : s === "issues" ? "Issues" : s === "banned" ? "Blocked / Banned" : "Unassigned";
                const activeCls = s === "banned" ? "bg-rose-600 text-white" : s === "unassigned" ? "bg-slate-700 text-white" : "bg-[#6800FF] text-white";
                return (
                  <button
                    key={s}
                    onClick={() => setHealthFilter(s)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all inline-flex items-center gap-1 ${active ? activeCls : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {s === "banned" && <Ban size={10} />}
                    {lbl}
                    <span className={`tabular-nums ${active ? "opacity-80" : "opacity-60"}`}>({count})</span>
                  </button>
                );
              })}
              {(domainFilter || serverFilter) && (
                <div className="ml-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                  {domainFilter && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700">
                      <Globe size={9} /> {domainFilter}
                      <button onClick={() => setDomainFilter("")} className="hover:text-rose-600 ml-0.5">×</button>
                    </span>
                  )}
                  {serverFilter && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700">
                      <Server size={9} /> {serverFilter}
                      <button onClick={() => setServerFilter("")} className="hover:text-rose-600 ml-0.5">×</button>
                    </span>
                  )}
                </div>
              )}
            </div>
            {filtered.length === 0 ? (
              <EmptyState />
            ) : (
              <ul className="divide-y divide-slate-100">
                {filtered.map((m) => (
                  <MailboxRow key={m.fromEmail} m={m} actorEmail={actorEmail} editableLimit />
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
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${banned ? "bg-rose-100 text-rose-700 ring-2 ring-rose-300" : hasIssues ? "bg-rose-50 text-rose-600" : healthy ? "bg-violet-50 text-[#6800FF]" : "bg-amber-50 text-amber-600"}`}>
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
                <a href={projectHref} className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-violet-50 text-[#6800FF] border-violet-200 hover:bg-violet-100 max-w-[200px] truncate">
                  {projectLabel}
                </a>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-violet-50 text-[#6800FF] border-violet-200 max-w-[200px] truncate">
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
                  className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 hover:text-[#6800FF] hover:bg-violet-50 max-w-[200px]"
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
                className="w-16 px-1.5 py-1 text-[12px] text-right border border-slate-300 rounded-md focus:outline-none focus:border-[#6800FF]"
              />
              <button onClick={saveLimit} disabled={savingLimit} title="Save daily limit" className="w-6 h-6 rounded-md bg-[#6800FF] text-white flex items-center justify-center disabled:opacity-50">
                {savingLimit ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
              </button>
              <button onClick={() => { setEditingLimit(false); setLimitErr(""); }} title="Cancel" className="w-6 h-6 rounded-md text-slate-400 hover:bg-slate-100 flex items-center justify-center"><X size={12} /></button>
            </div>
          ) : (
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="text-[16px] font-extrabold text-slate-900 tabular-nums leading-none">{m.dailySent.toLocaleString()}</span>
              <span className="text-[12px] font-semibold text-slate-400 tabular-nums">/ {effectiveLimit.toLocaleString()}</span>
              {canEditLimit && (
                <button onClick={(e) => { e.stopPropagation(); setLimitDraft(String(effectiveLimit)); setEditingLimit(true); setLimitErr(""); }} title="Edit daily sending limit (syncs to Smartlead)" className="text-slate-300 hover:text-[#6800FF] transition-colors self-center"><Pencil size={11} /></button>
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
            className={`h-full ${w.isComplete ? "bg-emerald-500" : w.progressPct >= 80 ? "bg-sky-500" : w.progressPct >= 40 ? "bg-violet-500" : "bg-orange-500"}`}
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
    tone === "violet" ? "bg-violet-50 text-[#6800FF] border-violet-100" :
    tone === "sky" ? "bg-sky-50 text-sky-700 border-sky-100" :
    tone === "amber" ? "bg-amber-50 text-amber-700 border-amber-100" :
    tone === "emerald" ? "bg-emerald-50 text-emerald-700 border-emerald-100" :
    "bg-rose-50 text-rose-700 border-rose-100";
  const activeRing =
    tone === "violet" ? "ring-[#6800FF]" :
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
