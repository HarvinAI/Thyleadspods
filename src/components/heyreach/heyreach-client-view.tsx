"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Users, MessageSquare, Send, ThumbsUp, Search, BarChart3, Settings2, Check, X, Plus, Play, Pause, Megaphone } from "lucide-react";
import HeyReachCampaignIntelligence from "./heyreach-campaign-intelligence";
import LinkedInCampaignWizard, { type Sender, type LeadList } from "@/components/heyreach/linkedin-campaign-wizard";


type Summary = {
  configured: boolean;
  linked: boolean;
  kpis?: { connectionsAccepted: number; messageReplies: number; inmailReplies: number; interestedLeads: number; acceptanceRate: number; replyRate: number; inmailReplyRate: number; connectionsSent: number; messagesSent: number };
  series?: Array<{ date: string; connectionsSent: number; connectionsAccepted: number; replies: number }>;
  campaignsCount?: number;
  activeCampaigns?: number;
  sendersCount?: number;
  topCampaigns?: Array<{ id: number; name: string; status: string; totalUsers: number; finished: number; inProgress: number; startedAt?: string; connectionsSent?: number; connectionsAccepted?: number; replies?: number; interested?: number; acceptanceRate?: number; replyRate?: number }>;
};
type Conversation = Record<string, unknown>;

const SUMMARY_CACHE = new Map<string, Summary>();
const INBOX_CACHE = new Map<string, Conversation[]>();
const RESOURCES_CACHE: { data: { senders: Sender[]; lists: LeadList[] } | null } = { data: null };

