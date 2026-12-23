import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity, type SdrIdentity } from "@/lib/enterprise/sdr-scope";
import SdrTask, { TASK_PRIORITIES, TASK_SCOPES, TASK_STATUSES, TASK_TYPES } from "@/lib/models/sdr-task";
import ProjectAccount from "@/lib/models/project-account";
import ClientCampaign from "@/lib/models/client-campaign";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

type TaskDoc = {
  id: string; title: string; description?: string; type?: string; priority?: string; status?: string;
  dueAt?: Date | null; relatedDomain?: string; relatedCompany?: string; relatedContact?: string; projectId?: string;
  scope?: string; campaignName?: string; completedAt?: Date | null; createdBy?: string; createdAt?: Date; updatedAt?: Date;
};

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pick = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] =>
  (list as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : fallback;

function dayBounds(tzOffsetMin: number): { start: Date; end: Date; weekStart: Date } {
  const now = Date.now();
  const local = now - tzOffsetMin * 60_000;
  const startLocal = Math.floor(local / DAY) * DAY;
  const start = new Date(startLocal + tzOffsetMin * 60_000);
  const end = new Date(start.getTime() + DAY);
  const dow = new Date(startLocal).getUTCDay();
  const weekStart = new Date(start.getTime() - ((dow + 6) % 7) * DAY);
  return { start, end, weekStart };
}

function serialize(d: TaskDoc) {
  return {
    id: d.id,
    title: d.title,
    description: d.description || "",
    type: d.type || "other",
    priority: d.priority || "medium",
    status: d.status || "pending",
    dueAt: d.dueAt ? new Date(d.dueAt).toISOString() : null,
    relatedDomain: d.relatedDomain || "",
    relatedCompany: d.relatedCompany || "",
    relatedContact: d.relatedContact || "",
    projectId: d.projectId || "",
    scope: d.scope || "mine",
    campaignName: d.campaignName || "",
    completedAt: d.completedAt ? new Date(d.completedAt).toISOString() : null,
    createdBy: d.createdBy || "",
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
  };
}

async function stageDomains(me: SdrIdentity, stage: string): Promise<string[]> {
  const base: Record<string, unknown> = { projectId: { $in: me.projectIds } };
  if (stage === "In Campaign") base.$or = [{ inCampaignAt: { $ne: null } }, { "campaignIds.0": { $exists: true } }];
  else if (stage === "Verified") Object.assign(base, { verified: true, inCampaignAt: null, "campaignIds.0": { $exists: false } });
  else if (stage === "Net New") Object.assign(base, { verified: { $ne: true }, dnc: { $ne: true }, junk: { $ne: true } });
  else if (stage === "DNC") base.dnc = true;
  else return [];
  const rows = await ProjectAccount.find(base).select("domain").limit(20000).lean<Array<{ domain?: string }>>();
  return Array.from(new Set(rows.map((r) => String(r.domain || "").toLowerCase()).filter(Boolean)));
}

function tabFilter(tab: string): Record<string, unknown> {
  if (tab === "account") return { $or: [{ scope: "account" }, { relatedDomain: { $nin: ["", null] } }] };
  if (tab === "campaign") return { $or: [{ scope: "campaign" }, { type: "campaign" }, { campaignName: { $nin: ["", null] } }] };
  return {};
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowAe: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  const mode = sp.get("mode") || "";
  if (mode === "accounts") {
    const q = (sp.get("q") || "").trim();
    const filter: Record<string, unknown> = { projectId: { $in: me.projectIds }, junk: { $ne: true } };
    if (q) filter.$or = [{ company: { $regex: escapeRx(q), $options: "i" } }, { domain: { $regex: escapeRx(q), $options: "i" } }];
    const rows = await ProjectAccount.find(filter).select("projectId domain company leadList").sort({ company: 1 }).limit(12)
      .lean<Array<{ projectId: string; domain: string; company?: string; leadList?: Array<Record<string, unknown>> }>>();
    return NextResponse.json({
      ok: true,
      accounts: rows.map((r) => ({
        projectId: r.projectId,
        domain: r.domain,
        company: r.company || r.domain,
        contacts: (r.leadList || []).slice(0, 25).map((l) => String(l.name || [l.firstName, l.lastName].filter(Boolean).join(" ") || l.email || "").trim()).filter(Boolean),
      })),
    });
  }
  if (mode === "campaigns") {
    const rows = await ClientCampaign.find({ projectId: { $in: me.projectIds } }).select("name").sort({ updatedAt: -1 }).limit(200)
      .lean<Array<{ name?: string }>>();
    return NextResponse.json({ ok: true, campaigns: Array.from(new Set(rows.map((r) => r.name || "").filter(Boolean))) });
  }

  const tz = Number(sp.get("tz")) || 0;
  const { start, end, weekStart } = dayBounds(tz);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY);
  const owned = { companyId: me.companyId, ownerEmail: me.email };
  const open = { status: { $ne: "done" } };

  const clauses: Record<string, unknown>[] = [owned, tabFilter(sp.get("tab") || "mine")];
  const priority = (sp.get("priority") || "").toLowerCase();
  if ((TASK_PRIORITIES as readonly string[]).includes(priority)) clauses.push({ priority });
  const type = (sp.get("type") || "").toLowerCase();
  if ((TASK_TYPES as readonly string[]).includes(type)) clauses.push({ type });
  const status = (sp.get("status") || "").toLowerCase();
  if ((TASK_STATUSES as readonly string[]).includes(status)) clauses.push({ status });
  const due = sp.get("due") || "";
  if (due === "overdue") clauses.push(open, { dueAt: { $lt: start } });
  else if (due === "today") clauses.push(open, { dueAt: { $gte: start, $lt: end } });
  else if (due === "upcoming") clauses.push(open, { dueAt: { $gte: end } });
  else if (due === "done_week") clauses.push({ status: "done", completedAt: { $gte: weekStart } });
  const stage = sp.get("stage") || "";
  if (stage) clauses.push({ relatedDomain: { $in: await stageDomains(me, stage) } });
  const q = (sp.get("q") || "").trim();
  if (q) {
    const rx = { $regex: escapeRx(q), $options: "i" };
    clauses.push({ $or: [{ title: rx }, { description: rx }, { relatedCompany: rx }, { relatedContact: rx }, { relatedDomain: rx }, { campaignName: rx }] });
  }
  const filter = { $and: clauses.filter((c) => Object.keys(c).length > 0) };

  const limit = sp.get("all") === "1" ? 500 : Math.min(100, Math.max(5, Number(sp.get("limit")) || 10));
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const dir = sp.get("sort") === "latest" ? -1 : 1;

  const [total, docs, statTotal, overdue, dueToday, upcoming, doneWeek, doneLastWeek, doneAll, byPriority, byType, tabMine, tabAccount, tabCampaign] = await Promise.all([
    SdrTask.countDocuments(filter),
    SdrTask.aggregate([
      { $match: filter },
      { $addFields: { _done: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] }, _hasDue: { $cond: [{ $ifNull: ["$dueAt", false] }, 0, 1] } } },
      { $sort: { _done: 1, _hasDue: 1, dueAt: dir, createdAt: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
    ]),
    SdrTask.countDocuments(owned),
    SdrTask.countDocuments({ ...owned, ...open, dueAt: { $lt: start } }),
    SdrTask.countDocuments({ ...owned, ...open, dueAt: { $gte: start, $lt: end } }),
    SdrTask.countDocuments({ ...owned, ...open, dueAt: { $gte: end } }),
    SdrTask.countDocuments({ ...owned, status: "done", completedAt: { $gte: weekStart } }),
    SdrTask.countDocuments({ ...owned, status: "done", completedAt: { $gte: lastWeekStart, $lt: weekStart } }),
    SdrTask.countDocuments({ ...owned, status: "done" }),
    SdrTask.aggregate([{ $match: owned }, { $group: { _id: "$priority", n: { $sum: 1 } } }]),
    SdrTask.aggregate([{ $match: owned }, { $group: { _id: "$type", n: { $sum: 1 } } }]),
    SdrTask.countDocuments(owned),
    SdrTask.countDocuments({ $and: [owned, tabFilter("account")] }),
    SdrTask.countDocuments({ $and: [owned, tabFilter("campaign")] }),
  ]);

  const toMap = (rows: Array<{ _id: string; n: number }>) => Object.fromEntries(rows.map((r) => [r._id || "other", r.n]));
  const weekDelta = doneLastWeek > 0 ? Math.round(((doneWeek - doneLastWeek) / doneLastWeek) * 100) : doneWeek > 0 ? 100 : 0;

  return NextResponse.json({
    ok: true,
    me: { email: me.email, name: me.name },
    tasks: (docs as TaskDoc[]).map(serialize),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    tabs: { mine: tabMine, account: tabAccount, campaign: tabCampaign },
    stats: {
      total: statTotal,
      overdue,
      dueToday,
      upcoming,
      completedWeek: doneWeek,
      completedLastWeek: doneLastWeek,
      weekDelta,
      completed: doneAll,
      completionPct: statTotal > 0 ? Math.round((doneAll / statTotal) * 100) : 0,
      byPriority: toMap(byPriority),
      byType: toMap(byType),
    },
  });
}

