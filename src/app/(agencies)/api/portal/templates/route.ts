import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import Template from "@/lib/models/template";
import { fetchCampaignWithAnalytics, getCampaignReplyMetrics } from "@/lib/smartlead";
import { classifyTemperature, type Temperature } from "@/lib/templates-helpers";
import { syncSmartleadTemplates } from "@/lib/templates-sync";
import { isDemoProject, demoTemplateRows } from "@/lib/thyleads/demo-data";

export const maxDuration = 60;

type CampaignStat = { id: number; name: string; status: string; sent: number; positive: number; replies: number };

async function fetchStatsFor(ids: number[]): Promise<Map<number, CampaignStat>> {
  const out = new Map<number, CampaignStat>();
  if (ids.length === 0 || !process.env.SMARTLEAD_API_KEY) return out;
  const unique = Array.from(new Set(ids.map((x) => Number(x)).filter((x) => Number.isFinite(x))));
  const results = await Promise.all(unique.map(async (id) => {
    try {
      const [analytics, replyMetrics] = await Promise.all([
        fetchCampaignWithAnalytics(String(id)),
        getCampaignReplyMetrics(String(id)).catch(() => ({ uniqueReplyCount: 0, positiveReplyCount: 0 })),
      ]);
      if (!analytics) return null;
      return {
        id,
        name: analytics.name || `Campaign ${id}`,
        status: (analytics.status || "unknown").toLowerCase(),
        sent: Number(analytics.sent_count || 0),
        positive: Number(replyMetrics.positiveReplyCount || 0),
        replies: Number(analytics.reply_count || 0),
      } satisfies CampaignStat;
    } catch {
      return null;
    }
  }));
  for (const r of results) if (r) out.set(r.id, r);
  return out;
}

type TemplateDoc = {
  id: string;
  name: string;
  subject?: string;
  body?: string;
  description?: string;
  tags?: string[];
  status?: "active" | "paused" | "draft";
  linkedCampaignIds?: number[];
  source?: "manual" | "upload" | "smartlead-import";
  sourceMeta?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
  lastSeenInSmartleadAt?: Date;
};

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (isDemoProject(projectId)) return NextResponse.json({ templates: demoTemplateRows() });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  void syncSmartleadTemplates(projectId).catch(() => {});

  const templates = await Template.find({ projectId }).sort({ updatedAt: -1 }).lean<TemplateDoc[]>();
  const allCampaignIds = Array.from(new Set(templates.flatMap((t) => t.linkedCampaignIds || [])));
  const stats = await fetchStatsFor(allCampaignIds);

  const out = templates.map((t) => {
    const linked = (t.linkedCampaignIds || []).map((id) => stats.get(id)).filter(Boolean) as CampaignStat[];
    const sent = linked.reduce((acc, c) => acc + c.sent, 0);
    const positive = linked.reduce((acc, c) => acc + c.positive, 0);
    const replies = linked.reduce((acc, c) => acc + c.replies, 0);
    const positiveRate = sent > 0 ? (positive / sent) * 100 : 0;
    const replyRate = sent > 0 ? (replies / sent) * 100 : 0;
    const temperature: Temperature = classifyTemperature(sent, positive);
    const anyCampaignActive = linked.some((c) => c.status === "active");
    const lifecycle: "running" | "past" | "managed" =
      anyCampaignActive ? "running"
      : linked.length > 0 ? "past"
      : "managed";
    return {
      id: t.id,
      name: t.name,
      subject: t.subject || "",
      body: t.body || "",
      description: t.description || "",
      tags: t.tags || [],
      status: (t.status || "draft"),
      linkedCampaignIds: t.linkedCampaignIds || [],
      linkedCampaigns: linked.map((c) => ({ id: c.id, name: c.name, status: c.status, sent: c.sent, positive: c.positive })),
      stats: { sent, positive, replies, positiveRate, replyRate },
      temperature,
      anyCampaignActive,
      lifecycle,
      source: t.source || "manual",
      sourceMeta: t.sourceMeta || {},
      createdAt: t.createdAt?.toISOString?.() || null,
      updatedAt: t.updatedAt?.toISOString?.() || null,
      lastSeenInSmartleadAt: t.lastSeenInSmartleadAt?.toISOString?.() || null,
    };
  });

  return NextResponse.json({ templates: out, smartleadConfigured: !!process.env.SMARTLEAD_API_KEY }, {
    headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=300" },
  });
}
