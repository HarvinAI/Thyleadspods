import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Watchlist from "@/lib/models/watchlist";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const ALLOWED = ["superadmin", "admin", "pod"];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { actor?: string; name?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const role = await actorRole(String(body.actor || ""));
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const name = String(body.name || "").trim();
  if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });

  await connectDB();
  const res = await Watchlist.updateOne({ _id: id }, { $set: { name } }).catch(() => null);
  if (!res || res.matchedCount === 0) return NextResponse.json({ error: "watchlist not found" }, { status: 404 });
  return NextResponse.json({ ok: true, name });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const role = await actorRole(req.nextUrl.searchParams.get("actor") || "");
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  await Watchlist.deleteOne({ _id: id }).catch(() => null);
  return NextResponse.json({ ok: true });
}