async function fetchResources(actorEmail: string): Promise<{ senders: Sender[]; lists: LeadList[] }> {
  const r = await fetch(`/api/heyreach/resources?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
  const j = await r.json();
  const data = { senders: Array.isArray(j.senders) ? j.senders : [], lists: Array.isArray(j.lists) ? j.lists : [] };
  RESOURCES_CACHE.data = data;
  return data;
}

function str(o: Record<string, unknown> | undefined, keys: string[]): string {
  if (!o) return "";
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}
const fmt = (n: number) => (n || 0).toLocaleString();

function summaryUrl(projectId: string, actorEmail: string) {
  return `/api/heyreach/client/summary?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`;
}

function useSummary(projectId: string, actorEmail: string) {
  const [summary, setSummary] = useState<Summary | null>(() => SUMMARY_CACHE.get(projectId) ?? null);
  const [loading, setLoading] = useState(!SUMMARY_CACHE.has(projectId));

  const refresh = useCallback(async () => {
    SUMMARY_CACHE.delete(projectId);
    try {
      const r = await fetch(summaryUrl(projectId, actorEmail), { cache: "no-store" });
      const j = (await r.json()) as Summary;
      setSummary(j); SUMMARY_CACHE.set(projectId, j);
    } catch {} finally { setLoading(false); }
  }, [projectId, actorEmail]);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await fetch(summaryUrl(projectId, actorEmail), { cache: "no-store" });
        const j = (await r.json()) as Summary;
        if (off) return;
        setSummary(j); SUMMARY_CACHE.set(projectId, j);
      } catch {} finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [projectId, actorEmail]);

  return { summary, loading, refresh };
}

function LinkedInBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#6800FF] bg-[#6800FF]/10 px-2 py-0.5 rounded">
      <Users size={11} /> LinkedIn
    </span>
  );
}

/**
 * Whether this client has any LinkedIn campaign at all — running now or finished.
 *
 * Everything LinkedIn is gated on this. A client who has never run LinkedIn was being
 * shown the full furniture — four zeroed KPI cards, an empty rates panel, a flat chart,
 * an empty campaign list — which reads as broken rather than as "not in use". Nothing at
 * all is the honest answer, so nothing is what gets rendered.
 */
function hasLinkedInActivity(summary: Summary | null): boolean {
  if (!summary?.linked) return false;
  return (summary.campaignsCount ?? 0) > 0 || (summary.topCampaigns?.length ?? 0) > 0;
}

// ── Dashboard (LinkedIn tab) ────────────────────────────────────────────────
export function HeyReachDashboard({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const { summary, loading } = useSummary(projectId, actorEmail);
  const [intel, setIntel] = useState<{ id: number; name: string } | null>(null);
  const k = summary?.kpis;
  // Hooks first, then bail — no LinkedIn history means no LinkedIn dashboard.
  if (!loading && !hasLinkedInActivity(summary)) return null;
  const cards = [
    { label: "Connections Accepted", value: k?.connectionsAccepted ?? 0, icon: Users, accent: "#6800FF" },
    { label: "Message Replies", value: k?.messageReplies ?? 0, icon: MessageSquare, accent: "#10b981" },
    { label: "InMail Replies", value: k?.inmailReplies ?? 0, icon: Send, accent: "#8b5cf6" },
    { label: "Interested Leads", value: k?.interestedLeads ?? 0, icon: ThumbsUp, accent: "#f59e0b" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-xl bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center"><Users size={16} /></span>
        <div>
          <h2 className="text-[16px] font-bold text-slate-900 flex items-center gap-2">LinkedIn Dashboard <LinkedInBadge /></h2>
          <p className="text-[11.5px] text-slate-500">{summary?.activeCampaigns ?? 0} active · {summary?.campaignsCount ?? 0} campaigns · {summary?.sendersCount ?? 0} senders · Manage campaigns under <span className="font-semibold">Campaign Details → LinkedIn</span></p>
        </div>
      </div>

      {loading && !summary ? (
        <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {cards.map((c) => {
              const Icon = c.icon;
              return (
                <div key={c.label} className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `${c.accent}14`, color: c.accent }}><Icon size={13} /></span>
                  </div>
                  <p className="text-[26px] font-extrabold text-slate-900 tabular-nums leading-none mt-2.5">{fmt(c.value)}</p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
              <h3 className="text-[13px] font-bold text-slate-900 mb-3">Rates</h3>
              {[
                { label: "Acceptance rate", sub: "accepted / sent", value: k?.acceptanceRate ?? 0, color: "#6800FF" },
                { label: "Reply rate", sub: "replies / messages", value: k?.replyRate ?? 0, color: "#10b981" },
                { label: "InMail reply rate", sub: "inmail replies / sent", value: k?.inmailReplyRate ?? 0, color: "#8b5cf6" },
              ].map((r) => (
                <div key={r.label} className="mb-3.5 last:mb-0">
                  <div className="flex items-baseline justify-between mb-1">
                    <span className="text-[12px] font-semibold text-slate-700">{r.label} <span className="text-[10.5px] font-normal text-slate-400">{r.sub}</span></span>
                    <span className="text-[15px] font-extrabold tabular-nums" style={{ color: r.color }}>{(r.value || 0).toFixed(1)}%</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, r.value || 0)}%`, background: r.color }} /></div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
              <h3 className="text-[13px] font-bold text-slate-900 mb-3">Daily Activity</h3>
              <DailyChart series={summary?.series || []} />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
            <h3 className="text-[13px] font-bold text-slate-900 mb-3">Top Campaigns</h3>
            {(summary?.topCampaigns || []).length === 0 ? null : (
              <ul className="divide-y divide-slate-100">
                {summary!.topCampaigns!.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setIntel({ id: c.id, name: c.name })} className="w-full py-2.5 flex items-center justify-between gap-3 text-left group/row" title="View campaign intelligence">
                      <span className="text-[13px] font-medium text-slate-800 truncate group-hover/row:text-[#6800FF]">{c.name}</span>
                      <span className="flex items-center gap-3 shrink-0 text-[11.5px] text-slate-500 tabular-nums">
                        <span>{fmt(c.totalUsers)} leads</span>
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600">{c.status}</span>
                        <BarChart3 size={12} className="text-[#6800FF]" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {intel && (
        <HeyReachCampaignIntelligence
          projectId={projectId}
          actorEmail={actorEmail}
          campaignId={intel.id}
          campaignName={intel.name}
          onClose={() => setIntel(null)}
        />
      )}
    </div>
  );
}

