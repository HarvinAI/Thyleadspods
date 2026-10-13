import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import Template from "@/lib/models/template";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchCampaignWithAnalytics, getCampaignReplyMetrics } from "@/lib/smartlead";
import { classifyTemperature, type Temperature } from "@/lib/templates-helpers";
import { syncSmartleadTemplates } from "@/lib/templates-sync";
import { authorizeTemplatesAccess } from "@/lib/templates-auth";
import { isDemoProject, demoTemplateRows } from "@/lib/thyleads/demo-data";
import { runOnce, lastRunAt } from "@/lib/background-sync";
import { wrap, invalidateCached } from "@/lib/server-cache";

export const maxDuration = 60;

const TEMPLATES_SYNC_TTL_MS = 5 * 60_000;
const TEMPLATES_READ_TTL_MS = 4_000;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type Status = "active" | "paused" | "draft";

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
  projectId: string;
  name: string;
  subject?: string;
  body?: string;
  description?: string;
  tags?: string[];
  status?: Status;
  linkedCampaignIds?: number[];
  createdBy?: string;
  source?: "manual" | "upload" | "smartlead-import";
  sourceMeta?: Record<string, unknown>;
  createdAt?: Date;
  updatedAt?: Date;
};

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const access = await authorizeTemplatesAccess(actor, projectId);
  if (!access.ok) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isDemoProject(projectId)) return NextResponse.json({ templates: demoTemplateRows(), smartleadConfigured: true });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const syncKey = `tpl-sync:${projectId}`;
  if (process.env.SMARTLEAD_API_KEY) {
    runOnce(syncKey, TEMPLATES_SYNC_TTL_MS, () => syncSmartleadTemplates(projectId));
  }
  const lastSyncedAt = lastRunAt(syncKey);

  const templates = await wrap(
    `tpl-read:${projectId}`,
    TEMPLATES_READ_TTL_MS,
    () => Template.find({ projectId }).sort({ updatedAt: -1 }).lean<TemplateDoc[]>(),
  );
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
      status: (t.status || "draft") as Status,
      segment: (t as unknown as { segment?: string }).segment || "",
      persona: (t as unknown as { persona?: string }).persona || "",
      linkedCampaignIds: t.linkedCampaignIds || [],
      linkedCampaigns: linked.map((c) => ({ id: c.id, name: c.name, status: c.status, sent: c.sent, positive: c.positive })),
      stats: { sent, positive, replies, positiveRate, replyRate },
      temperature,
      anyCampaignActive,
      lifecycle,
      source: t.source || "manual",
      sourceMeta: t.sourceMeta || {},
      createdBy: t.createdBy || "",
      createdAt: t.createdAt?.toISOString?.() || null,
      updatedAt: t.updatedAt?.toISOString?.() || null,
      lastSeenInSmartleadAt: (t as unknown as { lastSeenInSmartleadAt?: Date }).lastSeenInSmartleadAt?.toISOString?.() || null,
    };
  });

  return NextResponse.json({
    templates: out,
    smartleadConfigured: !!process.env.SMARTLEAD_API_KEY,
    syncSummary: null,
    syncError: "",
    lastSyncedAt: lastSyncedAt ? new Date(lastSyncedAt).toISOString() : null,
  });
}

function parseStatus(s: unknown): Status {
  return (s === "active" || s === "paused" || s === "draft") ? s : "draft";
}

function parseLinkedIds(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const out: number[] = [];
  for (const v of input) {
    const n = Number(v);
    if (Number.isFinite(n)) out.push(n);
  }
  return Array.from(new Set(out));
}

export async function POST(req: NextRequest) {
  let body: {
    actor?: string;
    projectId?: string;
    name?: string;
    subject?: string;
    body?: string;
    description?: string;
    tags?: string[];
    status?: string;
    segment?: string;
    persona?: string;
    linkedCampaignIds?: unknown;
    source?: string;
    sourceMeta?: Record<string, unknown>;
  };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const access = await authorizeTemplatesAccess(actor, projectId);
  if (!access.ok || !access.canWrite) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const name = String(body.name || "").trim();
  if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const source = body.source === "upload" || body.source === "smartlead-import" ? body.source : "manual";

  const doc = await Template.create({
    id: randomUUID(),
    projectId,
    name,
    subject: String(body.subject || ""),
    body: String(body.body || ""),
    description: String(body.description || ""),
    tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    status: parseStatus(body.status),
    segment: String(body.segment || "").trim(),
    persona: String(body.persona || "").trim(),
    linkedCampaignIds: parseLinkedIds(body.linkedCampaignIds),
    createdBy: actor.toLowerCase(),
    source,
    sourceMeta: body.sourceMeta || {},
  });

  invalidateCached(`tpl-read:${projectId}`);
  return NextResponse.json({ ok: true, id: doc.id });
}

export async function PUT(req: NextRequest) {
  let body: {
    actor?: string;
    id?: string;
    projectId?: string;
    name?: string;
    subject?: string;
    body?: string;
    description?: string;
    tags?: string[];
    status?: string;
    segment?: string;
    persona?: string;
    linkedCampaignIds?: unknown;
  };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const id = String(body.id || "").trim();
  const projectId = String(body.projectId || "").trim();
  if (!id || !projectId) return NextResponse.json({ error: "id and projectId required" }, { status: 400 });
  const access = await authorizeTemplatesAccess(actor, projectId);
  if (!access.ok || !access.canWrite) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const $set: Record<string, unknown> = {};
  if (typeof body.name === "string") $set.name = body.name.trim();
  if (typeof body.subject === "string") $set.subject = body.subject;
  if (typeof body.body === "string") $set.body = body.body;
  if (typeof body.description === "string") $set.description = body.description;
  if (Array.isArray(body.tags)) $set.tags = body.tags.map((t) => String(t).trim()).filter(Boolean);
  if (typeof body.status === "string") $set.status = parseStatus(body.status);
  if (typeof body.segment === "string") $set.segment = body.segment.trim();
  if (typeof body.persona === "string") $set.persona = body.persona.trim();
  if (body.linkedCampaignIds !== undefined) $set.linkedCampaignIds = parseLinkedIds(body.linkedCampaignIds);

  const res = await Template.updateOne({ id, projectId }, { $set });
  if (res.matchedCount === 0) return NextResponse.json({ error: "template not found" }, { status: 404 });
  invalidateCached(`tpl-read:${projectId}`);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!id || !projectId) return NextResponse.json({ error: "id and projectId required" }, { status: 400 });
  const access = await authorizeTemplatesAccess(actor, projectId);
  if (!access.ok || !access.canWrite) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const res = await Template.deleteOne({ id, projectId });
  if (res.deletedCount === 0) return NextResponse.json({ error: "template not found" }, { status: 404 });
  invalidateCached(`tpl-read:${projectId}`);
  return NextResponse.json({ ok: true });
}
