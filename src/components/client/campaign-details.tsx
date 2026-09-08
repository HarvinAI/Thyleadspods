"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Pencil, Trash2, Eye, Megaphone, Check, Zap, ListX, MoreVertical, Pause, Play, Square, Archive, Tag, Users, Copy } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { canWriteFor } from "@/lib/admin-tabs";
import { useRouter } from "next/navigation";
import CampaignSetupWizard from "@/components/client/campaign-setup-wizard";
import { defaultCampaignName } from "@/lib/campaign-naming";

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
  snapshotLeads?: number;
  /** Exact progress through the sequence, computed server-side from per-lead positions. */
  completionPct?: number | null;
  sequenceLength?: number;
  leadStats?: { total: number; notStarted: number; inProgress: number; completed: number; blocked: number } | null;
  liveStats?: { sent: number; total: number; opens: number; replies: number; positive: number; bounces: number; unsub: number } | null;
  angles: string[];
  workingNotes: string;
  notWorkingNotes: string;
  smartleadCampaignId: number | null;
  sequenceSteps: Array<{ step: number; delayDays: number; subject: string; body: string }>;
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
};

type SmartleadCampaign = {
  campaign_id: number;
  name: string;
  status: string;
  created_at?: string;
  start_date?: string;
  sent_count?: number | string;
  total_count?: number | string;
  open_count?: number | string;
  unique_open_count?: number | string;
  click_count?: number | string;
  reply_count?: number | string;
  unique_reply_count?: number | string;
  positive_reply_count?: number | string;
  bounce_count?: number | string;
  unsubscribed_count?: number | string;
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
  liveOpens?: number;
  liveReplies?: number;
  livePositive?: number;
  liveBounces?: number;
  liveUnsub?: number;
  liveStart?: string;
  showLive?: boolean;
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
  const v = (s || "").toLowerCase().trim();
  if (v === "active" || v === "start" || v === "started" || v === "running") return "active";
  if (v === "paused" || v === "pause") return "paused";
  if (v === "completed" || v === "complete") return "completed";
  if (v === "stopped" || v === "stop") return "stopped";
  if (v === "drafted" || v === "draft") return "drafted";
  if (v === "archived") return "archived";
  // No/unknown status → treat as planning rather than showing "unknown".
  if (!v || v === "unknown") return "planning";
  return v;
}

