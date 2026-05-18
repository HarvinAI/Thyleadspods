"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Mail, Search, Loader2, RefreshCw, AlertTriangle, Globe, Server, CheckCircle2, XCircle, Flame, Megaphone, ExternalLink } from "lucide-react";

type Mailbox = {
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
  totals: { mailboxes: number; domains: number; servers: number; healthy: number; issues: number; dailyCapacity: number; dailySent: number };
};

type Tab = "mailboxes" | "domains" | "servers";

export default function ClientMailboxes({ projectId, clientName, actorEmail }: { projectId: string; clientName: string; actorEmail: string }) {
  const [data, setData] = useState<MailboxesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("mailboxes");
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState<string>("");
  const [serverFilter, setServerFilter] = useState<string>("");
  const [healthFilter, setHealthFilter] = useState<"all" | "ok" | "issues">("all");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ projectId });
      if (actorEmail) qs.set("actor", actorEmail);
      const res = await fetch(`/api/portal/mailboxes?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok && res.status !== 503) { setError(json.error || "Failed to load mailboxes"); return; }
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId, actorEmail]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  const mailboxes = data?.mailboxes || [];
  const domains = data?.domains || [];
  const servers = data?.servers || [];
  const totals = data?.totals || { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, dailyCapacity: 0, dailySent: 0 };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mailboxes.filter((m) => {
      if (domainFilter && m.domain !== domainFilter) return false;
      if (serverFilter && m.smtpHost !== serverFilter) return false;
      if (healthFilter === "ok" && (!m.smtpOk || !m.imapOk)) return false;
      if (healthFilter === "issues" && m.smtpOk && m.imapOk) return false;
      if (q) {
        const hay = `${m.fromEmail} ${m.fromName} ${m.domain} ${m.smtpHost} ${m.campaigns.map((c) => c.name).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [mailboxes, search, domainFilter, serverFilter, healthFilter]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-800">Mailboxes</h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Sending infrastructure for {clientName}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, domain, server…"
              className="w-56 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
            />
          </div>
          <button onClick={fetchData} disabled={loading} className="inline-flex items-center justify-center w-8 h-8 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-60" title="Refresh">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2">
        <StatTab icon={Mail}    tone="violet"  label="Mailboxes" value={totals.mailboxes} active={tab === "mailboxes"} onClick={() => setTab("mailboxes")} />
        <StatTab icon={Globe}   tone="sky"     label="Domains"   value={totals.domains}   active={tab === "domains"}   onClick={() => setTab("domains")} />
        <StatTab icon={Server}  tone="amber"   label="Servers"   value={totals.servers}   active={tab === "servers"}   onClick={() => setTab("servers")} />
        <StatTab icon={Flame}   tone="rose"    label="Daily cap" value={totals.dailyCapacity} sub={`${totals.dailySent.toLocaleString()} sent today`} />
      </div>

      {data && data.configured === false && (
        <div className="m-4 p-3 text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
          <AlertTriangle size={13} />
          Smartlead is not configured on the server.
        </div>
      )}
      {data && data.configured && (data.campaigns?.length ?? 0) === 0 && (
        <div className="m-4 p-3 text-[12px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg">
          No Smartlead campaigns linked to this client yet. Attach campaign IDs from the Campaign Details tab so we can surface their mailboxes here.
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
              {(["all", "ok", "issues"] as const).map((s) => {
                const active = healthFilter === s;
                const lbl = s === "all" ? "All" : s === "ok" ? "Healthy" : "Issues";
                return (
                  <button
                    key={s}
                    onClick={() => setHealthFilter(s)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${active ? "bg-[#6800FF] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {lbl}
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
                  <MailboxRow key={m.fromEmail} m={m} />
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

function MailboxRow({ m }: { m: Mailbox }) {
  const healthy = m.smtpOk && m.imapOk;
  const capPct = m.dailyLimit > 0 ? Math.min(100, Math.round((m.dailySent / m.dailyLimit) * 100)) : 0;
  return (
    <li className="px-5 py-3 hover:bg-slate-50 transition-colors">
      <div className="flex items-start gap-3">
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${healthy ? "bg-violet-50 text-[#6800FF]" : "bg-rose-50 text-rose-600"}`}>
          <Mail size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {m.fromName && <p className="text-[13.5px] font-semibold text-slate-900 truncate">{m.fromName}</p>}
            <p className={`text-[12.5px] font-mono ${m.fromName ? "text-slate-500" : "text-slate-900 font-semibold"} truncate`}>{m.fromEmail}</p>
            <HealthChip label="SMTP" ok={m.smtpOk} />
            <HealthChip label="IMAP" ok={m.imapOk} />
            {m.warmupStatus && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border bg-sky-50 text-sky-700 border-sky-200" title={`Warmup: ${m.warmupDailySent} today / ${m.warmupTotalSent} total`}>
                warmup · {m.warmupStatus.toLowerCase()}
              </span>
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
        <div className="shrink-0 text-right min-w-[100px]">
          <p className="text-[12.5px] font-bold text-slate-800 tabular-nums leading-none">{m.dailySent.toLocaleString()} <span className="text-[10px] font-medium text-slate-400">/ {m.dailyLimit.toLocaleString()}</span></p>
          <p className="text-[10px] text-slate-400 mt-1">sent today</p>
          {m.dailyLimit > 0 && (
            <div className="mt-1.5 h-1 w-24 rounded-full bg-slate-100 overflow-hidden ml-auto">
              <div className={`h-full ${capPct >= 90 ? "bg-rose-500" : capPct >= 60 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${capPct}%` }} />
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function HealthChip({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span
      title={ok ? `${label} connection healthy` : `${label} connection failing`}
      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${ok ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200"}`}
    >
      {ok ? <CheckCircle2 size={9} /> : <XCircle size={9} />}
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
