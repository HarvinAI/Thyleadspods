"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Mail, Search, Loader2, RefreshCw, AlertTriangle, CheckCircle2, Flame, Building2, Filter, Ban } from "lucide-react";
import { MailboxRow, type Mailbox } from "@/components/client/client-mailboxes";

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
  dailyCapacity: 0, dailySent: 0, projects: 0,
};

type HealthFilter = "all" | "ok" | "issues" | "banned";

export default function MasterMailboxesPage() {
  const { user, hydrated } = useAuth();
  const canAccess = !!user && ["admin", "superadmin"].includes(user.role);

  const [data, setData] = useState<AdminResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [warmupFilter, setWarmupFilter] = useState<"all" | "active" | "complete" | "paused">("all");
  const [banProvider, setBanProvider] = useState<"all" | "google" | "microsoft">("all");

  const fetchData = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/mailboxes?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok && res.status !== 503) { setError(json.error || "Failed to load mailboxes"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mailboxes.filter((m) => {
      const hasIssue = (m.issues?.length ?? 0) > 0;
      const isBanned = !!m.ban?.banned;
      if (healthFilter === "ok" && hasIssue) return false;
      if (healthFilter === "issues" && !hasIssue) return false;
      if (healthFilter === "banned" && !isBanned) return false;
      if (banProvider !== "all" && (!isBanned || m.ban?.provider !== banProvider)) return false;
      if (projectFilter && !m.projects.some((p) => p.projectId === projectFilter)) return false;
      const wStatus = (m.warmup?.status || "").toLowerCase();
      if (warmupFilter === "active" && (m.warmup?.isComplete || !wStatus || ["paused", "disabled", "off"].includes(wStatus))) return false;
      if (warmupFilter === "complete" && !m.warmup?.isComplete) return false;
      if (warmupFilter === "paused" && !["paused", "disabled", "off"].includes(wStatus)) return false;
      if (q) {
        const hay = `${m.fromEmail} ${m.fromName} ${m.domain} ${m.smtpHost} ${m.projects.map((p) => p.clientName).join(" ")} ${m.campaigns.map((c) => c.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mailboxes, search, healthFilter, projectFilter, warmupFilter, banProvider]);

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!canAccess) return <div className="p-8"><p className="text-sm text-slate-600">You don&apos;t have access to Master Mailboxes.</p></div>;

  const showAttentionBanner = totals.attention > 0;

  return (
    <div className="h-full flex flex-col bg-[#F8F9FA]">
      <header className="shrink-0 px-6 pt-5 pb-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Mail size={18} className="text-[#6800FF]" /> Master Mailboxes
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            All Smartlead sending infrastructure across {totals.projects} client{totals.projects === 1 ? "" : "s"}.
            {data?.warming && (
              <span className="ml-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                <Loader2 size={9} className="animate-spin" /> Refreshing in background…
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, client, domain, server…"
              className="w-72 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <button
            onClick={fetchData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-60"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </header>

      <div className="px-6 py-3 bg-white border-b border-slate-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
        <Stat icon={Mail} tone="violet" label="Mailboxes" value={totals.mailboxes} />
        <Stat icon={Building2} tone="sky" label="Clients" value={totals.projects} />
        <Stat icon={CheckCircle2} tone="emerald" label="Healthy" value={totals.healthy} />
        <Stat icon={AlertTriangle} tone="amber" label="Need attention" value={totals.attention} />
        <Stat icon={Ban} tone="rose" label="Banned" value={totals.banned} />
        <Stat icon={Flame} tone="orange" label="Warming up" value={totals.warmupActive} />
        <Stat icon={CheckCircle2} tone="violet" label="Warm-up done" value={totals.warmupComplete} />
      </div>

      {totals.banned > 0 && (
        <button
          type="button"
          onClick={() => { setHealthFilter("banned"); setBanProvider("all"); }}
          className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-300 rounded-lg flex items-center gap-3 text-left hover:bg-rose-100 transition-colors group"
        >
          <div className="w-10 h-10 rounded-lg bg-rose-200/70 text-rose-700 flex items-center justify-center shrink-0">
            <Ban size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-rose-900 leading-tight">Mailboxes Banned by Provider</p>
            <p className="text-[12px] text-rose-800 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/60 text-rose-800 font-semibold text-[11.5px]">
                {totals.banned} banned
              </span>
              {totals.bannedGoogle > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setHealthFilter("banned"); setBanProvider("google"); }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/80 hover:bg-white text-rose-800 text-[11.5px]"
                >
                  Google · {totals.bannedGoogle}
                </button>
              )}
              {totals.bannedMicrosoft > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setHealthFilter("banned"); setBanProvider("microsoft"); }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-rose-300 bg-white/80 hover:bg-white text-rose-800 text-[11.5px]"
                >
                  Microsoft · {totals.bannedMicrosoft}
                </button>
              )}
            </p>
          </div>
          <span className="text-[11px] font-semibold text-rose-700 group-hover:underline shrink-0">View only ↓</span>
        </button>
      )}

      {showAttentionBanner && (
        <button
          type="button"
          onClick={() => setHealthFilter("issues")}
          className="mx-6 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-3 text-left hover:bg-amber-100 transition-colors group"
        >
          <div className="w-10 h-10 rounded-lg bg-amber-200/70 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-amber-900 leading-tight">Mailbox Issues Found</p>
            <p className="text-[12px] text-amber-800 mt-0.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-white/60 text-amber-800 font-semibold text-[11.5px]">
                {totals.attention} account{totals.attention === 1 ? "" : "s"} need attention
              </span>
            </p>
          </div>
          <span className="text-[11px] font-semibold text-amber-700 group-hover:underline shrink-0">View only ↓</span>
        </button>
      )}

      {data && data.configured === false && (
        <div className="mx-6 mt-4 p-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
          <AlertTriangle size={13} /> Smartlead is not configured on the server.
        </div>
      )}

      <div className="px-6 py-3 flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
          <Filter size={10} /> Filters
        </span>
        {(["all", "ok", "issues", "banned"] as const).map((s) => {
          const active = healthFilter === s;
          const lbl =
            s === "all" ? `All (${totals.mailboxes})` :
            s === "ok" ? `Healthy (${totals.mailboxes - totals.attention})` :
            s === "issues" ? `Needs attention (${totals.attention})` :
            `Banned (${totals.banned})`;
          const activeCls = s === "banned" ? "bg-rose-600 text-white" : "bg-[#6800FF] text-white";
          return (
            <button
              key={s}
              onClick={() => { setHealthFilter(s); if (s !== "banned") setBanProvider("all"); }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? activeCls : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
            >
              {lbl}
            </button>
          );
        })}
        {healthFilter === "banned" && totals.banned > 0 && (
          <>
            <span className="w-px h-4 bg-slate-200 mx-1" />
            {(["all", "google", "microsoft"] as const).map((p) => {
              const active = banProvider === p;
              const lbl = p === "all" ? "Any provider" : p === "google" ? `Google (${totals.bannedGoogle})` : `Microsoft (${totals.bannedMicrosoft})`;
              return (
                <button
                  key={p}
                  onClick={() => setBanProvider(p)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? "bg-rose-100 text-rose-800 border border-rose-300" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                >
                  {lbl}
                </button>
              );
            })}
          </>
        )}
        <span className="w-px h-4 bg-slate-200 mx-1" />
        {(["all", "active", "complete", "paused"] as const).map((s) => {
          const active = warmupFilter === s;
          const lbl = s === "all" ? "Warm-up: any" : s === "active" ? `Active (${totals.warmupActive})` : s === "complete" ? `Complete (${totals.warmupComplete})` : "Paused";
          return (
            <button
              key={s}
              onClick={() => setWarmupFilter(s)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? "bg-sky-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"}`}
            >
              {lbl}
            </button>
          );
        })}
        <span className="w-px h-4 bg-slate-200 mx-1" />
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#6800FF]"
        >
          <option value="">All clients</option>
          {projects.map((p) => (
            <option key={p.projectId} value={p.projectId}>{p.clientName}</option>
          ))}
        </select>
        {(healthFilter !== "all" || warmupFilter !== "all" || projectFilter || banProvider !== "all") && (
          <button
            onClick={() => { setHealthFilter("all"); setWarmupFilter("all"); setProjectFilter(""); setBanProvider("all"); }}
            className="ml-1 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-50 rounded-md"
          >
            Clear
          </button>
        )}
        <span className="ml-auto text-[11px] text-slate-500 tabular-nums">{filtered.length} of {totals.mailboxes}</span>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-6 pb-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading && mailboxes.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-sm text-slate-400">
              <Loader2 size={14} className="animate-spin mr-2" /> Loading mailboxes across all clients…
            </div>
          ) : error ? (
            <div className="m-4 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-20 text-sm text-slate-400">
              <Mail size={28} className="text-slate-300 mx-auto mb-2" />
              No mailboxes match these filters.
            </div>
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
                return <MailboxRow key={m.fromEmail} m={m} projectLabel={label} projectHref={href} />;
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: number;
  tone: "violet" | "sky" | "emerald" | "amber" | "orange" | "rose";
}) {
  const cls =
    tone === "violet" ? "bg-violet-50 text-[#6800FF] border-violet-100" :
    tone === "sky" ? "bg-sky-50 text-sky-700 border-sky-100" :
    tone === "emerald" ? "bg-emerald-50 text-emerald-700 border-emerald-100" :
    tone === "amber" ? "bg-amber-50 text-amber-700 border-amber-100" :
    tone === "rose" ? "bg-rose-50 text-rose-700 border-rose-200" :
    "bg-orange-50 text-orange-700 border-orange-100";
  return (
    <div className={`rounded-lg border px-3 py-2 ${cls}`}>
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider opacity-80">
        <Icon size={11} /> {label}
      </div>
      <p className="text-[18px] font-bold tabular-nums leading-tight mt-0.5">{value.toLocaleString()}</p>
    </div>
  );
}