export default function CampaignDetails({
  projectId,
  clientName,
  editCampaignId,
  onConsumedEditId,
  surfacedIds,
  onSurfacedIdsChange,
  onOpenCampaign,
}: {
  projectId: string;
  clientName?: string;
  editCampaignId?: string | null;
  onConsumedEditId?: () => void;
  surfacedIds?: Array<string | number>;
  onSurfacedIdsChange?: (ids: string[]) => void;
  onOpenCampaign?: (smartleadCampaignId: number | null, localId?: string) => void;
}) {
  const { user } = useAuth();
  // A company running the platform for its own outbound is not looking at a client's work.
  const isEnterpriseWorkspace = user?.accountType === "enterprise";
  const router = useRouter();
  const isEditor = !!user && canWriteFor(user.role, user.clientAccess, projectId);

  const [campaigns, setCampaigns] = useState<LocalCampaign[]>([]);
  const [smartleadCampaigns, setSmartleadCampaigns] = useState<SmartleadCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<LocalCampaign | null>(null);
  const [linkingFor, setLinkingFor] = useState<SmartleadCampaign | null>(null);
  // Optimistic status per Smartlead campaign id, applied on top of whatever the server
  // last reported. Cleared once a reload comes back carrying the same value.
  const [statusOverrides, setStatusOverrides] = useState<Record<string, string>>({});
  const [setupWizard, setSetupWizard] = useState<{ smartleadCampaignId: number; campaignName: string; localCampaignId?: string; initialSequences?: Array<{ subject: string; body: string; delayDays: number }>; initialLeads?: Array<{ email: string; first_name: string; last_name: string; company_name: string }>; initialStatus?: string } | null>(null);
  // Styled in-app modal for card actions (replaces browser prompt/confirm).
  const [actionModal, setActionModal] = useState<null | {
    kind: "input" | "confirm";
    title: string;
    description?: string;
    inputLabel?: string;
    placeholder?: string;
    initialValue?: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: (value: string) => unknown | Promise<unknown>;
  }>(null);
  const openInput = (o: { title: string; description?: string; inputLabel?: string; placeholder?: string; initialValue?: string; confirmLabel: string; onConfirm: (v: string) => unknown | Promise<unknown> }) => setActionModal({ kind: "input", ...o });
  const openConfirm = (o: { title: string; description?: string; confirmLabel: string; danger?: boolean; onConfirm: () => unknown | Promise<unknown> }) => setActionModal({ kind: "confirm", ...o, onConfirm: () => o.onConfirm() });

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
      // Snapshot fallback (DB-first): when the live Smartlead list is empty/rate-limited,
      // use the worker-synced snapshot so the new card design still renders for every
      // linked campaign (this is why some clients, e.g. Nova, showed the old design).
      const snap = c.liveStats;
      const isLinked = !!c.smartleadCampaignId;
      rows.push({
        key: `local-${c.id}`,
        origin: "local",
        local: c,
        smartlead: linked,
        displayName: c.name,
        // When a campaign is linked to Smartlead, its status is ALWAYS the live
        // Smartlead status (active/paused/completed/stopped/…) — never the manual
        // local value. Only unlinked/local campaigns keep their own status.
        status: statusOverrides[String(c.smartleadCampaignId ?? "")] || (linked ? inferStatus(linked.status) : (c.status || "planning")),
        owner: c.owner,
        month: c.month,
        year: c.year,
        smartleadCampaignId: c.smartleadCampaignId,
        showLive: isLinked,
        liveSent: linked ? toNum(linked.sent_count) : (snap ? snap.sent : undefined),
        liveTotal: linked ? toNum(linked.total_count) : (snap ? snap.total : undefined),
        liveOpens: linked ? (toNum(linked.unique_open_count) || toNum(linked.open_count)) : (snap ? snap.opens : undefined),
        liveReplies: linked ? (toNum(linked.unique_reply_count) || toNum(linked.reply_count)) : (snap ? snap.replies : undefined),
        livePositive: linked ? toNum(linked.positive_reply_count) : (snap ? snap.positive : undefined),
        liveBounces: linked ? toNum(linked.bounce_count) : (snap ? snap.bounces : undefined),
        liveUnsub: linked ? toNum(linked.unsubscribed_count) : (snap ? snap.unsub : undefined),
        liveStart: linked?.start_date || linked?.created_at || c.createdAt,
      });
    }

    for (const s of smartleadCampaigns) {
      if (localByLinked.has(s.campaign_id)) continue;
      rows.push({
        key: `sl-${s.campaign_id}`,
        origin: "smartlead",
        smartlead: s,
        displayName: s.name,
        status: statusOverrides[String(s.campaign_id)] || inferStatus(s.status),
        owner: "",
        month: "",
        year: s.created_at ? new Date(s.created_at).getFullYear() : "",
        smartleadCampaignId: s.campaign_id,
        showLive: true,
        liveSent: toNum(s.sent_count),
        liveTotal: toNum(s.total_count),
        liveOpens: toNum(s.unique_open_count) || toNum(s.open_count),
        liveReplies: toNum(s.unique_reply_count) || toNum(s.reply_count),
        livePositive: toNum(s.positive_reply_count),
        liveBounces: toNum(s.bounce_count),
        liveUnsub: toNum(s.unsubscribed_count),
        liveStart: s.start_date || s.created_at,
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
    //
    // This runs BEFORE the duplicate-name collapse below, and the order matters: a
    // campaign the admin had pinned was being evicted by an unpinned twin that merely
    // shared its name, so the pinned one silently never appeared. Filtering first means
    // the collapse can only ever choose between cards that were actually asked for.
    const surfaced = new Set((surfacedIds || []).map((v) => String(v).trim()).filter(Boolean));
    const visible = surfaced.size === 0
      ? sorted
      : sorted.filter((r) => r.smartleadCampaignId == null || surfaced.has(String(r.smartleadCampaignId)));

    // Collapse duplicate cards that share the same name (e.g. "CleverTap Bulk August"
    // vs "Clevertap Bulk August") — keep the most substantive one (active + most leads
    // + linked), drop the empty/stale twin so the same campaign isn't shown twice.
    const rowRank = (r: MergedRow): number => {
      const leads = Math.max(r.local?.snapshotLeads || 0, r.local?.leadStats?.total || 0);
      const st = String(r.status);
      const statusBonus = st === "active" ? 5_000_000 : st === "paused" ? 3_000_000 : st === "completed" ? 1_000_000 : 0;
      const linkedBonus = r.smartleadCampaignId ? 500_000 : 0;
      return leads + statusBonus + linkedBonus;
    };
    // Two campaigns that were BOTH explicitly pinned are two deliberate choices, even if
    // they carry the same name — so they are keyed by id and can never collapse into one.
    const dedupKey = (r: MergedRow): string => {
      const id = r.smartleadCampaignId;
      if (id != null && surfaced.has(String(id))) return `id:${id}`;
      return `name:${String(r.displayName || "").trim().toLowerCase().replace(/\s+/g, " ")}`;
    };
    const bestByKey = new Map<string, MergedRow>();
    for (const r of visible) {
      const k = dedupKey(r);
      if (k === "name:") continue;
      const cur = bestByKey.get(k);
      if (!cur || rowRank(r) > rowRank(cur)) bestByKey.set(k, r);
    }
    const keepKeys = new Set(Array.from(bestByKey.values()).map((r) => r.key));
    return visible.filter((r) => dedupKey(r) === "name:" || keepKeys.has(r.key));
  }, [campaigns, smartleadCampaigns, surfacedIds, statusOverrides]);

  async function editInWizard(c: LocalCampaign) {
    setCreating(true);
    // Unlinked campaigns get pushed to the sending platform first so everything
    // opens in the single create/edit wizard (no separate legacy form).
    if (!c.smartleadCampaignId) {
      try {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pushToSmartlead: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.campaign?.smartleadCampaignId) throw new Error(data.error || "Couldn't open the campaign builder.");
        await load();
        setSetupWizard({ smartleadCampaignId: Number(data.campaign.smartleadCampaignId), campaignName: c.name || "Campaign", localCampaignId: c.id });
      } catch (e) {
        alert(e instanceof Error ? e.message : "Couldn't open the campaign builder.");
      } finally {
        setCreating(false);
      }
      return;
    }
    try {
      let initialSequences: Array<{ subject: string; body: string; delayDays: number }> | undefined;
      let initialLeads: Array<{ email: string; first_name: string; last_name: string; company_name: string }> | undefined;
      try {
        // Fetch the LIVE Smartlead sequence (same source as the Settings panel) so the
        // wizard shows every step in sync with Smartlead — not the possibly-stale snapshot.
        const [seqRes, audRes] = await Promise.all([
          fetch(`/api/smartlead/campaigns/${Number(c.smartleadCampaignId)}/sequences?actor=${encodeURIComponent(user?.email || "")}`, { cache: "no-store" }),
          fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}/audience`, { cache: "no-store" }),
        ]);
        if (seqRes.ok) {
          const data = await seqRes.json();
          // Prefer the RAW editor template we stored (tokens like %sender-name% and
          // spintax preserved) over Smartlead's expanded/hard-coded copy.
          const editorRaw = Array.isArray(data?.editorSequences) ? data.editorSequences : [];
          if (editorRaw.length) {
            initialSequences = editorRaw
              .map((s: Record<string, unknown>) => ({ step: Number(s.step) || 0, subject: String(s.subject || ""), body: String(s.body || ""), delayDays: Number(s.delayDays) || 0 }))
              .sort((a: { step: number }, b: { step: number }) => a.step - b.step)
              .map((s: { subject: string; body: string; delayDays: number }) => ({ subject: s.subject, body: s.body, delayDays: s.delayDays }));
          }
          const raw = Array.isArray(data?.sequences) ? data.sequences : [];
          const mapped = raw
            .map((s: Record<string, unknown>) => {
              const variants = (s.sequence_variants || s.seq_variants) as Array<{ subject?: string; email_body?: string }> | undefined;
              const v = Array.isArray(variants) ? variants[0] : undefined;
              const dd = s.seq_delay_details as { delay_in_days?: number; delayInDays?: number } | undefined;
              const delay = dd?.delay_in_days ?? dd?.delayInDays ?? 0;
              return {
                step: Number(s.seq_number) || 0,
                subject: String(v?.subject ?? s.subject ?? "").trim(),
                body: String(v?.email_body ?? s.email_body ?? "").trim(),
                delayDays: Number(delay) || 0,
              };
            })
            .sort((a: { step: number }, b: { step: number }) => a.step - b.step)
            .map((s: { subject: string; body: string; delayDays: number }) => ({ subject: s.subject, body: s.body, delayDays: s.delayDays }));
          // Only fall back to Smartlead's copy when we have no stored raw template.
          if (!initialSequences && mapped.length) initialSequences = mapped;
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
        initialStatus: c.status,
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
          name: defaultCampaignName(clientName || ""),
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
        campaignName: data.campaign.name || defaultCampaignName(clientName || ""),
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

  async function doDelete(c: LocalCampaign) {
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
  function handleDelete(c: LocalCampaign) {
    openConfirm({ title: `Delete "${c.name}"?`, description: "This permanently deletes the campaign and can't be undone.", confirmLabel: "Delete Campaign", danger: true, onConfirm: () => doDelete(c) });
  }

  async function doRemoveFromList(row: MergedRow) {
    try {
      if (row.origin === "local" && row.local) {
        const res = await fetch(`/api/client-campaigns/${encodeURIComponent(row.local.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ archived: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Couldn't remove from list");
        await load();
        return;
      }
      if (row.smartleadCampaignId != null) {
        const nextIds = (surfacedIds || []).map((v) => String(v).trim()).filter(Boolean).filter((id) => id !== String(row.smartleadCampaignId));
        const res = await fetch("/api/projects", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: projectId, data: { smartleadCampaignIds: nextIds } }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Couldn't remove from list");
        onSurfacedIdsChange?.(nextIds);
        await load();
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : "Couldn't remove from list");
    }
  }
  function handleRemoveFromList(row: MergedRow) {
    const desc = row.origin === "local"
      ? "The campaign and its data are kept — it's just hidden from this client's list."
      : "The campaign is kept on the sending platform — it's just un-pinned from this client's list.";
    openConfirm({ title: `Remove "${row.displayName}" from this list?`, description: desc, confirmLabel: "Remove", onConfirm: () => doRemoveFromList(row) });
  }

  function openIntelligence(row: MergedRow) {
    if (onOpenCampaign) {
      onOpenCampaign(row.smartleadCampaignId ?? null, row.origin === "local" && row.local ? row.local.id : undefined);
      return;
    }
    // Full-page route (client sections sidebar hidden, complete width).
    if (row.origin === "local" && row.local) {
      router.push(`/client/${projectId}/campaigns/${encodeURIComponent(row.local.id)}`);
      return;
    }
    if (row.origin === "smartlead" && row.smartlead) {
      setLinkingFor(row.smartlead);
    }
  }

  async function patchCampaign(c: LocalCampaign, update: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Update failed");
      await load();
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Update failed");
      return false;
    }
  }

  // Smartlead status: START (resume) / PAUSED / STOPPED — the real sending state.
  // The badge flips immediately and is rolled back if the write fails, so the card never
  // sits on the old status while the (rate-limited) call to the sending platform lands.
  async function doStatus(row: MergedRow, action: "START" | "PAUSED" | "STOPPED") {
    const id = row.smartleadCampaignId;
    if (!id) { setError("This campaign isn't linked to the sending platform yet."); return; }
    const label = action === "START" ? "resume" : action === "PAUSED" ? "pause" : "stop";
    const next = action === "START" ? "active" : action === "PAUSED" ? "paused" : "archived";
    setStatusOverrides((prev) => ({ ...prev, [String(id)]: next }));
    try {
      // Goes through the Harvin execution engine, not the provider directly: this records
      // the desired state, queues the work and verifies it landed. The click is durable
      // even if the provider is slow or down.
      const engineAction = action === "START" ? "start" : action === "PAUSED" ? "pause" : "stop";
      const harvinId = row.local?.id || "";
      // A row that exists only in the provider has no Harvin identity to own the intent,
      // so it still goes direct. Linking it to a Harvin campaign moves it onto the engine.
      const res = harvinId
        ? await fetch(`/api/execution/campaign/${encodeURIComponent(harvinId)}/action`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: user?.email || "", action: engineAction }),
          })
        : await fetch(`/api/smartlead/campaigns/${id}/status`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: user?.email || "", status: action }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to ${label}`);
      void load();
    } catch (e) {
      setStatusOverrides((prev) => { const n = { ...prev }; delete n[String(id)]; return n; });
      alert(e instanceof Error ? e.message : `Failed to ${label} campaign`);
    }
  }
  function handleStatus(row: MergedRow, action: "START" | "PAUSED" | "STOPPED") {
    if (action === "STOPPED") {
      openConfirm({ title: `Stop "${row.displayName}"?`, description: "Sending will halt for this campaign.", confirmLabel: "Stop Campaign", danger: true, onConfirm: () => doStatus(row, "STOPPED") });
    } else {
      void doStatus(row, action);
    }
  }

  function handleRename(c: LocalCampaign) {
    openInput({ title: "Rename campaign", inputLabel: "Campaign name", initialValue: c.name, placeholder: "Campaign name", confirmLabel: "Save",
      onConfirm: async (v) => { const next = v.trim(); if (next && next !== c.name) await patchCampaign(c, { name: next }); } });
  }

  function handleAssignOwner(c: LocalCampaign) {
    openInput({ title: "Add / update team member", description: "Who owns this campaign?", inputLabel: "Owner / team member", initialValue: c.owner, placeholder: "e.g. Akash", confirmLabel: "Save",
      onConfirm: async (v) => { const next = v.trim(); if (next !== (c.owner || "")) await patchCampaign(c, { owner: next }); } });
  }

  function handleAddTag(c: LocalCampaign) {
    openInput({ title: "Add tags", description: "Comma-separated (e.g. Priority, Q3, Enterprise).", inputLabel: "Tags", initialValue: (c.tags || []).join(", "), placeholder: "Priority, Q3", confirmLabel: "Save",
      onConfirm: async (v) => { const tags = Array.from(new Set(v.split(",").map((t) => t.trim()).filter(Boolean))); await patchCampaign(c, { tags }); } });
  }

  function handleDuplicate(c: LocalCampaign) {
    openConfirm({
      title: `Duplicate "${c.name}"?`,
      description: "Creates a copy with the same sequence, schedule, settings & sender accounts. Leads are NOT copied, and the copy starts in planning so nothing sends until you launch it.",
      confirmLabel: "Duplicate",
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/client-campaigns/${encodeURIComponent(c.id)}/duplicate`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ actor: user?.email || "" }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Duplicate failed");
          await load();
        } catch (e) {
          alert(e instanceof Error ? e.message : "Duplicate failed");
        }
      },
    });
  }

  function handleArchive(c: LocalCampaign, archived: boolean) {
    if (!archived) { void patchCampaign(c, { archived: false }); return; }
    openConfirm({ title: `Archive "${c.name}"?`, description: "It'll move out of the active list — you can unarchive it later.", confirmLabel: "Archive", onConfirm: () => patchCampaign(c, { archived: true }) });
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
    if (id) {
      if (onOpenCampaign) { onOpenCampaign(s.campaign_id ?? null, id); return; }
      router.push(`/client/${projectId}/campaigns/${encodeURIComponent(id)}`);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center">
            <Megaphone size={16} />
          </div>
          <div>
            <h2 className="text-[15px] font-bold text-slate-900">{isEnterpriseWorkspace ? "Campaigns" : "Client Campaigns"}</h2>
            <p className="text-[11.5px] text-slate-500">{merged.length} {merged.length === 1 ? "campaign" : "campaigns"}{isEnterpriseWorkspace ? "" : " for this client"}</p>
          </div>
        </div>
        {isEditor && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={startNewCampaign}
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#C94C1E] hover:bg-[#A93D18] disabled:bg-slate-300 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} New Campaign
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-live="polite">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skln h-28 rounded-xl" />)}
          <span className="sr-only">Loading campaigns…</span>
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      ) : merged.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-12 text-center text-sm text-slate-500">
          <Megaphone size={28} className="mx-auto mb-2 text-slate-300" />
          <p>No campaigns yet for this client.</p>
          {isEditor && <p className="mt-1 text-[12px]">Click <span className="font-semibold text-[#C94C1E]">New Campaign</span> to create the first one.</p>}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
          {merged.map((row) => (
            <CampaignCard
              key={row.key}
              row={row}
              isEditor={isEditor}
              onOpen={() => openIntelligence(row)}
              onEdit={() => row.local && void editInWizard(row.local)}
              onDelete={() => row.local && handleDelete(row.local)}
              onRemove={() => void handleRemoveFromList(row)}
              onStatus={(a) => void handleStatus(row, a)}
              onDuplicate={() => row.local && handleDuplicate(row.local)}
              onRename={() => row.local && void handleRename(row.local)}
              onAssignOwner={() => row.local && void handleAssignOwner(row.local)}
              onAddTag={() => row.local && void handleAddTag(row.local)}
              onArchive={(v) => row.local && void handleArchive(row.local, v)}
            />
          ))}
        </div>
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
          clientName={clientName || ""}
          localCampaignId={setupWizard.localCampaignId}
          initialSequences={setupWizard.initialSequences}
          initialLeads={setupWizard.initialLeads}
          initialStatus={setupWizard.initialStatus}
          projectId={projectId}
          actorEmail={user?.email || ""}
          onClose={() => setSetupWizard(null)}
          onDone={() => { void load(); }}
        />
      )}

      {actionModal && (
        <CardActionModal
          modal={actionModal}
          onClose={() => setActionModal(null)}
        />
      )}
    </section>
  );
}

