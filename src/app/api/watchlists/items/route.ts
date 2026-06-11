import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Watchlist from "@/lib/models/watchlist";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain } from "@/lib/accounts-domain";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const ALLOWED = ["superadmin", "admin", "pod"];

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; watchlistId?: string; domains?: string[]; action?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const projectId = String(body.projectId || "").trim();
  const watchlistId = String(body.watchlistId || "").trim();
  const action = body.action === "remove" ? "remove" : "add";
  const acctKeys = Array.from(new Set((Array.isArray(body.domains) ? body.domains : []).map((d) => normalizeDomain(String(d))).filter(Boolean)));
  if (!projectId || !watchlistId || acctKeys.length === 0) {
    return NextResponse.json({ error: "projectId, watchlistId and domains are required" }, { status: 400 });
  }

  await connectDB();
  const wl = await Watchlist.findOne({ _id: watchlistId, projectId }).catch(() => null);
  if (!wl) return NextResponse.json({ error: "watchlist not found" }, { status: 404 });

  const update = action === "remove" ? { $pull: { acctKeys: { $in: acctKeys } } } : { $addToSet: { acctKeys: { $each: acctKeys } } };
  await Watchlist.updateOne({ _id: watchlistId, projectId }, update);
  const fresh = await Watchlist.findById(watchlistId).select("acctKeys").lean<{ acctKeys?: string[] }>();
  return NextResponse.json({ ok: true, action, count: (fresh?.acctKeys || []).length });
}
