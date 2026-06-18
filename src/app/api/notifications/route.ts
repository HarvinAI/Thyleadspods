import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Notification from "@/lib/models/notification";

function buildQuery(role: string, podId: string, email: string) {
  const q: Record<string, unknown> = {};
  if (role === "superadmin" || role === "admin") {
    q.$or = [{ forRole: "admin" }, { forRole: "superadmin" }, { forUserEmail: email.toLowerCase() }];
  } else if (role === "pod") {
    q.$or = [
      { forRole: "pod", forPodId: "" },
      { forRole: "pod", forPodId: podId },
      { forUserEmail: email.toLowerCase() },
    ];
  } else {
    q.forUserEmail = email.toLowerCase();
  }
  return q;
}

export async function GET(req: NextRequest) {
  await connectDB();
  const role = req.nextUrl.searchParams.get("role") || "";
  const podId = req.nextUrl.searchParams.get("podId") || "";
  const email = req.nextUrl.searchParams.get("email") || "";
  const q = buildQuery(role, podId, email);
  const docs = await Notification.find(q).sort({ createdAt: -1 }).limit(200).lean();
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
  const { ids, email, all, role, podId, resolveIds } = await req.json();
  const emailLower = (email || "").toLowerCase();
  if (!emailLower) return NextResponse.json({ error: "email required" }, { status: 400 });

  // Resolve important notifications ("Solve the Problem") — also marks them read.
  if (Array.isArray(resolveIds) && resolveIds.length) {
    await Notification.updateMany({ _id: { $in: resolveIds } }, { $addToSet: { resolvedBy: emailLower, readBy: emailLower } });
    return NextResponse.json({ ok: true });
  }
  if (all) {
    const q = buildQuery(role || "", podId || "", emailLower);
    await Notification.updateMany(q, { $addToSet: { readBy: emailLower } });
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
  const role = req.nextUrl.searchParams.get("role") || "";
  const podId = req.nextUrl.searchParams.get("podId") || "";
  const email = req.nextUrl.searchParams.get("email") || "";
  const emailLower = email.toLowerCase();
  const q = buildQuery(role, podId, emailLower);
  // Keep important notifications the user hasn't resolved yet — they must stay
  // in the bell until "Solve the Problem" is clicked.
  await Notification.deleteMany({ $and: [q, { $or: [{ important: { $ne: true } }, { resolvedBy: emailLower }] }] });
  return NextResponse.json({ ok: true });
}