function CardActionModal({ modal, onClose }: {
  modal: { kind: "input" | "confirm"; title: string; description?: string; inputLabel?: string; placeholder?: string; initialValue?: string; confirmLabel: string; danger?: boolean; onConfirm: (value: string) => unknown | Promise<unknown> };
  onClose: () => void;
}) {
  const [value, setValue] = useState(modal.initialValue ?? "");
  const [busy, setBusy] = useState(false);
  const inputRef = useCallback((el: HTMLInputElement | null) => { if (el) { el.focus(); el.select(); } }, []);
  const submit = async () => {
    setBusy(true);
    try { await modal.onConfirm(value); onClose(); }
    finally { setBusy(false); }
  };
  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 pt-5 pb-4">
          <h2 className="text-[16px] font-bold text-slate-900">{modal.title}</h2>
          {modal.description && <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">{modal.description}</p>}
          {modal.kind === "input" && (
            <div className="mt-3">
              {modal.inputLabel && <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{modal.inputLabel}</label>}
              <input
                ref={inputRef}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !busy) void submit(); }}
                placeholder={modal.placeholder || ""}
                className="w-full px-3.5 py-2.5 text-[14px] border border-slate-200 rounded-xl focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15"
              />
            </div>
          )}
        </div>
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-200/60 rounded-lg">Cancel</button>
          <button
            onClick={() => void submit()}
            disabled={busy}
            className={`inline-flex items-center gap-1.5 px-5 py-2 text-[13px] font-semibold text-white rounded-lg disabled:opacity-60 ${modal.danger ? "bg-rose-600 hover:bg-rose-700" : "bg-[#C94C1E] hover:bg-[#A93D18]"}`}
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} {modal.confirmLabel}
          </button>
        </div>
      </div>
    </>
  );
}

