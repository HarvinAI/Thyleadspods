import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Template from "@/lib/models/template";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchCampaignWithAnalytics, getCampaignReplyMetrics } from "@/lib/smartlead";
import { classifyTemperature, type Temperature } from "@/lib/templates-helpers";
import { getCachedResponse } from "@/lib/route-cache";
import { scopeFor, tenancyOf, visibleProjectIds } from "@/lib/tenancy";

export const maxDuration = 90;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type CampaignStat = { id: number; name: string; status: string; sent: number; positive: number; replies: number };

const STATS_DEADLINE_MS = 10_000;

async function fetchStatsFor(ids: number[]): Promise<Map<number, CampaignStat>> {
  const out = new Map<number, CampaignStat>();
  if (ids.length === 0 || !process.env.SMARTLEAD_API_KEY) return out;
  const unique = Array.from(new Set(ids.map((x) => Number(x)).filter((x) => Number.isFinite(x))));
  const work = Promise.all(unique.map(async (id) => {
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
  const deadline = new Promise<null>((resolve) => setTimeout(() => resolve(null), STATS_DEADLINE_MS));
  const raced = await Promise.race([work, deadline]);
  if (!raced) return out;
  for (const r of raced) if (r) out.set(r.id, r);
  return out;
}

type TemplateDoc = {
  id: string;
  projectId: string;
  name: string;
  subject?: string;
  body?: string;
  description?: string;
  tags?: string[];
  status?: "active" | "paused" | "draft";
  segment?: string;
  persona?: string;
  linkedCampaignIds?: number[];
  source?: "manual" | "upload" | "smartlead-import";
  createdBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

type TemplateLibraryPayload = {
  templates: unknown[];
  clients: { id: string; clientName: string; count: number }[];
  smartleadConfigured: boolean;
};

const EMPTY_TEMPLATES_PAYLOAD: TemplateLibraryPayload = {
  templates: [],
  clients: [],
  smartleadConfigured: !!process.env.SMARTLEAD_API_KEY,
};

/** Templates belong to a project, so they inherit that project's tenancy. */
async function templateScope(actor: string): Promise<Record<string, unknown>> {
  const ids = await visibleProjectIds(actor);
  return { projectId: { $in: ids } };
}

async function composeTemplateLibrary(actor: string): Promise<TemplateLibraryPayload> {
  await connectDB();
  const [templates, projects] = await Promise.all([
    Template.find(await templateScope(actor)).sort({ updatedAt: -1 }).lean<TemplateDoc[]>(),
    Project.find(await scopeFor(actor)).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }[]>(),
  ]);

  const projectMap = new Map<string, { id: string; clientName: string; clientId: string }>();
  for (const p of projects) {
    projectMap.set(p.id, { id: p.id, clientName: p.clientName || p.id, clientId: p.clientId || "" });
  }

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
    const proj = projectMap.get(t.projectId) || { id: t.projectId, clientName: t.projectId, clientId: "" };
    return {
      id: t.id,
      projectId: t.projectId,
      clientName: proj.clientName,
      clientId: proj.clientId,
      name: t.name,
      subject: t.subject || "",
      body: t.body || "",
      description: t.description || "",
      tags: t.tags || [],
      status: (t.status || "draft"),
      segment: (t as unknown as { segment?: string }).segment || "",
      persona: (t as unknown as { persona?: string }).persona || "",
      linkedCampaignIds: t.linkedCampaignIds || [],
      linkedCampaigns: linked.map((c) => ({ id: c.id, name: c.name, status: c.status, sent: c.sent, positive: c.positive })),
      stats: { sent, positive, replies, positiveRate, replyRate, campaignCount: linked.length },
      temperature,
      anyCampaignActive,
      lifecycle,
      source: t.source || "manual",
      createdBy: t.createdBy || "",
      createdAt: t.createdAt?.toISOString?.() || null,
      updatedAt: t.updatedAt?.toISOString?.() || null,
    };
  });

  const clientList = Array.from(new Map(
    out.map((t) => [t.projectId, { id: t.projectId, clientName: t.clientName, count: 0 } as { id: string; clientName: string; count: number }])
  ).values());
  for (const c of clientList) c.count = out.filter((t) => t.projectId === c.id).length;
  clientList.sort((a, b) => b.count - a.count || a.clientName.localeCompare(b.clientName));

  return {
    templates: out,
    clients: clientList,
    smartleadConfigured: !!process.env.SMARTLEAD_API_KEY,
  } satisfies TemplateLibraryPayload;
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!(await actorTabAccess(actor, "templates"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (refresh) {
    const data = await composeTemplateLibrary(actor);
    return NextResponse.json({ ...data, warming: false, fetchedAt: new Date().toISOString() });
  }

  // The cache key carries the tenant. Scoping the query without splitting the cache
  // would be worse than not scoping at all — whoever warmed the entry first would have
  // their data served to the other tenancy.
  const t = await tenancyOf(actor);
  const cacheKey = t.kind === "enterprise" ? `route:template-library:${t.companyId}` : "route:template-library";
  const cached = await getCachedResponse<TemplateLibraryPayload>(cacheKey, {
    ttlMs: 3 * 60_000,
    staleMs: 24 * 60 * 60_000,
    deadlineMs: 2500,
    coldFallback: { ...EMPTY_TEMPLATES_PAYLOAD },
    compute: () => composeTemplateLibrary(actor),
  });

  return NextResponse.json({
    ...cached.data,
    warming: cached.warming,
    fetchedAt: cached.fetchedAt,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