type Body = Record<string, unknown>;

function fieldsFrom(b: Body, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
  if (!partial || has("title")) out.title = String(b.title || "").trim().slice(0, 300);
  if (!partial || has("description")) out.description = String(b.description || "").trim().slice(0, 4000);
  if (!partial || has("type")) out.type = pick(TASK_TYPES, b.type, "other");
  if (!partial || has("priority")) out.priority = pick(TASK_PRIORITIES, b.priority, "medium");
  if (!partial || has("status")) out.status = pick(TASK_STATUSES, b.status, "pending");
  if (!partial || has("scope")) out.scope = pick(TASK_SCOPES, b.scope, "mine");
  if (!partial || has("dueAt")) {
    const d = b.dueAt ? new Date(String(b.dueAt)) : null;
    out.dueAt = d && !Number.isNaN(d.getTime()) ? d : null;
  }
  for (const k of ["relatedDomain", "relatedCompany", "relatedContact", "projectId", "campaignName"]) {
    if (!partial || has(k)) out[k] = String(b[k] || "").trim().slice(0, 300);
  }
  if (has("status") || !partial) out.completedAt = out.status === "done" ? new Date() : null;
  return out;
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await sdrIdentity(String(b.actor || ""), { allowAe: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  if (b.action === "bulk") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 500);
    if (ids.length === 0) return NextResponse.json({ error: "Select at least one task" }, { status: 400 });
    const scope = { companyId: me.companyId, ownerEmail: me.email, id: { $in: ids } };
    if (b.op === "delete") {
      const r = await SdrTask.deleteMany(scope);
      return NextResponse.json({ ok: true, count: r.deletedCount || 0 });
    }
    if (b.op === "done") {
      const r = await SdrTask.updateMany({ ...scope, status: { $ne: "done" } }, { $set: { status: "done", completedAt: new Date() } });
      return NextResponse.json({ ok: true, count: r.modifiedCount || 0 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const fields = fieldsFrom(b, false);
  if (!fields.title) return NextResponse.json({ error: "Give the task a title" }, { status: 400 });
  if (fields.projectId && !me.projectIds.includes(String(fields.projectId))) fields.projectId = "";
  const doc = await SdrTask.create({
    ...fields,
    id: randomUUID(),
    companyId: me.companyId,
    ownerEmail: me.email,
    createdBy: me.actor,
  });
  return NextResponse.json({ ok: true, task: serialize(doc.toObject() as TaskDoc) });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await sdrIdentity(String(b.actor || ""), { allowAe: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const id = String(b.id || "");
  if (!id) return NextResponse.json({ error: "Missing task" }, { status: 400 });
  await connectDB();
  const fields = fieldsFrom(b, true);
  if ("title" in fields && !fields.title) return NextResponse.json({ error: "Give the task a title" }, { status: 400 });
  if (fields.projectId && !me.projectIds.includes(String(fields.projectId))) fields.projectId = "";
  const doc = await SdrTask.findOneAndUpdate(
    { id, companyId: me.companyId, ownerEmail: me.email },
    { $set: fields },
    { new: true },
  ).lean<TaskDoc | null>();
  if (!doc) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  return NextResponse.json({ ok: true, task: serialize(doc) });
}

export async function DELETE(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "", { allowAe: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const id = sp.get("id") || "";
  if (!id) return NextResponse.json({ error: "Missing task" }, { status: 400 });
  await connectDB();
  const r = await SdrTask.deleteOne({ id, companyId: me.companyId, ownerEmail: me.email });
  if (!r.deletedCount) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
