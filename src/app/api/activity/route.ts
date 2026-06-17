import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ActivityLog from "@/lib/models/activity-log";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function categorize(message: string): string {
  const m = message.toLowerCase();
  if (/lead|account|mined|logged/.test(m)) return "leads";
  if (/meeting|contact|added .* to|signup|demo/.test(m)) return "meeting";
  if (/campaign/.test(m)) return "campaign";
  if (/target/.test(m)) return "target";
  if (/client/.test(m)) return "client";
  return "general";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actorEmail = String(body?.actorEmail || "").toLowerCase().trim();
  const message = String(body?.message || "").trim();
  if (!actorEmail || !message) return NextResponse.json({ error: "actorEmail and message required" }, { status: 400 });
  await connectDB();
  await ActivityLog.create({
    actorEmail,
    actorName: String(body?.actorName || ""),
    message,
    category: categorize(message),
    projectId: String(body?.projectId || ""),
    ts: new Date(),
  });
  return NextResponse.json({ ok: true });
}

type ActivityDoc = { actorEmail: string; actorName?: string; message: string; category?: string; ts: Date };

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const target = (req.nextUrl.searchParams.get("email") || "").toLowerCase().trim();
  const date = (req.nextUrl.searchParams.get("date") || "").trim();
  const days = Math.min(60, Math.max(1, Number(req.nextUrl.searchParams.get("days") || "1")));

  const role = await actorRole(actor);
  const viewer = (actor || "").toLowerCase().trim();
  const isAdmin = role === "superadmin" || role === "admin";

  // Members may only see their own log; admin/superadmin can view anyone.
  const who = isAdmin ? (target || viewer) : viewer;
  if (!who) return NextResponse.json({ activities: [], canViewOthers: isAdmin });
  if (!isAdmin && target && target !== viewer) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();

  let from: Date;
  let to: Date;
  if (date) {
    // Interpret the date as an IST (UTC+5:30) calendar day so it matches what
    // members see in their timezone.
    from = new Date(`${date}T00:00:00.000+05:30`);
    to = new Date(`${date}T23:59:59.999+05:30`);
  } else {
    to = new Date();
    from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  }

  const docs = await ActivityLog.find({ actorEmail: who, ts: { $gte: from, $lte: to } })
    .sort({ ts: -1 })
    .limit(500)
    .lean<ActivityDoc[]>();

  return NextResponse.json({
    canViewOthers: isAdmin,
    activities: docs.map((d) => ({
      actorEmail: d.actorEmail,
      actorName: d.actorName || "",
      message: d.message,
      category: d.category || "general",
      ts: d.ts instanceof Date ? d.ts.toISOString() : new Date(d.ts).toISOString(),
    })),
  });
}
