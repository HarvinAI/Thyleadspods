"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Pencil, Trash2, Eye, Megaphone, Check, Zap } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { canWriteFor } from "@/lib/admin-tabs";
import CampaignSetupWizard from "@/components/client/campaign-setup-wizard";

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export type LocalCampaign = {
  id: string;
  projectId: string;
  clientName: string;
  name: string;
  month: string;
  year: number;
  status: "planning" | "active" | "paused" | "completed" | "archived";
  owner: string;
  description: string;
  targetLeads: number;
  targetMeetings: number;
  targetSignups: number;
  angles: string[];
  workingNotes: string;
  notWorkingNotes: string;
  smartleadCampaignId: number | null;
  sequenceSteps: Array<{ step: number; delayDays: number; subject: string; body: string }>;
  createdAt?: string;
  updatedAt?: string;
};

type SmartleadCampaign = {
  campaign_id: number;
  name: string;
  status: string;
  created_at?: string;
  sent_count?: number | string;
  total_count?: number | string;
  reply_count?: number | string;
  positive_reply_count?: number | string;
  bounce_count?: number | string;
};

type MergedRow = {
  key: string;
  origin: "local" | "smartlead";
  local?: LocalCampaign;
  smartlead?: SmartleadCampaign;
  displayName: string;
  status: LocalCampaign["status"] | string;
  owner: string;
  month: string;
  year: number | string;
  smartleadCampaignId: number | null;
  liveSent?: number;
  liveTotal?: number;
  liveReplies?: number;
  livePositive?: number;
  liveBounces?: number;
};

const STATUS_BADGE: Record<string, string> = {
  planning: "bg-slate-100 text-slate-700",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-700",
  completed: "bg-sky-50 text-sky-700",
  archived: "bg-slate-100 text-slate-500",
  stopped: "bg-rose-50 text-rose-700",
  drafted: "bg-slate-100 text-slate-500",
};

function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") { const p = Number(v); return Number.isFinite(p) ? p : 0; }
  return 0;
}

function pct(part: number, whole: number): string {
  if (!whole) return "—";
  const v = (part / whole) * 100;
  return `${v.toFixed(v < 10 ? 2 : 1)}%`;
}

function inferStatus(s: string): LocalCampaign["status"] | string {
  const v = (s || "").toLowerCase();
  if (v === "active") return "active";
  if (v === "paused") return "paused";
  if (v === "completed") return "completed";
  if (v === "archived") return "archived";
  if (v === "planning") return "planning";
  return v || "planning";
}

