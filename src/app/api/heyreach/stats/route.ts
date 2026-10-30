import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { heyreachConfigured, heyreachOverallStats } from "@/lib/heyreach";

export const dynamic = "force-dynamic";

async function isStaff(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if ((await tenancyOf(e)).kind === "enterprise") return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return ["superadmin", "admin", "pod"].includes(u?.role || "");
}

export async function GET(req: NextRequest) {
  if (!(await isStaff(req.nextUrl.searchParams.get("actor") || ""))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, stats: null });
  try {
    const stats = await heyreachOverallStats({});
    return NextResponse.json({ configured: true, stats });
  } catch (e) {
    return NextResponse.json({ configured: true, stats: null, error: e instanceof Error ? e.message : "LinkedIn platform error" });
  }
}