function CampaignCard({
  row, isEditor, onOpen, onEdit, onDelete, onRemove, onStatus, onDuplicate, onRename, onAssignOwner, onAddTag, onArchive,
}: {
  row: MergedRow;
  isEditor: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemove: () => void;
  onStatus: (action: "START" | "PAUSED" | "STOPPED") => void;
  onDuplicate: () => void;
  onRename: () => void;
  onAssignOwner: () => void;
  onAddTag: () => void;
  onArchive: (archived: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const status = String(row.status);
  const statusCls = STATUS_BADGE[status] || STATUS_BADGE.planning;
  const isLive = !!row.smartleadCampaignId;
  const isActive = status === "active";
  const isPaused = status === "paused";
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const run = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); setMenuOpen(false); fn(); };
  const liveSent = row.liveSent || 0;
  const liveTotal = row.liveTotal || 0;
  const liveOpens = row.liveOpens || 0;
  const liveReplies = row.liveReplies || 0;
  const livePositive = row.livePositive || 0;
  const liveBounces = row.liveBounces || 0;
  const liveUnsub = row.liveUnsub || 0;
  const sentPct = liveTotal ? Math.min(100, Math.round((liveSent / liveTotal) * 100)) : 0;
  const ls = row.local?.leadStats;
  // How much of the campaign is DONE — not how many people have been touched.
  //
  // "Contacted" read 100% the moment every lead had received one email, which said
  // nothing about progress: a 1,617-lead campaign showed 100% with 834 people still
  // mid-sequence. A lead is finished when no further email is coming — it either
  // completed the sequence or was stopped (replied, bounced, unsubscribed).
  //
  // Deliberately not emails-sent/emails-planned: leads that stop early leave planned
  // emails that will never send, so that ratio can never reach 100% on a campaign that
  // has genuinely finished. This one does.
  // A campaign that has ended is 100% done by definition: whoever is still mid-sequence
  // will never receive another email, so counting them as outstanding would leave a
  // finished campaign reading 5% forever.
  const campaignEnded = status === "completed" || status === "archived";
  const completionPct = (() => {
    if (campaignEnded) return 100;
    // Preferred: computed server-side from each lead's actual position in the sequence,
    // so a campaign that has delivered step 1 of 4 to everyone reads 25% rather than 0%.
    const exact = row.local?.completionPct;
    if (typeof exact === "number") return exact;
    // Fallback for campaigns whose per-lead positions have not been recorded yet: only
    // leads that are definitively finished can be counted.
    if (!ls || ls.total <= 0) return sentPct;
    const done = ls.completed + ls.blocked;
    return done >= ls.total ? 100 : Math.min(99, Math.round((done / ls.total) * 100));
  })();
  const startLabel = row.liveStart
    ? new Date(row.liveStart).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
    : "";
  const snapshotLeads = row.local?.snapshotLeads || 0;
  const targetLeads = snapshotLeads || row.local?.targetLeads || 0;
  const targetMeetings = row.local?.targetMeetings || 0;
  const targetSignups = row.local?.targetSignups || 0;

  return (
    <div
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      className="bg-white border border-slate-200 rounded-xl p-4 hover:border-[#C94C1E]/40 hover:shadow-md transition-all flex flex-col cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[14px] font-bold text-slate-900 truncate text-left" title={row.displayName}>
              {row.displayName}
            </span>
            {row.origin === "smartlead" && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[#FEF3EE] text-[#832F13]">
                <Zap size={8} /> Live
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {row.month || "—"} {row.year || ""}{row.owner ? ` · ${row.owner}` : ""}
          </p>
        </div>
        <div className="shrink-0 flex flex-col items-end gap-2">
          <div className="flex items-center gap-1">
            <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider ${statusCls}`}>{status}</span>
            {isEditor && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setMenuOpen((o) => !o); }}
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  title="More actions"
                >
                  <MoreVertical size={16} />
                </button>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
                    <div onClick={stop} className="absolute right-0 top-full mt-1 z-50 w-60 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 text-left">
                      {isLive && (
                        <>
                          <MenuLabel>Status</MenuLabel>
                          {(isActive || (!isActive && !isPaused)) && isActive && (
                            <MenuItem icon={<Pause size={14} className="text-amber-500" />} onClick={run(() => onStatus("PAUSED"))}>Pause Campaign</MenuItem>
                          )}
                          {(isPaused || (!isActive && !isPaused)) && (
                            <MenuItem icon={<Play size={14} className="text-emerald-500" />} onClick={run(() => onStatus("START"))}>{isPaused ? "Resume Campaign" : "Start Campaign"}</MenuItem>
                          )}
                          {(isActive || isPaused) && (
                            <MenuItem icon={<Square size={13} className="text-rose-500" />} onClick={run(() => onStatus("STOPPED"))}>Stop Campaign</MenuItem>
                          )}
                          <MenuDivider />
                        </>
                      )}
                      {row.origin === "local" && (
                        <>
                          <MenuLabel>Organize</MenuLabel>
                          <MenuItem icon={<Users size={14} className="text-slate-500" />} onClick={run(onAssignOwner)}>Add/Update Team Member</MenuItem>
                          <MenuItem icon={<Tag size={14} className="text-slate-500" />} onClick={run(onAddTag)}>Add Tag</MenuItem>
                          <MenuDivider />
                          <MenuLabel>Actions</MenuLabel>
                          <MenuItem icon={<Copy size={14} className="text-slate-500" />} onClick={run(onDuplicate)}>Duplicate Campaign</MenuItem>
                          <MenuItem icon={<Pencil size={14} className="text-slate-500" />} onClick={run(onRename)}>Rename</MenuItem>
                          <MenuItem icon={<Eye size={14} className="text-slate-500" />} onClick={run(onOpen)}>View Details</MenuItem>
                          <MenuItem icon={<Archive size={14} className="text-slate-500" />} onClick={run(() => onArchive(true))}>Archive Campaign</MenuItem>
                          <MenuDivider />
                          <MenuItem icon={<Trash2 size={14} className="text-rose-500" />} danger onClick={run(onDelete)}>Delete Campaign</MenuItem>
                        </>
                      )}
                      {row.origin === "smartlead" && (
                        <>
                          <MenuLabel>Actions</MenuLabel>
                          <MenuItem icon={<Eye size={14} className="text-slate-500" />} onClick={run(onOpen)}>Link &amp; View</MenuItem>
                          <MenuItem icon={<ListX size={14} className="text-amber-500" />} onClick={run(onRemove)}>Remove from list</MenuItem>
                        </>
                      )}
                      {row.origin === "local" && (
                        <MenuItem icon={<ListX size={14} className="text-amber-500" />} onClick={run(onRemove)}>Remove from client&apos;s list</MenuItem>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          {row.showLive && (
            <div className="flex flex-col items-center">
              <CompletionRing pct={completionPct} />
              <span className="text-[8.5px] font-bold uppercase tracking-wider text-slate-400 mt-1">Completed</span>
            </div>
          )}
        </div>
      </div>

      {row.local?.description && <p className="mt-2 text-[12px] text-slate-600 line-clamp-2">{row.local.description}</p>}

      {row.showLive ? (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="font-bold uppercase tracking-wider text-slate-500">Outreach progress</span>
            <span className="tabular-nums text-slate-600">
              {liveSent.toLocaleString()} / {(liveTotal || snapshotLeads).toLocaleString()} emails
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full bg-[#C94C1E]" style={{ width: `${sentPct}%` }} />
          </div>
          <div className="mt-2.5 grid grid-cols-4 gap-1.5">
            <LiveMini label="Opens" value={liveOpens} sub={liveSent ? pct(liveOpens, liveSent) : undefined} />
            <LiveMini label="Replies" value={liveReplies} sub={liveSent ? pct(liveReplies, liveSent) : undefined} />
            <LiveMini label="Positive" value={livePositive} sub={liveReplies ? pct(livePositive, liveReplies) : undefined} />
            <LiveMini label="Bounces" value={liveBounces} sub={liveSent ? pct(liveBounces, liveSent) : undefined} />
          </div>
          {(liveUnsub > 0 || startLabel) && (
            <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
              <span>{startLabel ? `Started ${startLabel}` : ""}</span>
              {liveUnsub > 0 && <span className="tabular-nums">{liveUnsub.toLocaleString()} unsubscribed</span>}
            </div>
          )}
          <LeadBreakdown stats={row.local?.leadStats} fallbackTotal={snapshotLeads} liveSent={liveSent} />
        </div>
      ) : (targetLeads === 0 && targetMeetings === 0 && targetSignups === 0) ? (
        <div className="mt-3 rounded-lg bg-slate-50 border border-dashed border-slate-200 px-3 py-2.5 text-[11.5px] text-slate-500">
          Draft campaign — click the <span className="font-semibold text-slate-600">pencil</span> to add your sequence, leads &amp; schedule, then launch.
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

      {row.local?.tags && row.local.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {row.local.tags.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C94C1E] bg-[#FEF3EE] rounded px-1.5 py-0.5"><Tag size={9} /> {t}</span>
          ))}
        </div>
      )}

      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-400">{row.origin === "smartlead" ? "Click to link & view" : "Click card to open details"}</span>
        <span className="inline-flex items-center gap-1 font-semibold text-[#C94C1E]"><Eye size={12} /> Open →</span>
      </div>
    </div>
  );
}

function MenuLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-3 pt-1.5 pb-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">{children}</p>;
}
function MenuDivider() {
  return <div className="my-1 border-t border-slate-100" />;
}
function MenuItem({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: (e: React.MouseEvent) => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-left transition-colors ${danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50"}`}
    >
      <span className="shrink-0">{icon}</span> {children}
    </button>
  );
}

// Small completion donut shown on the card next to the status (like Smartlead's %).
function CompletionRing({ pct, size = 58 }: { pct: number; size?: number }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const stroke = 6;
  const R = (size - stroke) / 2;
  const C = 2 * Math.PI * R;
  const off = C * (1 - p / 100);
  const color = p > 0 ? "#C94C1E" : "#cbd5e1";
  const cx = size / 2;
  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }} title={`${p}% contacted`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={cx} cy={cx} r={R} fill="none" stroke="#eef2f7" strokeWidth={stroke} />
        <circle cx={cx} cy={cx} r={R} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} style={{ transition: "stroke-dashoffset .4s ease" }} />
      </svg>
      <span className="absolute text-[15px] font-extrabold text-slate-800 tabular-nums">{p}<span className="text-[9px] font-bold text-slate-400 align-top">%</span></span>
    </span>
  );
}

