import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import {
  fetchCampaign,
  fetchCampaignAnalytics,
  fetchCampaignSequences,
  fetchCampaignEmailAccounts,
  fetchAllCampaigns,
  getCampaignReplyMetrics,
} from "@/lib/smartlead";
import { isDemoProject, demoCampaignDetail } from "@/lib/thyleads/demo-data";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { isSurrogateId, portalCampaignId } from "@/lib/provider-ids";

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (isDemoProject(projectId)) return NextResponse.json(demoCampaignDetail(Number(id)));
  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "Sending platform not connected" }, { status: 503 });
  }

  await connectDB();
  const project = await Project.findOne({ id: projectId }).lean<{ smartleadCampaignIds?: string[]; clientName?: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const idStr = String(id);

  if (isSurrogateId(Number(idStr))) {
    const owned = await ClientCampaign.find({
      projectId, archived: { $ne: true },
      activeProvider: { $nin: ["", null, "smartlead"] },
      providerExternalId: { $nin: ["", null] },
    }).select("id name status createdAt")
      .lean<Array<{ id: string; name?: string; status?: string; createdAt?: Date }>>();
    const match = owned.find((c) => portalCampaignId(c.id) === Number(idStr));
    if (!match) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const snap = await CampaignSnapshot.findOne({ localId: match.id })
      .select("analytics sequences emailAccounts totalLeads uniqueReplies positiveReplies")
      .lean<{ analytics?: Record<string, unknown> | null; sequences?: unknown[]; emailAccounts?: Array<{ fromEmail?: string; fromName?: string }>; totalLeads?: number; uniqueReplies?: number; positiveReplies?: number } | null>();
    const a = (snap?.analytics || {}) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
    return NextResponse.json({
      campaign: {
        id: Number(idStr),
        name: match.name || "",
        status: String(match.status || "").toUpperCase(),
        created_at: match.createdAt ? new Date(match.createdAt).toISOString() : undefined,
        start_date: match.createdAt ? new Date(match.createdAt).toISOString() : null,
      },
      analytics: {
        ...a,
        total_count: n(a.total_count) || (snap?.totalLeads || 0),
        unique_reply_count: n(a.unique_reply_count) || (snap?.uniqueReplies || 0),
        positive_reply_count: n(a.positive_reply_count) || (snap?.positiveReplies || 0),
      },
      sequences: snap?.sequences || [],
      accounts: (snap?.emailAccounts || []).map((m, i) => ({
        id: i + 1, from_email: m.fromEmail || "", from_name: m.fromName || "",
      })),
    });
  }

  let allowed = (project.smartleadCampaignIds || []).map((s) => String(s).trim()).includes(idStr);

  if (!allowed) {
    const all = await fetchAllCampaigns().catch(() => []);
    const needle = normalize(project.clientName || "");
    const match = all.find((c) => String(c.id) === idStr);
    if (match && needle && normalize(match.name || "").includes(needle)) {
      allowed = true;
    }
  }

  if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const [meta, analytics, sequences, accounts, replyMetrics] = await Promise.all([
      fetchCampaign(idStr).catch(() => null),
      fetchCampaignAnalytics(idStr).catch(() => null),
      fetchCampaignSequences(idStr).catch(() => []),
      fetchCampaignEmailAccounts(idStr).catch(() => []),
      getCampaignReplyMetrics(idStr).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
    ]);
    if (!meta) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    const enrichedAnalytics = analytics
      ? {
          ...analytics,
          unique_reply_count: replyMetrics.uniqueReplyCount,
          positive_reply_count: replyMetrics.positiveReplyCount,
        }
      : analytics;
    return NextResponse.json({ campaign: meta, analytics: enrichedAnalytics, sequences, accounts });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
