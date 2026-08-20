"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Loader2, Users, MessageSquare, Send, ThumbsUp, Search, BarChart3, Settings2, Check, X, Plus, Trash2, Play, Pause, ChevronLeft, ChevronRight, Megaphone } from "lucide-react";
import type { LeadInput } from "@/components/client/campaign-setup-wizard";
import HeyReachCampaignIntelligence from "./heyreach-campaign-intelligence";

const ClientLeadsPicker = dynamic(() => import("@/components/client/client-leads"), { ssr: false });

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

export function HeyReachWorkspace({ projectId, actorEmail, canManage = false, initialView = "dashboard" }: { projectId: string; actorEmail: string; canManage?: boolean; initialView?: "dashboard" | "campaigns" }) {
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
          <span className="w-8 h-8 rounded-xl bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center"><Users size={16} /></span>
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
              className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg"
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
          <HeyReachCampaigns projectId={projectId} actorEmail={actorEmail} canManage={canManage} />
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
export function HeyReachCampaigns({ projectId, actorEmail, canManage = false }: { projectId: string; actorEmail: string; canManage?: boolean }) {
  const { summary, loading, refresh } = useSummary(projectId, actorEmail);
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
  useEffect(() => { if (canManage) fetchResources(actorEmail).catch(() => {}); }, [actorEmail, canManage]);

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
      <CreateCampaignWizard
        projectId={projectId}
        actorEmail={actorEmail}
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

// ── Stepped create wizard (HeyReach-style) ──────────────────────────────────
type Sender = { id: number; name: string; email: string; isActive: boolean; authIsValid: boolean; activeCampaigns: number };
type LeadList = { id: number; name: string; count: number };
type StepType = "CONNECTION_REQUEST" | "MESSAGE" | "INMAIL" | "VIEW_PROFILE" | "FOLLOW";
type Step = { type: StepType; message: string; subject: string; delayDays: number };

const STEP_LABELS: Record<StepType, string> = {
  CONNECTION_REQUEST: "Connection request",
  MESSAGE: "Message",
  INMAIL: "InMail",
  VIEW_PROFILE: "View profile",
  FOLLOW: "Follow",
};
type Schedule = {
  dailyStartTime: string; dailyEndTime: string; timeZoneId: string;
  enabledMonday: boolean; enabledTuesday: boolean; enabledWednesday: boolean; enabledThursday: boolean; enabledFriday: boolean; enabledSaturday: boolean; enabledSunday: boolean;
};
const WEEKDAYS: Array<{ key: keyof Schedule; label: string }> = [
  { key: "enabledMonday", label: "Mon" }, { key: "enabledTuesday", label: "Tue" }, { key: "enabledWednesday", label: "Wed" },
  { key: "enabledThursday", label: "Thu" }, { key: "enabledFriday", label: "Fri" }, { key: "enabledSaturday", label: "Sat" }, { key: "enabledSunday", label: "Sun" },
];
const DEFAULT_SCHEDULE: Schedule = {
  dailyStartTime: "09:00:00", dailyEndTime: "17:00:00", timeZoneId: "Asia/Kolkata",
  enabledMonday: true, enabledTuesday: true, enabledWednesday: true, enabledThursday: true, enabledFriday: true, enabledSaturday: false, enabledSunday: false,
};

const STEPS = ["Setup", "Leads", "Sequence", "Schedule", "Review"] as const;
type WizStep = (typeof STEPS)[number];

function CreateCampaignWizard({ projectId, actorEmail, onClose, onCreated }: { projectId: string; actorEmail: string; onClose: () => void; onCreated: () => void }) {
  const [step, setStep] = useState(0);
  const [senders, setSenders] = useState<Sender[]>(RESOURCES_CACHE.data?.senders ?? []);
  const [lists, setLists] = useState<LeadList[]>(RESOURCES_CACHE.data?.lists ?? []);
  const [loadingRes, setLoadingRes] = useState(!RESOURCES_CACHE.data);
  const [name, setName] = useState("");
  const [accountIds, setAccountIds] = useState<Set<number>>(new Set());
  const [listId, setListId] = useState<number | "">("");
  const [steps, setSteps] = useState<Step[]>([
    { type: "CONNECTION_REQUEST", message: "", subject: "", delayDays: 0 },
    { type: "MESSAGE", message: "", subject: "", delayDays: 1 },
  ]);
  const [schedule, setSchedule] = useState<Schedule>(DEFAULT_SCHEDULE);
  const [newListName, setNewListName] = useState("");
  const [creatingList, setCreatingList] = useState(false);
  const [staged, setStaged] = useState<LeadInput[]>([]);
  const [addingLeads, setAddingLeads] = useState(false);
  const [addMsg, setAddMsg] = useState("");
  const [launch, setLaunch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadResources = useCallback(async () => {
    if (!RESOURCES_CACHE.data) setLoadingRes(true);
    try {
      const d = await fetchResources(actorEmail);
      setSenders(d.senders);
      setLists(d.lists);
    } catch {} finally { setLoadingRes(false); }
  }, [actorEmail]);
  useEffect(() => { loadResources(); }, [loadResources]);

  const selectedList = lists.find((l) => l.id === listId);

  async function createList() {
    const nm = newListName.trim();
    if (!nm) return;
    setCreatingList(true); setError("");
    try {
      const r = await fetch("/api/heyreach/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, action: "createList", name: nm }) });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Failed to create list"); return; }
      setNewListName("");
      await loadResources();
      const newId = Number(j?.list?.id);
      if (Number.isFinite(newId)) setListId(newId);
    } catch { setError("Failed to create list"); } finally { setCreatingList(false); }
  }

  const stagedWithUrl = useMemo(() => staged.filter((l) => (l.linkedin_url || "").trim()), [staged]);
  const stagedKeys = useMemo(() => staged.map((l) => l.linkedin_url || l.email), [staged]);
  const onPickLeads = useCallback((rows: LeadInput[]) => setStaged(rows), []);

  async function addLeads() {
    if (listId === "") { setError("Select or create a lead list first."); return; }
    if (stagedWithUrl.length === 0) { setError("Select at least one verified lead that has a LinkedIn URL."); return; }
    setAddingLeads(true); setError(""); setAddMsg("");
    try {
      const profileUrls = stagedWithUrl
        .map((l) => `${[l.first_name, l.last_name].filter(Boolean).join(" ")}, ${(l.linkedin_url || "").trim()}`)
        .join("\n");
      const r = await fetch("/api/heyreach/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, action: "addLeads", listId: Number(listId), profileUrls }) });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Failed to add leads"); return; }
      const added = j.addedLeadsCount ?? 0, updated = j.updatedLeadsCount ?? 0, failed = j.failedLeadsCount ?? 0, invalid = j.invalidCount ?? 0, noName = j.noNameCount ?? 0;
      const skips = [invalid ? `${invalid} invalid URL` : "", noName ? `${noName} missing name` : ""].filter(Boolean).join(", ");
      if (added === 0 && updated === 0) setError(`No leads added${skips ? ` — skipped ${skips}` : " — check the verified leads have valid LinkedIn URLs"}.`);
      else setAddMsg(`Added ${added}, updated ${updated}${failed ? `, failed ${failed}` : ""}${skips ? `, skipped ${skips}` : ""}.`);
      await loadResources();
    } catch { setError("Failed to add leads"); } finally { setAddingLeads(false); }
  }

  function validate(target: number): boolean {
    setError("");
    if (target <= 0) return true;
    if (!name.trim()) { setError("Enter a campaign name."); return false; }
    if (accountIds.size === 0) { setError("Select at least one LinkedIn sender account."); return false; }
    if (target >= 2 && listId === "") { setError("Select a lead list."); return false; }
    return true;
  }
  function go(target: number) {
    const t = Math.max(0, Math.min(STEPS.length - 1, target));
    if (t > step && !validate(t)) return;
    setStep(t);
  }

  async function submit() {
    if (!validate(STEPS.length - 1)) return;
    const cleanSteps = steps.filter((s) => s.type === "VIEW_PROFILE" || s.type === "FOLLOW" || s.type === "CONNECTION_REQUEST" || s.message.trim());
    if (cleanSteps.length === 0) { setError("Add at least one sequence step with content."); setStep(2); return; }
    setSaving(true); setError("");
    try {
      const r = await fetch("/api/heyreach/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail, action: "create", projectId,
          name: name.trim(),
          linkedInAccountIds: Array.from(accountIds),
          linkedInUserListId: Number(listId),
          steps: cleanSteps.map((s) => ({ type: s.type, message: s.message, subject: s.subject, delayDays: s.delayDays })),
          schedule, launch,
        }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Failed to create campaign"); return; }
      if (launch && j.launched === false && j.launchError) { setError(`Campaign created but not launched: ${j.launchError}`); return; }
      onCreated();
    } catch { setError("Failed to create campaign"); } finally { setSaving(false); }
  }

  const needsMessage = (t: StepType) => t === "MESSAGE" || t === "INMAIL" || t === "CONNECTION_REQUEST";
  const cur: WizStep = STEPS[step];

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col min-h-[78vh]">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"><ChevronLeft size={18} /></button>
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2">Create LinkedIn Campaign <LinkedInBadge /></h3>
            <p className="text-[11.5px] text-slate-500 truncate">Step-by-step — LinkedIn outreach via HeyReach. Separate from Email campaigns.</p>
          </div>
        </div>
        <button onClick={onClose} className="px-3 py-1.5 text-[12px] font-semibold text-slate-500 hover:text-slate-700 shrink-0">Cancel</button>
      </div>

      <div className="flex flex-1 min-h-0">
          <div className="w-44 shrink-0 border-r border-slate-100 p-3 hidden sm:block">
            {STEPS.map((s, i) => {
              const active = i === step, done = i < step;
              return (
                <button key={s} onClick={() => go(i)} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[12.5px] mb-0.5 transition-colors ${active ? "bg-[#6800FF]/10 text-[#6800FF] font-semibold" : done ? "text-slate-700 hover:bg-slate-50" : "text-slate-400"}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${active ? "bg-[#6800FF] text-white" : done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-400"}`}>{done ? <Check size={11} /> : i + 1}</span>
                  {s}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-5 min-w-0">
            {loadingRes ? (
              <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
            ) : cur === "Setup" ? (
              <div className="space-y-5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Campaign name</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="e.g. Q3 BFSI Decision Makers" className="w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Sender accounts <span className="font-normal normal-case text-slate-400">— the LinkedIn profiles that send</span></label>
                  {senders.length === 0 ? (
                    <p className="text-[12px] text-slate-400">No connected LinkedIn accounts found. Connect one in HeyReach first.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
                      {senders.map((s) => {
                        const on = accountIds.has(s.id);
                        return (
                          <button key={s.id} onClick={() => setAccountIds((p) => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-left border ${on ? "border-[#6800FF] bg-[#6800FF]/5" : "border-slate-200 hover:bg-slate-50"}`}>
                            <span className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${on ? "bg-[#6800FF] text-white" : "bg-slate-100 text-transparent"}`}><Check size={11} /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12.5px] font-medium text-slate-800 truncate">{s.name}</span>
                              <span className="block text-[10.5px] text-slate-400 truncate">{s.authIsValid ? "Connected" : "Auth invalid"}{s.activeCampaigns ? ` · ${s.activeCampaigns} active` : ""}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : cur === "Leads" ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Lead list</label>
                  <select value={listId} onChange={(e) => setListId(e.target.value === "" ? "" : Number(e.target.value))} className="w-full px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]">
                    <option value="">Select a lead list…</option>
                    {lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.count} leads)</option>)}
                  </select>
                  <div className="flex items-center gap-2 mt-2">
                    <input value={newListName} onChange={(e) => setNewListName(e.target.value)} placeholder="…or create a new empty list" className="flex-1 px-3 py-1.5 text-[12px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                    <button onClick={createList} disabled={creatingList || !newListName.trim()} className="px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5">{creatingList && <Loader2 size={12} className="animate-spin" />} Create list</button>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-semibold text-slate-700">Pick from your Verified Database <span className="font-normal text-slate-400">— only verified leads with a LinkedIn URL can be added</span></p>
                      <p className="text-[11px] text-slate-500 mt-0.5">Adding to {listId === "" ? "the selected list" : `“${selectedList?.name || "list"}” (${selectedList?.count ?? 0} now)`}{stagedWithUrl.length > 0 ? ` · ${stagedWithUrl.length} selected` : ""}{addMsg ? <span className="text-emerald-600 font-semibold"> · ✓ {addMsg}</span> : null}</p>
                    </div>
                    <button onClick={addLeads} disabled={addingLeads || listId === "" || stagedWithUrl.length === 0} className="px-3 py-1.5 text-[12px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0">{addingLeads ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add {stagedWithUrl.length > 0 ? `${stagedWithUrl.length} ` : ""}to list</button>
                  </div>
                  <ClientLeadsPicker
                    projectId={projectId}
                    clientName=""
                    actorEmail={actorEmail}
                    verifiedOnly
                    hideStats
                    isAdmin
                    pickMode={{ channel: "linkedin", onStage: onPickLeads, selectedEmails: stagedKeys, label: "Add to campaign" }}
                  />
                </div>
              </div>
            ) : cur === "Sequence" ? (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Steps <span className="font-normal normal-case text-slate-400">— delays use a 3-hour minimum</span></label>
                  <button onClick={() => setSteps((p) => [...p, { type: "MESSAGE", message: "", subject: "", delayDays: 1 }])} className="text-[11.5px] font-semibold text-[#6800FF] inline-flex items-center gap-1 hover:underline"><Plus size={12} /> Add step</button>
                </div>
                <div className="space-y-2">
                  {steps.map((s, i) => (
                    <div key={i} className="border border-slate-200 rounded-lg p-2.5">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                        <select value={s.type} onChange={(e) => setSteps((p) => p.map((x, j) => j === i ? { ...x, type: e.target.value as StepType } : x))} className="text-[12px] font-semibold bg-slate-50 border border-slate-200 rounded-md px-2 py-1 focus:outline-none">
                          {(Object.keys(STEP_LABELS) as StepType[]).map((t) => <option key={t} value={t}>{STEP_LABELS[t]}</option>)}
                        </select>
                        <div className="flex items-center gap-1 text-[11.5px] text-slate-500 ml-auto">
                          <span>wait</span>
                          <input type="number" min={0} max={100} value={s.delayDays} onChange={(e) => setSteps((p) => p.map((x, j) => j === i ? { ...x, delayDays: Math.max(0, Number(e.target.value) || 0) } : x))} className="w-14 px-1.5 py-1 text-[12px] bg-slate-50 border border-slate-200 rounded-md text-center" />
                          <span>days</span>
                        </div>
                        {steps.length > 1 && <button onClick={() => setSteps((p) => p.filter((_, j) => j !== i))} className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50"><Trash2 size={13} /></button>}
                      </div>
                      {s.type === "INMAIL" && (
                        <input value={s.subject} onChange={(e) => setSteps((p) => p.map((x, j) => j === i ? { ...x, subject: e.target.value } : x))} placeholder="InMail subject" className="w-full mb-1.5 px-2.5 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#6800FF]" />
                      )}
                      {needsMessage(s.type) && (
                        <textarea value={s.message} onChange={(e) => setSteps((p) => p.map((x, j) => j === i ? { ...x, message: e.target.value } : x))} rows={2} placeholder={s.type === "CONNECTION_REQUEST" ? "Connection note (optional, max 300 chars). Use {{firstName}} etc." : "Message text. Use {{firstName}}, {{companyName}} variables."} className="w-full px-2.5 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-[#6800FF] resize-y" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : cur === "Schedule" ? (
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Sending window</label>
                <div className="flex items-center gap-2 flex-wrap mb-3">
                  <input type="time" value={schedule.dailyStartTime.slice(0, 5)} onChange={(e) => setSchedule((s) => ({ ...s, dailyStartTime: `${e.target.value}:00` }))} className="px-2.5 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none" />
                  <span className="text-[12px] text-slate-400">to</span>
                  <input type="time" value={schedule.dailyEndTime.slice(0, 5)} onChange={(e) => setSchedule((s) => ({ ...s, dailyEndTime: `${e.target.value}:00` }))} className="px-2.5 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none" />
                  <input value={schedule.timeZoneId} onChange={(e) => setSchedule((s) => ({ ...s, timeZoneId: e.target.value }))} placeholder="IANA timezone" className="px-2.5 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none w-44" />
                </div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Active days</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {WEEKDAYS.map((d) => {
                    const on = schedule[d.key];
                    return <button key={d.key} onClick={() => setSchedule((s) => ({ ...s, [d.key]: !s[d.key] }))} className={`px-2.5 py-1 text-[11.5px] font-semibold rounded-md border ${on ? "border-[#6800FF] bg-[#6800FF]/5 text-[#6800FF]" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>{d.label}</button>;
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-[12.5px]">
                <Row label="Campaign name" value={name || "—"} />
                <Row label="Senders" value={`${accountIds.size} account(s)`} />
                <Row label="Lead list" value={selectedList ? `${selectedList.name} (${selectedList.count} leads)` : "—"} warn={!selectedList || selectedList.count === 0 ? "Empty/None — campaign won’t run until it has leads" : ""} />
                <Row label="Sequence" value={`${steps.length} step(s): ${steps.map((s) => STEP_LABELS[s.type]).join(" → ")}`} />
                <Row label="Schedule" value={`${schedule.dailyStartTime.slice(0, 5)}–${schedule.dailyEndTime.slice(0, 5)} ${schedule.timeZoneId}, ${WEEKDAYS.filter((d) => schedule[d.key]).map((d) => d.label).join(", ") || "no days"}`} />
                <label className="mt-2 flex items-center gap-2 text-[12.5px] font-medium text-slate-700 cursor-pointer rounded-lg border border-slate-200 p-3">
                  <input type="checkbox" checked={launch} onChange={(e) => setLaunch(e.target.checked)} className="accent-[#6800FF]" />
                  Launch immediately after creating <span className="text-slate-400 font-normal">(otherwise saved as DRAFT to review in HeyReach)</span>
                </label>
              </div>
            )}
            {error && <p className="mt-3 text-[11.5px] text-red-500">{error}</p>}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <button onClick={() => go(step - 1)} disabled={step === 0} className="px-3 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-40 inline-flex items-center gap-1"><ChevronLeft size={14} /> Back</button>
          <span className="text-[11px] text-slate-400">Step {step + 1} of {STEPS.length}</span>
          {step < STEPS.length - 1 ? (
            <button onClick={() => go(step + 1)} className="px-4 py-2 text-sm font-medium text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg inline-flex items-center gap-1">Next <ChevronRight size={14} /></button>
          ) : (
            <button onClick={submit} disabled={saving || loadingRes} className="px-4 py-2 text-sm font-medium text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5">{saving && <Loader2 size={13} className="animate-spin" />} {launch ? "Create & launch" : "Create campaign"}</button>
          )}
        </div>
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

function Row({ label, value, warn }: { label: string; value: string; warn?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2.5">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0 w-28">{label}</span>
      <span className="text-right min-w-0">
        <span className="block text-slate-800">{value}</span>
        {warn && <span className="block text-[11px] text-amber-600 mt-0.5">{warn}</span>}
      </span>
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