export default function CampaignDetails({
  projectId,
  clientName,
  editCampaignId,
  onConsumedEditId,
  surfacedIds,
}: {
  projectId: string;
  clientName?: string;
  editCampaignId?: string | null;
  onConsumedEditId?: () => void;
  surfacedIds?: Array<string | number>;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const isEditor = !!user && canWriteFor(user.role, user.clientAccess, projectId);

  const [campaigns, setCampaigns] = useState<LocalCampaign[]>([]);
  const [smartleadCampaigns, setSmartleadCampaigns] = useState<SmartleadCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LocalCampaign | null>(null);
  const [linkingFor, setLinkingFor] = useState<SmartleadCampaign | null>(null);
  const [setupWizard, setSetupWizard] = useState<{ smartleadCampaignId: number; campaignName: string; localCampaignId?: string; initialSequences?: Array<{ subject: string; body: string; delayDays: number }>; initialLeads?: Array<{ email: string; first_name: string; last_name: string; company_name: string }> } | null>(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError("");
    try {
      const [localRes, slRes] = await Promise.all([
        fetch(`/api/client-campaigns?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" }),
        fetch(`/api/portal/smartlead?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" }),
      ]);
      const localData = await localRes.json();
      const slData = await slRes.json().catch(() => ({}));
      if (!localRes.ok) { setError(localData.error || "Failed to load campaigns"); return; }
      setCampaigns(localData.campaigns || []);
      setSmartleadCampaigns(Array.isArray(slData?.campaigns) ? slData.campaigns : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!editCampaignId || campaigns.length === 0) return;
    const target = campaigns.find((c) => c.id === editCampaignId);
    if (!target) return;
    void editInWizard(target);
    onConsumedEditId?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editCampaignId, campaigns, onConsumedEditId]);

  const merged = useMemo<MergedRow[]>(() => {
    const localByLinked = new Map<number, LocalCampaign>();
    for (const c of campaigns) {
      if (c.smartleadCampaignId) localByLinked.set(c.smartleadCampaignId, c);
    }
    const rows: MergedRow[] = [];

    for (const c of campaigns) {
      const linked = c.smartleadCampaignId ? smartleadCampaigns.find((s) => s.campaign_id === c.smartleadCampaignId) : undefined;
      rows.push({
        key: `local-${c.id}`,
        origin: "local",
        local: c,
        smartlead: linked,
        displayName: c.name,
        status: c.status,
        owner: c.owner,
        month: c.month,
        year: c.year,
        smartleadCampaignId: c.smartleadCampaignId,
        liveSent: linked ? toNum(linked.sent_count) : undefined,
        liveTotal: linked ? toNum(linked.total_count) : undefined,
        liveReplies: linked ? toNum(linked.reply_count) : undefined,
        livePositive: linked ? toNum(linked.positive_reply_count) : undefined,
        liveBounces: linked ? toNum(linked.bounce_count) : undefined,
      });
    }

    for (const s of smartleadCampaigns) {
      if (localByLinked.has(s.campaign_id)) continue;
      rows.push({
        key: `sl-${s.campaign_id}`,
        origin: "smartlead",
        smartlead: s,
        displayName: s.name,
        status: inferStatus(s.status),
        owner: "",
        month: "",
        year: s.created_at ? new Date(s.created_at).getFullYear() : "",
        smartleadCampaignId: s.campaign_id,
        liveSent: toNum(s.sent_count),
        liveTotal: toNum(s.total_count),
        liveReplies: toNum(s.reply_count),
        livePositive: toNum(s.positive_reply_count),
        liveBounces: toNum(s.bounce_count),
      });
    }

    const sorted = rows.sort((a, b) => {
      const aDate = a.local?.createdAt || a.smartlead?.created_at || "";
      const bDate = b.local?.createdAt || b.smartlead?.created_at || "";
      return bDate.localeCompare(aDate);
    });

    // Only surface the campaigns the admin explicitly picked for this client.
    // When no selection exists yet, show everything (unchanged behaviour).
    // Unlinked drafts (no Smartlead id) always stay so new campaigns are visible.
    const surfaced = new Set((surfacedIds || []).map((v) => String(v).trim()).filter(Boolean));
    if (surfaced.size === 0) return sorted;
    return sorted.filter((r) => r.smartleadCampaignId == null || surfaced.has(String(r.smartleadCampaignId)));
  }, [campaigns, smartleadCampaigns, surfacedIds]);

  async function editInWizard(c: LocalCampaign) {
    if (!c.smartleadCampaignId) { setEditing(c); setShowForm(true); return; }
    setCreating(true);
    try {
      let initialSequences: Array<{ subject: string; body: string; delayDays: number }> | undefined;
      let initialLeads: Array<{ email: string; first_name: string; last_name: string; company_name: string }> | undefined;
      try {
        const [detRes, audRes] = await Promise.all([
          fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}`, { cache: "no-store" }),
          fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}/audience`, { cache: "no-store" }),
        ]);
        if (detRes.ok) {
          const data = await detRes.json();
          const raw = Array.isArray(data?.smartleadSequences) ? data.smartleadSequences : [];
          const mapped = raw
            .map((s: Record<string, unknown>) => ({ subject: String(s.subject || ""), body: String(s.body || ""), delayDays: Number(s.delayDays) || 0 }))
            .filter((s: { subject: string; body: string }) => s.subject || s.body);
          if (mapped.length) initialSequences = mapped;
        }
        if (audRes.ok) {
          const aud = await audRes.json();
          const leadRows = Array.isArray(aud?.leads) ? aud.leads : [];
          const mappedLeads = leadRows
            .map((l: Record<string, unknown>) => ({ email: String(l.email || ""), first_name: String(l.firstName || l.first_name || ""), last_name: String(l.lastName || l.last_name || ""), company_name: String(l.company || l.company_name || "") }))
            .filter((l: { email: string }) => l.email);
          if (mappedLeads.length) initialLeads = mappedLeads;
        }
      } catch { /* fall through with no pre-filled data */ }
      setSetupWizard({
        smartleadCampaignId: Number(c.smartleadCampaignId),
        campaignName: c.name || "Campaign",
        localCampaignId: c.id,
        initialSequences,
        initialLeads,
      });
    } finally {
      setCreating(false);
    }
  }

  async function startNewCampaign() {
    if (creating) return;
    setCreating(true);
    try {
      const now = new Date();
      const month = now.toLocaleString("en-US", { month: "long" });
      const res = await fetch(`/api/client-campaigns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Untitled Campaign",
          month,
          year: now.getFullYear(),
          status: "planning",
          owner: user?.name || user?.email || "",
          pushToSmartlead: true,
          projectId,
          clientName: clientName || "",
          createdBy: user?.email || "",
        }),
      });
      if (!res.ok) throw new Error("Create failed");
      const data = await res.json();
      await load();
      if (data.smartleadPushError || !data.campaign?.smartleadCampaignId) {
        alert(`Couldn't start the campaign builder:\n\n${data.smartleadPushError || "the campaign service did not return a campaign id."}`);
        return;
      }
      setSetupWizard({
        smartleadCampaignId: Number(data.campaign.smartleadCampaignId),
        campaignName: data.campaign.name || "Untitled Campaign",
        localCampaignId: data.campaign.id,
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to start a new campaign");
    } finally {
      setCreating(false);
    }
  }

  async function handleSave(payload: Partial<LocalCampaign> & { pushToSmartlead?: boolean }): Promise<string | null> {
    try {
      if (editing) {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(editing.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error("Update failed");
        const data = await res.json();
        setShowForm(false);
        setEditing(null);
        await load();
        return data.campaign?.id || editing.id;
      } else {
        const res = await fetch(`/api/client-campaigns`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, projectId, clientName: clientName || "", createdBy: user?.email || "" }),
        });
        if (!res.ok) throw new Error("Create failed");
        const data = await res.json();
        setShowForm(false);
        setEditing(null);
        setLinkingFor(null);
        await load();
        if (data.smartleadPushError) {
          alert(`Campaign saved, but publishing it live failed:\n\n${data.smartleadPushError}`);
        } else if (data.smartleadPushed && data.campaign?.smartleadCampaignId) {
          setSetupWizard({
            smartleadCampaignId: Number(data.campaign.smartleadCampaignId),
            campaignName: data.campaign.name || "New campaign",
            localCampaignId: data.campaign.id,
          });
        }
        return data.campaign?.id || null;
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : "Save error");
      return null;
    }
  }

  async function handleDelete(c: LocalCampaign) {
    if (!confirm(`Delete "${c.name}"? This can't be undone.`)) return;
    try {
      const res = await fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Delete failed");
      if (data.smartleadError) alert(`Deleted here, but couldn't delete from the sending platform: ${data.smartleadError}`);
      await load();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Delete error");
    }
  }

  function openIntelligence(row: MergedRow) {
    if (row.origin === "local" && row.local) {
      router.push(`/client/${projectId}/campaigns/${encodeURIComponent(row.local.id)}`);
      return;
    }
    if (row.origin === "smartlead" && row.smartlead) {
      setLinkingFor(row.smartlead);
    }
  }

  async function linkSmartleadAndOpen(s: SmartleadCampaign, extras: Partial<LocalCampaign>) {
    setEditing(null);
    const id = await handleSave({
      name: s.name,
      month: extras.month || (s.created_at ? MONTHS[new Date(s.created_at).getMonth()] : ""),
      year: extras.year || (s.created_at ? new Date(s.created_at).getFullYear() : new Date().getFullYear()),
      status: inferStatus(s.status) as LocalCampaign["status"],
      owner: extras.owner || "",
      description: extras.description || "",
      targetLeads: extras.targetLeads || toNum(s.total_count),
      targetMeetings: extras.targetMeetings || 0,
      targetSignups: extras.targetSignups || 0,
      angles: extras.angles || [],
      smartleadCampaignId: s.campaign_id,
    });
    if (id) router.push(`/client/${projectId}/campaigns/${encodeURIComponent(id)}`);
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center">
            <Megaphone size={16} />
          </div>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900">Client Campaigns</h2>
            <p className="text-[11.5px] text-slate-500">{merged.length} {merged.length === 1 ? "campaign" : "campaigns"} for this client</p>
          </div>
        </div>
        {isEditor && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setEditing(null); setShowForm(true); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold rounded-lg transition-colors"
            >
              Advanced
            </button>
            <button
              type="button"
              onClick={startNewCampaign}
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#6800FF] hover:bg-[#5800DD] disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} New Campaign
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 px-5 py-12 flex items-center justify-center text-sm text-slate-500">
          <Loader2 size={14} className="animate-spin mr-2" /> Loading campaigns…
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      ) : merged.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-12 text-center text-sm text-slate-500">
          <Megaphone size={28} className="mx-auto mb-2 text-slate-300" />
          <p>No campaigns yet for this client.</p>
          {isEditor && <p className="mt-1 text-[12px]">Click <span className="font-semibold text-[#6800FF]">New Campaign</span> to create the first one.</p>}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {merged.map((row) => (
            <CampaignCard
              key={row.key}
              row={row}
              isEditor={isEditor}
              onOpen={() => openIntelligence(row)}
              onEdit={() => row.local && void editInWizard(row.local)}
              onDelete={() => row.local && handleDelete(row.local)}
            />
          ))}
        </div>
      )}

      {showForm && (
        <CampaignForm
          initial={editing}
          clientName={clientName || ""}
          ownerDefault={user?.name || ""}
          onCancel={() => { setShowForm(false); setEditing(null); }}
          onSave={async (p) => { await handleSave(p); }}
        />
      )}

      {linkingFor && (
        <LinkSmartleadModal
          campaign={linkingFor}
          ownerDefault={user?.name || ""}
          onCancel={() => setLinkingFor(null)}
          onLink={async (extras) => { await linkSmartleadAndOpen(linkingFor, extras); }}
        />
      )}

      {setupWizard && (
        <CampaignSetupWizard
          smartleadCampaignId={setupWizard.smartleadCampaignId}
          campaignName={setupWizard.campaignName}
          localCampaignId={setupWizard.localCampaignId}
          initialSequences={setupWizard.initialSequences}
          initialLeads={setupWizard.initialLeads}
          projectId={projectId}
          actorEmail={user?.email || ""}
          onClose={() => setSetupWizard(null)}
          onDone={() => { void load(); }}
        />
      )}
    </section>
  );
}

