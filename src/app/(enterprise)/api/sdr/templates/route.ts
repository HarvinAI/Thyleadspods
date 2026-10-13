import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Template from "@/lib/models/template";
import UserModel from "@/lib/models/user";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { personaOf, segmentOf } from "@/lib/template-grouping";
import { htmlToPlainPreview, htmlToReadableText, readableTextToHtml } from "@/lib/templates-helpers";
import { invalidateCached } from "@/lib/server-cache";
import { invalidateRouteCache } from "@/lib/route-cache";

export const dynamic = "force-dynamic";

const CATEGORIES = ["Introduction", "Follow up", "Re-engagement", "Meeting request", "Nurture", "Breakup"];
const CHANNELS = new Set(["email", "linkedin", "call"]);

type Doc = {
  id: string; projectId: string; name: string; subject?: string; body?: string; tags?: string[]; status?: string;
  segment?: string; persona?: string; linkedCampaignIds?: number[]; createdBy?: string; updatedAt?: Date; createdAt?: Date;
  channel?: string; category?: string; archived?: boolean; favoritedBy?: string[]; source?: string;
};

function categoryOf(name: string, subject: string, body: string): string {
  const t = `${name} ${subject}`.toLowerCase();
  if (/break.?up|last attempt|close (the|your) (loop|file)|permission to close/.test(t)) return "Breakup";
  if (/re-?engag|reconnect|revisit|win.?back|lost deal/.test(t)) return "Re-engagement";
  if (/meeting|demo|calendar|book|\bcall\b|briefing|15.?min/.test(t)) return "Meeting request";
  if (/nurture|insight|newsletter|benchmark|report|value add/.test(t)) return "Nurture";
  if (/follow|bump|circling|checking in|^re:|step [2-9]/.test(t) || /circling back|following up/i.test(body.slice(0, 200))) return "Follow up";
  return "Introduction";
}

