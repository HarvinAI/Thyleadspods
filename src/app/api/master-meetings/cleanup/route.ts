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

const BAD_IMPORT_FILTER = { salesRep: "Rahul", outreachStatus: "email", meetingLink: "" };

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  await connectDB();
  const count = await ClientDetail.countDocuments(BAD_IMPORT_FILTER);
  const sample = await ClientDetail.find(BAD_IMPORT_FILTER)
    .select("projectId clientName companyName meetingDate")
    .limit(5)
    .lean<Array<{ projectId: string; clientName: string; companyName: string; meetingDate: string }>>();
  return NextResponse.json({ count, sample, filter: BAD_IMPORT_FILTER });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; confirm?: boolean };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!body.confirm) return NextResponse.json({ error: "confirm required" }, { status: 400 });
  await connectDB();
  const res = await ClientDetail.deleteMany(BAD_IMPORT_FILTER);
  return NextResponse.json({ ok: true, deleted: res.deletedCount || 0 });
}
