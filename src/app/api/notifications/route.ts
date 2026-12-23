import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";
import UserModel from "@/lib/models/user";
import { activeImpersonation } from "@/lib/tenancy";

const NO_EMAIL = { $in: ["", null] };

async function scopeQuery(rawEmail: string): Promise<Record<string, unknown> | null> {
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!email) return null;
  const u = await UserModel.findOne({ email }).select("role podId accountType companyId").lean<{ role?: string; podId?: string; accountType?: string; companyId?: string } | null>();
  if (!u) return null;
  if (u.accountType === "enterprise") return { forUserEmail: email };
  if (await activeImpersonation(email).catch(() => null)) return null;
  const role = u.role || "";
  if (role === "superadmin" || role === "admin") {
    return { $or: [{ forRole: "admin", forUserEmail: NO_EMAIL }, { forRole: "superadmin", forUserEmail: NO_EMAIL }, { forUserEmail: email }] };
  }
  if (role === "pod") {
    const podId = String(u.podId || "");
    return { $or: [{ forRole: "pod", forPodId: { $in: ["", null] }, forUserEmail: NO_EMAIL }, ...(podId ? [{ forRole: "pod", forPodId: podId, forUserEmail: NO_EMAIL }] : []), { forUserEmail: email }] };
  }
  return { forUserEmail: email };
}

export async function GET(req: NextRequest) {
  await connectDB();
  const email = req.nextUrl.searchParams.get("email") || "";
  const q = await scopeQuery(email);
  if (!q) return NextResponse.json({ notifications: [], now: new Date() });
  if (req.nextUrl.searchParams.get("tasks") === "1") {
    const now = new Date();
    const since = Date.parse(req.nextUrl.searchParams.get("since") || "");
    const rows = Number.isFinite(since)
      ? await Notification.find({ $and: [q, { forUserEmail: email.trim().toLowerCase(), kind: "task-done", readBy: { $ne: email.trim().toLowerCase() }, createdAt: { $gt: new Date(since - 10_000) } }] }).sort({ createdAt: -1 }).limit(4).lean<Array<{ _id: unknown; message: string; actionLabel?: string; actionUrl?: string; meta?: Record<string, unknown> }>>()
      : [];
    return NextResponse.json({ now, notifications: rows.reverse().map((r) => ({ id: String(r._id), message: r.message, actionLabel: r.actionLabel || undefined, actionUrl: r.actionUrl || undefined, meta: r.meta })) });
  }
  const docs = await Notification.find({ $and: [q, { kind: { $ne: "task-waiting" } }] }).sort({ createdAt: -1 }).limit(200).lean();
  const emailLower = email.toLowerCase();
  const notifications = docs.map((d) => {
    const n = d as unknown as { _id: { toString(): string }; readBy?: string[]; resolvedBy?: string[]; createdAt: Date; forRole: string; forPodId?: string; forUserEmail?: string; message: string; important?: boolean; kind?: string; actionLabel?: string; actionUrl?: string; meta?: Record<string, unknown> };
    return {
      id: String(n._id),
      forRole: n.forRole,
      forPodId: n.forPodId || undefined,
      forUserEmail: n.forUserEmail || undefined,
      message: n.message,
      read: (n.readBy || []).includes(emailLower),
      timestamp: n.createdAt,
      important: !!n.important,
      kind: n.kind || undefined,
      actionLabel: n.actionLabel || undefined,
      actionUrl: n.actionUrl || undefined,
      meta: n.meta || undefined,
      resolved: (n.resolvedBy || []).includes(emailLower),
    };
  });
  return NextResponse.json({ notifications });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const { forRole, forPodId, forUserEmail, message } = await req.json();
  if (!forRole || !message) {
    return NextResponse.json({ error: "forRole and message required" }, { status: 400 });
  }
  const doc = await Notification.create({
    forRole,
    forPodId: forPodId || "",
    forUserEmail: (forUserEmail || "").toLowerCase(),
    message,
  });
  return NextResponse.json({ id: String(doc._id) });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const { ids, email, all, resolveIds } = await req.json();
  const emailLower = (email || "").toLowerCase();
  if (!emailLower) return NextResponse.json({ error: "email required" }, { status: 400 });

  if (Array.isArray(resolveIds) && resolveIds.length) {
    await Notification.updateMany({ _id: { $in: resolveIds } }, { $addToSet: { resolvedBy: emailLower, readBy: emailLower } });
    return NextResponse.json({ ok: true });
  }
  if (all) {
    const q = await scopeQuery(emailLower);
    if (q) await Notification.updateMany(q, { $addToSet: { readBy: emailLower } });
    return NextResponse.json({ ok: true });
  }
  if (Array.isArray(ids) && ids.length) {
    await Notification.updateMany({ _id: { $in: ids } }, { $addToSet: { readBy: emailLower } });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "ids[] or all required" }, { status: 400 });
}

export async function DELETE(req: NextRequest) {
  await connectDB();
  const email = req.nextUrl.searchParams.get("email") || "";
  const emailLower = email.toLowerCase();
  const q = await scopeQuery(emailLower);
  if (!q) return NextResponse.json({ ok: true });
  await Notification.deleteMany({ $and: [{ forUserEmail: emailLower }, q, { $or: [{ important: { $ne: true } }, { resolvedBy: emailLower }] }] });
  return NextResponse.json({ ok: true });
}
