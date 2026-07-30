import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

const FROM_REP = "Shruti";
const TO_REP = "Bharath";
const CLIENT_FILTER = { clientName: { $regex: /^\s*thyleads\s*$/i }, salesRep: { $regex: /^\s*shruti\s*$/i } };

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  await connectDB();
  const count = await ClientDetail.countDocuments(CLIENT_FILTER);
  const sample = await ClientDetail.find(CLIENT_FILTER)
    .select("projectId clientName companyName contactName meetingStatus")
    .limit(5)
    .lean<Array<{ projectId: string; clientName: string; companyName: string; contactName: string; meetingStatus: string }>>();
  return NextResponse.json({ from: FROM_REP, to: TO_REP, count, sample });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; confirm?: boolean };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!body.confirm) return NextResponse.json({ error: "confirm required" }, { status: 400 });
  await connectDB();
  const res = await ClientDetail.updateMany(CLIENT_FILTER, { $set: { salesRep: TO_REP } });
  return NextResponse.json({ ok: true, from: FROM_REP, to: TO_REP, matched: res.matchedCount || 0, modified: res.modifiedCount || 0 });
}
