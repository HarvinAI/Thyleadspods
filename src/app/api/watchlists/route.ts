import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Watchlist from "@/lib/models/watchlist";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { isDemoProject, demoWatchlists } from "@/lib/thyleads/demo-data";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const ALLOWED = ["superadmin", "admin", "pod"];

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (isDemoProject(projectId)) return NextResponse.json(demoWatchlists());
  if (!ALLOWED.includes(role) && !(await clientOwnsProject(actor, projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const lists = await Watchlist.find({ projectId }).sort({ createdAt: -1 }).select("name createdBy acctKeys createdAt").lean<{ _id: unknown; name?: string; createdBy?: string; acctKeys?: string[]; createdAt?: Date }[]>();
  return NextResponse.json({
    watchlists: lists.map((w) => ({
      id: String(w._id),
      name: w.name || "Untitled",
      createdBy: w.createdBy || "",
      count: (w.acctKeys || []).length,
      createdAt: w.createdAt ? new Date(w.createdAt).toISOString() : null,
    })),
  });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; name?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const projectId = String(body.projectId || "").trim();
  const name = String(body.name || "").trim();
  if (!projectId || !name) return NextResponse.json({ error: "projectId and name are required" }, { status: 400 });

  await connectDB();
  const doc = await Watchlist.create({ projectId, name, createdBy: actor.toLowerCase(), acctKeys: [] });
  return NextResponse.json({ id: String(doc._id), name: doc.name, createdBy: doc.createdBy, count: 0, createdAt: doc.get("createdAt")?.toISOString?.() || null });
}