function LiveMini({ label, value, sub }: { label: string; value: number; sub?: string; accent?: "emerald" | "violet" }) {
  const muted = value === 0;
  return (
    <div className="rounded-lg px-2 py-1.5 text-center bg-slate-50">
      <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-[14px] font-bold tabular-nums leading-none mt-0.5 ${muted ? "text-slate-400" : "text-slate-700"}`}>{value.toLocaleString()}</p>
      {sub && !muted && <p className="text-[9px] text-slate-400 mt-0.5 tabular-nums">{sub}</p>}
    </div>
  );
}

function LeadBreakdown({ stats, fallbackTotal, liveSent }: { stats?: { total: number; notStarted: number; inProgress: number; completed: number; blocked: number } | null; fallbackTotal: number; liveSent: number }) {
  // Fall back to a coarse split from analytics when the snapshot hasn't populated
  // a per-status breakdown yet, so the card is never empty.
  const total = (stats?.total || fallbackTotal || 0);
  const s = stats && stats.total > 0
    ? stats
    : { total, notStarted: Math.max(0, total - liveSent), inProgress: liveSent, completed: 0, blocked: 0 };
  // Muted, even-weight swatches. The previous set mixed a light saturated orange,
  // a mint green and a hot pink at very different lightnesses, which read as candy
  // next to the ember brand chrome; these sit at a similar saturation and value so
  // the bar looks like one deliberate palette.
  const items: Array<{ label: string; value: number; dot: string }> = [
    { label: "Not started", value: s.notStarted, dot: "bg-[#9AA5B1]" },
    { label: "In progress", value: s.inProgress, dot: "bg-[#D9A441]" },
    { label: "Completed", value: s.completed, dot: "bg-[#3F7D62]" },
    { label: "Blocked", value: s.blocked, dot: "bg-[#9E4B42]" },
  ];
  const pctOf = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  return (
    // The one focal panel on the card — subtly elevated so the eye lands here.
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[12px] font-bold uppercase tracking-wide text-slate-700">Lead status</span>
        <span className="text-[12px] font-extrabold text-slate-900 tabular-nums">{total.toLocaleString()} <span className="text-[10px] font-semibold text-slate-400">leads</span></span>
      </div>
      {/* Proportional bar carries the color; the tiles stay clean. */}
      <div className="flex h-2.5 w-full rounded-full overflow-hidden bg-slate-200 mb-2.5">
        {items.map((it) => it.value > 0 ? (
          <div key={it.label} className={it.dot} style={{ width: `${Math.max(2, pctOf(it.value))}%` }} title={`${it.label}: ${it.value.toLocaleString()} (${pctOf(it.value)}%)`} />
        ) : null)}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {items.map((it) => {
          const zero = it.value === 0;
          return (
            <div key={it.label} className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-100 px-2.5 py-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium min-w-0 text-slate-500">
                <span className={`w-2 h-2 rounded-full shrink-0 ${it.dot}`} />
                <span className="truncate">{it.label}</span>
              </span>
              <span className={`text-[14px] font-extrabold tabular-nums ${zero ? "text-slate-300" : "text-slate-900"}`}>{it.value.toLocaleString()}</span>
            </div>
          );
        })}
      </div>
    </div>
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
            className="px-4 py-2 text-sm font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg"
          >
            Link & open
          </button>
        </div>
      </div>
    </>
  );
}

const inputCls = "w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{label}</label>
      {children}
    </div>
  );
}