export function HeyReachWorkspace({ projectId, clientName = "", actorEmail, canManage = false, initialView = "dashboard" }: { projectId: string; clientName?: string; actorEmail: string; canManage?: boolean; initialView?: "dashboard" | "campaigns" }) {
  const [view, setView] = useState<"dashboard" | "campaigns">(initialView);
  const [campaignsMounted, setCampaignsMounted] = useState(initialView === "campaigns");
  const { summary, loading } = useSummary(projectId, actorEmail);
  const active = hasLinkedInActivity(summary);
  // Set once the operator asks to start their first campaign, so the gate below stops
  // short-circuiting and the real workspace (which owns the wizard) can mount.
  const [starting, setStarting] = useState(false);

  // Nothing has ever run on LinkedIn for this client. Say so plainly: a blank tab reads
  // as a page that failed to load, and the metrics scaffolding it replaced (four zeroed
  // cards, a flat chart) read as a campaign performing terribly. Neither is true — there
  // is simply nothing here yet, and that is worth stating.
  if (!loading && !active && !starting) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center"><Users size={16} /></span>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 flex items-center gap-2">LinkedIn <LinkedInBadge /></h2>
            <p className="text-[11.5px] text-slate-500">Outreach sent from LinkedIn sender accounts — separate from Email campaigns.</p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
          <span className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 inline-flex items-center justify-center"><Users size={22} /></span>
          <h3 className="text-[15px] font-bold text-slate-800 mt-3.5">No LinkedIn campaigns yet</h3>
          <p className="text-[12.5px] text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
            This client has no LinkedIn campaign running, and none has run in the past. There are no
            connections, replies or interested leads to report because nothing has been sent yet.
          </p>
          {canManage ? (
            <button
              onClick={() => { setCampaignsMounted(true); setView("campaigns"); setStarting(true); }}
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
            >
              <Plus size={14} /> Start the first LinkedIn campaign
            </button>
          ) : (
            <p className="mt-4 text-[11.5px] text-slate-400">Your account manager will set one up when LinkedIn outreach begins.</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1 shadow-sm">
        <button onClick={() => setView("dashboard")} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${view === "dashboard" ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          <BarChart3 size={14} /> Dashboard
        </button>
        <button onClick={() => { setCampaignsMounted(true); setView("campaigns"); }} className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-[13px] font-semibold rounded-lg transition-colors ${view === "campaigns" ? "bg-[#6800FF] text-white" : "text-slate-600 hover:bg-slate-100"}`}>
          <Megaphone size={14} /> Campaigns
        </button>
      </div>
      <div style={{ display: view === "dashboard" ? undefined : "none" }}>
        <HeyReachDashboard projectId={projectId} actorEmail={actorEmail} />
      </div>
      {campaignsMounted && (
        <div style={{ display: view === "campaigns" ? undefined : "none" }}>
          <HeyReachCampaigns projectId={projectId} clientName={clientName} actorEmail={actorEmail} canManage={canManage} />
        </div>
      )}
    </div>
  );
}

// ── Inbox (Inbox tab → LinkedIn channel) ────────────────────────────────────
export function HeyReachInbox({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const [convos, setConvos] = useState<Conversation[]>(() => INBOX_CACHE.get(projectId) ?? []);
  const [loading, setLoading] = useState(!INBOX_CACHE.has(projectId));
  const [q, setQ] = useState("");

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/heyreach/client/inbox?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        if (off) return;
        const items = Array.isArray(j.items) ? j.items : [];
        setConvos(items); INBOX_CACHE.set(projectId, items);
      } catch {} finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [projectId, actorEmail]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return convos;
    return convos.filter((c) => JSON.stringify(c).toLowerCase().includes(query));
  }, [convos, q]);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <h3 className="text-[13px] font-bold text-slate-900 flex items-center gap-2">LinkedIn Conversations <LinkedInBadge /> <span className="text-[11px] font-normal text-slate-400">({filtered.length})</span></h3>
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-52 pl-8 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
        </div>
      </div>
      {loading && convos.length === 0 ? (
        <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
      ) : filtered.length === 0 ? (
        <p className="text-[12.5px] text-slate-400 py-6 text-center">No LinkedIn conversations yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-[68vh] overflow-y-auto">
          {filtered.map((c, i) => {
            const corr = (c.correspondentProfile || c.lead || c.profile || {}) as Record<string, unknown>;
            const name = str(corr, ["name", "fullName", "firstName"]) || str(c, ["name", "leadName"]) || "LinkedIn contact";
            const headline = str(corr, ["headline", "occupation", "position"]);
            const last = str(c, ["lastMessageText", "lastMessage", "message", "snippet"]);
            const camp = str(c, ["campaignName"]);
            return (
              <li key={i} className="py-2.5 flex items-start gap-2.5">
                <span className="w-8 h-8 rounded-full bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center text-[12px] font-bold shrink-0">{name.charAt(0).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900 truncate">{name}{camp ? <span className="text-[11px] font-normal text-slate-400"> · {camp}</span> : null}</p>
                  {headline && <p className="text-[11px] text-slate-400 truncate">{headline}</p>}
                  {last && <p className="text-[11.5px] text-slate-600 truncate mt-0.5">{last}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ── Campaigns (Campaign Details tab → LinkedIn channel) ─────────────────────
export function HeyReachCampaigns({ projectId, clientName = "", actorEmail, canManage = false }: { projectId: string; clientName?: string; actorEmail: string; canManage?: boolean }) {
  const { summary, loading, refresh } = useSummary(projectId, actorEmail);
  const [resources, setResources] = useState<{ senders: Sender[]; lists: LeadList[] }>(RESOURCES_CACHE.data ?? { senders: [], lists: [] });
  const [resourcesLoading, setResourcesLoading] = useState(!RESOURCES_CACHE.data);
  const reloadResources = useCallback(async () => {
    try { setResources(await fetchResources(actorEmail)); } catch {} finally { setResourcesLoading(false); }
  }, [actorEmail]);
  const [mapOpen, setMapOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [allCampaigns, setAllCampaigns] = useState<Array<{ id: number; name: string; status: string }>>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [savingMap, setSavingMap] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const router = useRouter();
  // Full-page route so the client sections sidebar is hidden and it uses full width.
  const openIntel = (id: number) => router.push(`/client/${projectId}/linkedin-campaigns/${id}`);

  // Warm the senders/lists cache so the create wizard opens instantly.
  useEffect(() => { if (canManage) void reloadResources(); }, [canManage, reloadResources]);

  async function openMapper() {
    setMapOpen(true);
    try {
      const r = await fetch(`/api/heyreach/link?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      setAllCampaigns(Array.isArray(j.campaigns) ? j.campaigns : []);
      const mine = (j.links || []).find((l: { projectId: string }) => l.projectId === projectId);
      setPicked(new Set<number>((mine?.campaignIds || []).map(Number)));
    } catch {}
  }
  async function saveMap() {
    setSavingMap(true);
    try {
      await fetch("/api/heyreach/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, campaignIds: Array.from(picked) }) });
      INBOX_CACHE.delete(projectId);
      setMapOpen(false);
      await refresh();
    } catch {} finally { setSavingMap(false); }
  }
  async function lifecycle(campaignId: number, action: "pause" | "resume" | "start") {
    setBusyId(campaignId);
    try {
      const r = await fetch("/api/heyreach/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, action, campaignId }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) await refresh();
      else alert(j.error || "Action failed");
    } catch {} finally { setBusyId(null); }
  }

  const campaigns = summary?.topCampaigns || [];

  if (createOpen) {
    return (
      <LinkedInCampaignWizard
        projectId={projectId}
        clientName={clientName}
        actorEmail={actorEmail}
        senders={resources.senders}
        lists={resources.lists}
        resourcesLoading={resourcesLoading}
        onReloadResources={reloadResources}
        onClose={() => setCreateOpen(false)}
        onCreated={async () => { setCreateOpen(false); await refresh(); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[#6800FF]/10 text-[#6800FF] flex items-center justify-center"><Users size={16} /></span>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 flex items-center gap-2">LinkedIn Campaigns <LinkedInBadge /></h2>
            <p className="text-[11.5px] text-slate-500">Outreach sent from LinkedIn sender accounts — separate from your Email campaigns.</p>
          </div>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"><Plus size={13} /> New LinkedIn campaign</button>
            <button onClick={openMapper} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"><Settings2 size={13} /> Manage</button>
          </div>
        )}
      </div>

      {loading && !summary ? (
        <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
      ) : campaigns.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {campaigns.map((c) => {
            const status = (c.status || "").toUpperCase();
            const canStart = status === "DRAFT";
            const canPause = status === "IN_PROGRESS" || status === "INPROGRESS";
            const canResume = status === "PAUSED" || status === "FAILED" || status === "FINISHED";
            const sent = c.connectionsSent || 0;
            const accepted = c.connectionsAccepted || 0;
            const replies = c.replies || 0;
            const interested = c.interested || 0;
            const donePct = c.totalUsers ? Math.min(100, Math.round((c.finished / c.totalUsers) * 100)) : 0;
            const startLabel = c.startedAt
              ? new Date(c.startedAt).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
              : "";
            return (
              <div key={c.id} className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 hover:shadow-sm transition-all flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <button onClick={() => openIntel(c.id)} className="min-w-0 text-left group/row" title="View campaign intelligence">
                    <p className="text-[14px] font-bold text-slate-900 truncate group-hover/row:text-[#6800FF]">{c.name}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{fmt(c.totalUsers)} leads{startLabel ? ` · started ${startLabel}` : ""}</p>
                  </button>
                  <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600">{status}</span>
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between text-[10px] mb-1">
                    <span className="font-bold uppercase tracking-wider text-slate-500">Progress</span>
                    <span className="tabular-nums text-slate-600">{fmt(c.finished)} finished · {fmt(c.inProgress)} in progress</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-[#6800FF]" style={{ width: `${donePct}%` }} />
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  <LiMini label="Invites" value={sent} />
                  <LiMini label="Accepted" value={accepted} sub={sent ? `${c.acceptanceRate ?? 0}%` : undefined} />
                  <LiMini label="Replies" value={replies} sub={accepted ? `${c.replyRate ?? 0}%` : undefined} />
                  <LiMini label="Interested" value={interested} accent />
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => openIntel(c.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-semibold text-[#6800FF] hover:bg-[#6800FF]/10 rounded-md transition-colors"
                  >
                    <BarChart3 size={12} /> View Intelligence
                  </button>
                  {canManage && (canStart || canPause || canResume) && (
                    <button
                      onClick={() => lifecycle(c.id, canPause ? "pause" : canStart ? "start" : "resume")}
                      disabled={busyId === c.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                    >
                      {busyId === c.id ? <Loader2 size={12} className="animate-spin" /> : canPause ? <Pause size={12} /> : <Play size={12} />}
                      {canPause ? "Pause" : canStart ? "Launch" : "Resume"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {mapOpen && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={() => setMapOpen(false)} />
          <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[80vh]">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Assign LinkedIn Campaigns</h3>
                <p className="text-[11.5px] text-slate-500">Pick the LinkedIn campaigns that belong to this client.</p>
              </div>
              <button onClick={() => setMapOpen(false)} className="p-1.5 rounded-md text-slate-400 hover:bg-slate-100"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {allCampaigns.length === 0 ? (
                <p className="text-[12px] text-slate-400 p-4 text-center">No LinkedIn campaigns found.</p>
              ) : allCampaigns.map((c) => {
                const on = picked.has(c.id);
                return (
                  <button key={c.id} onClick={() => setPicked((prev) => { const n = new Set(prev); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors ${on ? "bg-[#6800FF]/5" : "hover:bg-slate-50"}`}>
                    <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? "bg-[#6800FF] text-white" : "bg-slate-100 text-transparent"}`}><Check size={13} /></span>
                    <span className="text-[13px] text-slate-800 truncate flex-1">{c.name}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">{c.status}</span>
                  </button>
                );
              })}
            </div>
            <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button onClick={() => setMapOpen(false)} className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
              <button onClick={saveMap} disabled={savingMap} className="px-4 py-2 text-sm font-medium text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5">{savingMap && <Loader2 size={13} className="animate-spin" />} Save</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function LiMini({ label, value, sub, accent }: { label: string; value: number; sub?: string; accent?: boolean }) {
  const muted = value === 0;
  const valueCls = muted ? "text-slate-400" : accent ? "text-emerald-600" : "text-slate-900";
  return (
    <div className="bg-slate-50 rounded-lg px-2 py-1.5 text-center">
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`text-[13px] font-bold tabular-nums leading-none mt-0.5 ${valueCls}`}>{value.toLocaleString()}</p>
      {sub && !muted && <p className="text-[9px] text-slate-400 mt-0.5 tabular-nums">{sub}</p>}
    </div>
  );
}


function DailyChart({ series }: { series: Array<{ date: string; connectionsSent: number; connectionsAccepted: number; replies: number }> }) {
  if (series.length === 0) return <div className="h-[160px] flex items-center justify-center text-[11.5px] text-slate-400">No activity in this range.</div>;
  const w = 720, h = 180, padL = 28, padR = 12, padT = 12, padB = 22;
  const innerW = w - padL - padR, innerH = h - padT - padB;
  const max = Math.max(1, ...series.flatMap((s) => [s.connectionsSent, s.connectionsAccepted, s.replies]));
  const n = series.length;
  const xFor = (i: number) => padL + (i / Math.max(1, n - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - (v / max) * innerH;
  const line = (key: "connectionsSent" | "connectionsAccepted" | "replies") => series.map((s, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(s[key]).toFixed(1)}`).join(" ");
  const lines = [
    { key: "connectionsSent" as const, color: "#cbd5e1", label: "Sent" },
    { key: "connectionsAccepted" as const, color: "#6800FF", label: "Accepted" },
    { key: "replies" as const, color: "#10b981", label: "Replies" },
  ];
  return (
    <div>
      <div className="flex items-center gap-3 mb-1 text-[10.5px] justify-end">
        {lines.map((l) => <span key={l.key} className="inline-flex items-center gap-1 text-slate-500"><span className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} /> {l.label}</span>)}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto">
        {Array.from({ length: 4 }, (_, i) => { const y = padT + (i / 3) * innerH; return <line key={i} x1={padL} x2={padL + innerW} y1={y} y2={y} stroke="#eef2f7" strokeDasharray="3 4" />; })}
        {lines.map((l) => <path key={l.key} d={line(l.key)} fill="none" stroke={l.color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />)}
      </svg>
    </div>
  );
}
