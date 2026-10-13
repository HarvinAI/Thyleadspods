import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import { tenancyOf, visibleProjectIds } from "@/lib/tenancy";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";

export const dynamic = "force-dynamic";

type Snap = {
  localId: string;
  analytics?: Record<string, unknown> | null;
  totalLeads?: number;
  uniqueReplies?: number;
  positiveReplies?: number;
  sequences?: unknown[];
  dailyReach?: Array<{ date: string; sent: number }>;
  syncedAt?: Date | null;
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function statusOf(raw: string): "active" | "paused" | "completed" | "draft" {
  const s = String(raw || "").toLowerCase();
  if (s === "active") return "active";
  if (s === "paused") return "paused";
  if (s === "completed" || s === "archived") return "completed";
  return "draft";
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 400 });
  await connectDB();
  const tenancy = await tenancyOf(actor);
  if (tenancy.kind !== "enterprise") return NextResponse.json({ campaigns: [], projects: [] });

  const sdr = await sdrIdentity(actor);
  const pids = sdr && !sdr.viaImpersonation ? sdr.projectIds : await visibleProjectIds(actor);
  const [campaigns, projects] = await Promise.all([
    ClientCampaign.find({ projectId: { $in: pids }, status: { $ne: "archived" } })
      .select("id projectId name status owner description createdAt smartleadCampaignId sequenceSteps targetLeads month year updatedAt")
      .sort({ createdAt: -1 })
      .lean<Array<Record<string, unknown>>>(),
    Project.find({ id: { $in: pids } }).select("id clientName sdrEmail").lean<Array<{ id: string; clientName?: string; sdrEmail?: string }>>(),
  ]);
  const nameByProject = new Map(projects.map((p) => [p.id, p.clientName || ""]));
  const localIds = campaigns.map((c) => String(c.id || "")).filter(Boolean);
  const snaps = localIds.length
    ? await CampaignSnapshot.find({ localId: { $in: localIds } })
      .select("localId analytics totalLeads uniqueReplies positiveReplies sequences dailyReach syncedAt")
      .lean<Snap[]>()
    : [];
  const snapBy = new Map(snaps.map((s) => [s.localId, s]));

  const meetingAgg = pids.length
    ? await ClientDetail.aggregate<{ _id: string; n: number }>([
      { $match: { projectId: { $in: pids }, meetingStatus: { $nin: ["pipeline", ""] } } },
      { $group: { _id: "$projectId", n: { $sum: 1 } } },
    ]).catch(() => [])
    : [];
  const meetingsByProject = new Map(meetingAgg.map((m) => [m._id, m.n]));

  const rows = campaigns.map((c) => {
    const id = String(c.id || "");
    const snap = snapBy.get(id);
    const a = (snap?.analytics || {}) as Record<string, unknown>;
    const sent = num(a.sent_count);
    const steps = Array.isArray(c.sequenceSteps) && (c.sequenceSteps as unknown[]).length
      ? (c.sequenceSteps as unknown[]).length
      : Array.isArray(snap?.sequences) ? snap!.sequences!.length : 0;
    const leads = num(snap?.totalLeads) || num(a.total_count) || num(c.targetLeads);
    const planned = Math.max(sent, leads * Math.max(1, steps));
    const status = statusOf(String(c.status || ""));
    const completionPct = status === "completed" ? 100 : planned ? Math.min(100, Math.round((sent / planned) * 100)) : 0;
    const reach = snap?.dailyReach || [];
    const lastActivity = reach.length ? reach[reach.length - 1].date : (snap?.syncedAt ? new Date(snap.syncedAt).toISOString() : "");
    const projectId = String(c.projectId || "");
    return {
      id,
      number: c.smartleadCampaignId ? String(c.smartleadCampaignId) : id.slice(-6),
      name: String(c.name || "Untitled campaign"),
      status,
      channel: "email" as const,
      audience: String(c.description || ""),
      summary: steps ? `${steps}-step sequence.` : "",
      owner: String(c.owner || nameByProject.get(projectId) || ""),
      completionPct,
      done: sent,
      planned,
      unit: "emails" as const,
      opens: num(a.unique_open_count) || num(a.open_count),
      replies: num(snap?.uniqueReplies) || num(a.unique_reply_count) || num(a.reply_count),
      positive: num(snap?.positiveReplies) || num(a.positive_reply_count),
      bounces: num(a.bounce_count),
      unsubscribed: num(a.unsubscribed_count),
      leads,
      meetings: 0,
      startedAt: c.createdAt ? new Date(c.createdAt as string).toISOString() : "",
      endsAt: "",
      lastActivityAt: lastActivity || (c.updatedAt ? new Date(c.updatedAt as string).toISOString() : ""),
      projectId,
      demo: false,
    };
  });

  return NextResponse.json({
    campaigns: rows,
    projects: projects.map((p) => ({ id: p.id, name: p.clientName || p.id, sdrEmail: p.sdrEmail || "", meetings: meetingsByProject.get(p.id) || 0 })),
  });
}