function authorLabel(email: string, names: Map<string, string>): string {
  const e = (email || "").trim().toLowerCase();
  if (!e || /smart\s*lead/i.test(e)) return "Auto Sync";
  if (names.has(e)) return names.get(e)!;
  const local = e.split("@")[0] || e;
  return local.split(/[._-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function isHtml(s: string): boolean {
  return /<[a-z][\s\S]*>/i.test(s);
}

function invalidate(projectId: string, companyId: string) {
  invalidateCached(`tpl-read:${projectId}`);
  invalidateRouteCache(`route:template-library:${companyId}`);
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const me = await sdrIdentity(actor);
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const docs = me.projectIds.length
    ? await Template.find({ projectId: { $in: me.projectIds } }).sort({ updatedAt: -1 }).limit(2000).lean<Doc[]>()
    : [];
  const authors = Array.from(new Set(docs.map((d) => (d.createdBy || "").toLowerCase()).filter(Boolean)));
  const users = authors.length ? await UserModel.find({ email: { $in: authors } }).select("email name").lean<Array<{ email: string; name?: string }>>() : [];
  const names = new Map(users.filter((u) => u.name).map((u) => [u.email.toLowerCase(), u.name as string]));
  const clientBy = new Map(me.projects.map((p) => [p.id, p.clientName]));
  const topUsed = new Set([...docs].filter((d) => (d.linkedCampaignIds || []).length > 0)
    .sort((a, b) => (b.linkedCampaignIds || []).length - (a.linkedCampaignIds || []).length).slice(0, 3).map((d) => d.id));

  const templates = docs.map((d) => {
    const raw = d.body || "";
    const text = isHtml(raw) ? htmlToReadableText(raw) : raw;
    const preview = (isHtml(raw) ? htmlToPlainPreview(raw, 120) : raw.replace(/\s+/g, " ").slice(0, 120));
    const channel = CHANNELS.has(String(d.channel || "")) ? String(d.channel) : "email";
    const category = CATEGORIES.includes(String(d.category || "")) ? String(d.category) : categoryOf(d.name || "", d.subject || "", preview);
    const archived = !!d.archived || d.status === "paused";
    return {
      id: d.id,
      projectId: d.projectId,
      name: d.name || d.subject || "Untitled",
      subject: d.subject || "",
      text,
      preview,
      channel,
      category,
      persona: personaOf({ name: d.name || "", subject: d.subject || "", tags: d.tags, persona: d.persona, segment: d.segment }),
      segment: segmentOf({ name: d.name || "", subject: d.subject || "", tags: d.tags, persona: d.persona, segment: d.segment }),
      rawPersona: d.persona || "",
      rawSegment: d.segment || "",
      client: clientBy.get(d.projectId) || "",
      author: authorLabel(d.createdBy || "", names),
      used: (d.linkedCampaignIds || []).length,
      status: archived ? "Archived" : d.status === "draft" ? "Draft" : "Active",
      updatedAt: (d.updatedAt || d.createdAt) ? new Date((d.updatedAt || d.createdAt) as Date).toISOString() : "",
      favorite: (d.favoritedBy || []).map((x) => x.toLowerCase()).includes(me.email),
      mine: (d.createdBy || "").toLowerCase() === me.email,
      highPerforming: topUsed.has(d.id),
    };
  });

  return NextResponse.json({
    templates,
    projects: me.projects.map((p) => ({ id: p.id, name: p.clientName })),
    me: { email: me.email, name: me.name },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const actor = String(body.actor || "").toLowerCase().trim();
  const me = await sdrIdentity(actor);
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const op = String(body.op || "");

  const fields = () => {
    const channel = CHANNELS.has(String(body.channel || "")) ? String(body.channel) : "email";
    const text = String(body.text ?? "");
    const category = CATEGORIES.includes(String(body.category || "")) ? String(body.category) : "";
    return {
      name: String(body.name || "").trim(),
      subject: channel === "email" ? String(body.subject || "") : "",
      body: channel === "email" ? readableTextToHtml(text) : text,
      channel,
      category,
      persona: String(body.persona || "").trim(),
      segment: String(body.segment || "").trim(),
      status: body.status === "draft" ? "draft" : "active",
    };
  };

  if (op === "create") {
    const projectId = String(body.projectId || me.projectIds[0] || "");
    if (!me.projectIds.includes(projectId)) return NextResponse.json({ error: "No workspace is assigned to you yet." }, { status: 400 });
    const f = fields();
    if (!f.name) return NextResponse.json({ error: "Give the template a name." }, { status: 400 });
    const id = randomUUID();
    await new Template({ id, projectId, ...f, createdBy: me.email, source: "manual", tags: [], linkedCampaignIds: [], archived: false, favoritedBy: [] } as Record<string, unknown>).save();
    invalidate(projectId, me.companyId);
    return NextResponse.json({ ok: true, id });
  }

  const id = String(body.id || "");
  const doc = await Template.findOne({ id, projectId: { $in: me.projectIds } }).lean<Doc | null>();
  if (!doc) return NextResponse.json({ error: "Template not found" }, { status: 404 });

  if (op === "update") {
    const f = fields();
    if (!f.name) return NextResponse.json({ error: "Give the template a name." }, { status: 400 });
    await Template.updateOne({ id }, { $set: f });
  } else if (op === "duplicate") {
    const copyId = randomUUID();
    await new Template({
      id: copyId, projectId: doc.projectId, name: `${doc.name} (copy)`, subject: doc.subject || "", body: doc.body || "",
      channel: doc.channel || "email", category: doc.category || "", persona: doc.persona || "", segment: doc.segment || "",
      tags: doc.tags || [], status: "draft", createdBy: me.email, source: "manual", linkedCampaignIds: [], archived: false, favoritedBy: [],
    } as Record<string, unknown>).save();
    invalidate(doc.projectId, me.companyId);
    return NextResponse.json({ ok: true, id: copyId });
  } else if (op === "archive") {
    await Template.updateOne({ id }, { $set: { archived: true } });
  } else if (op === "unarchive") {
    await Template.updateOne({ id }, { $set: { archived: false, ...(doc.status === "paused" ? { status: "active" } : {}) } });
  } else if (op === "favorite") {
    await Template.updateOne({ id }, body.on ? { $addToSet: { favoritedBy: me.email } } : { $pull: { favoritedBy: me.email } }, { timestamps: false });
  } else {
    return NextResponse.json({ error: "Unknown operation" }, { status: 400 });
  }
  invalidate(doc.projectId, me.companyId);
  return NextResponse.json({ ok: true, id });
}