function CampaignCard({
  row, isEditor, onOpen, onEdit, onDelete,
}: {
  row: MergedRow;
  isEditor: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const status = String(row.status);
  const statusCls = STATUS_BADGE[status] || STATUS_BADGE.planning;
  const liveSent = row.liveSent || 0;
  const liveTotal = row.liveTotal || 0;
  const liveReplies = row.liveReplies || 0;
  const liveBounces = row.liveBounces || 0;
  const targetLeads = row.local?.targetLeads || 0;
  const targetMeetings = row.local?.targetMeetings || 0;
  const targetSignups = row.local?.targetSignups || 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 hover:shadow-sm transition-all flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <button onClick={onOpen} className="text-[14px] font-bold text-slate-900 hover:text-[#6800FF] truncate text-left" title={row.displayName}>
              {row.displayName}
            </button>
            {row.origin === "smartlead" && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700">
                <Zap size={8} /> Live
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {row.month || "—"} {row.year || ""}{row.owner ? ` · ${row.owner}` : ""}
          </p>
        </div>
        <span className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${statusCls}`}>{status}</span>
      </div>

      {row.local?.description && <p className="mt-2 text-[12px] text-slate-600 line-clamp-2">{row.local.description}</p>}

      {row.smartlead ? (
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          <LiveMini label="Leads" value={liveTotal} />
          <LiveMini label="Sent" value={liveSent} sub={liveTotal ? pct(liveSent, liveTotal) : undefined} />
          <LiveMini label="Replies" value={liveReplies} sub={liveSent ? pct(liveReplies, liveSent) : undefined} />
          <LiveMini label="Bounces" value={liveBounces} sub={liveSent ? pct(liveBounces, liveSent) : undefined} />
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          <LiveMini label="Leads" value={targetLeads} />
          <LiveMini label="Meetings" value={targetMeetings} />
          <LiveMini label="Signups" value={targetSignups} />
        </div>
      )}

      {row.smartleadCampaignId && (
        <p className="mt-2 inline-flex items-center gap-1 text-[10.5px] text-slate-500 font-mono">
          <Check size={10} className="text-emerald-500" /> Campaign #{row.smartleadCampaignId}
        </p>
      )}

      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-semibold text-[#6800FF] hover:bg-[#f0e6ff] rounded-md transition-colors"
        >
          <Eye size={12} /> {row.origin === "smartlead" ? "Link & View" : "View Intelligence"}
        </button>
        {isEditor && row.origin === "local" && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onEdit}
              className="p-1.5 rounded-md text-slate-400 hover:text-[#6800FF] hover:bg-[#f0e6ff] transition-colors"
              title="Edit"
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
              title="Delete"
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function LiveMini({ label, value, sub }: { label: string; value: number; sub?: string }) {
  const muted = value === 0;
  return (
    <div className="bg-slate-50 rounded-lg px-2 py-1.5 text-center">
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`text-[13px] font-bold tabular-nums leading-none mt-0.5 ${muted ? "text-slate-400" : "text-slate-900"}`}>{value.toLocaleString()}</p>
      {sub && !muted && <p className="text-[9px] text-slate-400 mt-0.5 tabular-nums">{sub}</p>}
    </div>
  );
}

function CampaignForm({
  initial,
  clientName,
  ownerDefault,
  onCancel,
  onSave,
}: {
  initial: LocalCampaign | null;
  clientName: string;
  ownerDefault: string;
  onCancel: () => void;
  onSave: (payload: Partial<LocalCampaign> & { pushToSmartlead?: boolean }) => void;
}) {
  const now = new Date();
  const [name, setName] = useState(initial?.name || "");
  const [month, setMonth] = useState(initial?.month || MONTHS[now.getMonth()]);
  const [year, setYear] = useState<number>(initial?.year || now.getFullYear());
  const [status, setStatus] = useState<LocalCampaign["status"]>(initial?.status || "planning");
  const [owner, setOwner] = useState(initial?.owner || ownerDefault);
  const [description, setDescription] = useState(initial?.description || "");
  const [targetLeads, setTargetLeads] = useState<number>(initial?.targetLeads || 0);
  const [targetMeetings, setTargetMeetings] = useState<number>(initial?.targetMeetings || 0);
  const [targetSignups, setTargetSignups] = useState<number>(initial?.targetSignups || 0);
  const [angles, setAngles] = useState<string>((initial?.angles || []).join(", "));
  const [workingNotes, setWorkingNotes] = useState(initial?.workingNotes || "");
  const [notWorkingNotes, setNotWorkingNotes] = useState(initial?.notWorkingNotes || "");
  const [smartleadId, setSmartleadId] = useState<string>(initial?.smartleadCampaignId ? String(initial.smartleadCampaignId) : "");
  const [pushToSmartlead, setPushToSmartlead] = useState<boolean>(!initial);
  const [sequenceSteps, setSequenceSteps] = useState<Array<{ step: number; delayDays: number; subject: string; body: string }>>(
    initial?.sequenceSteps?.length
      ? initial.sequenceSteps.map((s, i) => ({ step: s.step || i + 1, delayDays: s.delayDays || 0, subject: s.subject || "", body: s.body || "" }))
      : [{ step: 1, delayDays: 0, subject: "", body: "" }],
  );

  const canPush = !initial && !smartleadId.trim();

  function updateStep(i: number, patch: Partial<{ step: number; delayDays: number; subject: string; body: string }>) {
    setSequenceSteps((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }
  function addStep() {
    setSequenceSteps((prev) => [...prev, { step: prev.length + 1, delayDays: 2, subject: "", body: "" }]);
  }
  function removeStep(i: number) {
    setSequenceSteps((prev) => prev.filter((_, idx) => idx !== i).map((s, idx) => ({ ...s, step: idx + 1 })));
  }

  function submit() {
    if (!name.trim()) { alert("Campaign name is required"); return; }
    const cleaned = sequenceSteps
      .map((s, i) => ({ step: i + 1, delayDays: s.delayDays || 0, subject: s.subject.trim(), body: s.body.trim() }))
      .filter((s) => s.subject || s.body);
    onSave({
      name: name.trim(),
      month,
      year,
      status,
      owner,
      description,
      targetLeads,
      targetMeetings,
      targetSignups,
      angles: angles.split(",").map((a) => a.trim()).filter(Boolean),
      workingNotes,
      notWorkingNotes,
      smartleadCampaignId: smartleadId.trim() ? Number(smartleadId.trim()) : null,
      sequenceSteps: cleaned,
      pushToSmartlead: canPush && pushToSmartlead,
    });
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onCancel} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{initial ? "Edit Campaign" : "New Campaign"}</h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">{clientName}</p>
          </div>
          <button onClick={onCancel} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>

        <div className="p-6 space-y-4">
          <Field label="Campaign Name *">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g., Expansion Focus" />
          </Field>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Month">
              <select value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls}>
                <option value="">—</option>
                {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Year">
              <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
            <Field label="Status">
              <select value={status} onChange={(e) => setStatus(e.target.value as LocalCampaign["status"])} className={inputCls}>
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </Field>
          </div>

          <Field label="Owner">
            <input value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls} placeholder="Owner name" />
          </Field>

          <Field label="Description">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={`${inputCls} resize-none`} placeholder="Campaign theme, audience, goals..." />
          </Field>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Target Leads">
              <input type="number" value={targetLeads} onChange={(e) => setTargetLeads(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
            <Field label="Target Meetings">
              <input type="number" value={targetMeetings} onChange={(e) => setTargetMeetings(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
            <Field label="Target Signups">
              <input type="number" value={targetSignups} onChange={(e) => setTargetSignups(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
          </div>

          <Field label="Angles (comma-separated)">
            <input value={angles} onChange={(e) => setAngles(e.target.value)} className={inputCls} placeholder="Compliance, Operational Efficiency, Cost Savings" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="What's Working">
              <textarea value={workingNotes} onChange={(e) => setWorkingNotes(e.target.value)} rows={3} className={`${inputCls} resize-none`} placeholder="Insights, winning approaches..." />
            </Field>
            <Field label="What's Not Working">
              <textarea value={notWorkingNotes} onChange={(e) => setNotWorkingNotes(e.target.value)} rows={3} className={`${inputCls} resize-none`} placeholder="Issues, drop-offs..." />
            </Field>
          </div>

          <Field label="Campaign ID (optional)">
            <input value={smartleadId} onChange={(e) => setSmartleadId(e.target.value)} className={inputCls} placeholder="Link to a campaign for live metrics" disabled={!initial && pushToSmartlead} />
            {!initial && pushToSmartlead && (
              <p className="text-[10.5px] text-slate-400 mt-1">Auto-filled after the campaign is created.</p>
            )}
          </Field>

          <div className="border-t border-slate-100 pt-4 -mx-6 px-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-[12px] font-bold text-slate-900">Email Sequence</p>
                <p className="text-[10.5px] text-slate-500">Each step is a follow-up email with a delay from the previous one.</p>
              </div>
              <button type="button" onClick={addStep} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#6800FF] hover:bg-[#f0e6ff] rounded">
                <Plus size={11} /> Add step
              </button>
            </div>
            <div className="space-y-3">
              {sequenceSteps.map((s, i) => (
                <div key={i} className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-bold text-slate-700">Step {i + 1}</p>
                    {sequenceSteps.length > 1 && (
                      <button type="button" onClick={() => removeStep(i)} className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-white">
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-[80px_1fr] gap-2 mb-2 items-center">
                    <input
                      type="number"
                      min={0}
                      value={s.delayDays}
                      onChange={(e) => updateStep(i, { delayDays: Number(e.target.value) || 0 })}
                      className={inputCls}
                      placeholder="days"
                    />
                    <input
                      value={s.subject}
                      onChange={(e) => updateStep(i, { subject: e.target.value })}
                      className={inputCls}
                      placeholder={i === 0 ? "Subject line" : "Subject (or empty for inline reply)"}
                    />
                  </div>
                  <textarea
                    value={s.body}
                    onChange={(e) => updateStep(i, { body: e.target.value })}
                    rows={3}
                    className={`${inputCls} resize-none`}
                    placeholder="Email body... use {{first_name}} for personalization tokens."
                  />
                </div>
              ))}
            </div>
          </div>

          {canPush && (
            <label className="flex items-start gap-2 cursor-pointer select-none bg-violet-50 border border-violet-200 rounded-lg p-3">
              <input
                type="checkbox"
                checked={pushToSmartlead}
                onChange={(e) => setPushToSmartlead(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#6800FF]"
              />
              <div>
                <p className="text-[12.5px] font-semibold text-slate-900">Also publish this campaign live</p>
                <p className="text-[11px] text-slate-600 mt-0.5">Pushes the campaign name and sequence steps to the sending engine. You&apos;ll still need to add leads, email accounts, and a schedule before it can send.</p>
              </div>
            </label>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">{initial ? "Save changes" : (pushToSmartlead && canPush ? "Create & publish live" : "Create campaign")}</button>
        </div>
      </div>
    </>
  );
}

function LinkSmartleadModal({
  campaign,
  ownerDefault,
  onCancel,
  onLink,
}: {
  campaign: SmartleadCampaign;
  ownerDefault: string;
  onCancel: () => void;
  onLink: (extras: Partial<LocalCampaign>) => void;
}) {
  const createdMonth = campaign.created_at ? MONTHS[new Date(campaign.created_at).getMonth()] : MONTHS[new Date().getMonth()];
  const createdYear = campaign.created_at ? new Date(campaign.created_at).getFullYear() : new Date().getFullYear();
  const [month, setMonth] = useState(createdMonth);
  const [year, setYear] = useState<number>(createdYear);
  const [owner, setOwner] = useState(ownerDefault);
  const [description, setDescription] = useState("");
  const [targetLeads, setTargetLeads] = useState<number>(toNum(campaign.total_count));
  const [targetMeetings, setTargetMeetings] = useState<number>(0);
  const [targetSignups, setTargetSignups] = useState<number>(0);
  const [angles, setAngles] = useState<string>("");

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onCancel} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-100">
          <h3 className="text-lg font-bold text-slate-900">Link Campaign</h3>
          <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">{campaign.name} · Campaign #{campaign.campaign_id}</p>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-[12px] text-slate-600">
            This campaign hasn&apos;t been linked yet. Save it as a local campaign to track targets, angles, and meeting outcomes alongside live metrics.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Month">
              <select value={month} onChange={(e) => setMonth(e.target.value)} className={inputCls}>
                <option value="">—</option>
                {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Year">
              <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
          </div>

          <Field label="Owner">
            <input value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls} placeholder="Owner name" />
          </Field>

          <Field label="Description (optional)">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={`${inputCls} resize-none`} placeholder="Campaign theme, audience, goals..." />
          </Field>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Target Leads">
              <input type="number" value={targetLeads} onChange={(e) => setTargetLeads(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
            <Field label="Target Meetings">
              <input type="number" value={targetMeetings} onChange={(e) => setTargetMeetings(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
            <Field label="Target Signups">
              <input type="number" value={targetSignups} onChange={(e) => setTargetSignups(Number(e.target.value) || 0)} className={inputCls} />
            </Field>
          </div>

          <Field label="Angles (comma-separated)">
            <input value={angles} onChange={(e) => setAngles(e.target.value)} className={inputCls} placeholder="Compliance, Operational Efficiency, Cost Savings" />
          </Field>
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onCancel} className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
          <button
            onClick={() => onLink({
              month, year, owner, description,
              targetLeads, targetMeetings, targetSignups,
              angles: angles.split(",").map((a) => a.trim()).filter(Boolean),
            })}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
          >
            Link & open
          </button>
        </div>
      </div>
    </>
  );
}

const inputCls = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{label}</label>
      {children}
    </div>
  );
}
