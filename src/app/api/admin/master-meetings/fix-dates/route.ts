import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { monthYearIso, todayIso } from "@/lib/master-meeting-dates";

export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const today = todayIso();
  const bogus = await MasterMeeting.find({ meetingDate: today })
    .select("id month year clientName companyName meetingDate")
    .lean<Array<{ id: string; month?: string; year?: number; clientName?: string; companyName?: string; meetingDate?: string }>>();

  const changes: Array<{ clientName?: string; companyName?: string; from: string; to: string }> = [];
  for (const r of bogus) {
    const to = monthYearIso(r.month, r.year);
    await MasterMeeting.updateOne({ id: r.id }, { $set: { meetingDate: to } });
    changes.push({ clientName: r.clientName, companyName: r.companyName, from: today, to });
  }
  return NextResponse.json({ ok: true, today, fixed: changes.length, changes });
}
