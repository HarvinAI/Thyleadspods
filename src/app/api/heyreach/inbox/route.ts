import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { heyreachConfigured, heyreachConversations } from "@/lib/heyreach";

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
  if (!heyreachConfigured()) return NextResponse.json({ configured: false, items: [] });
  const offset = Number(req.nextUrl.searchParams.get("offset") || 0);
  const limit = Number(req.nextUrl.searchParams.get("limit") || 50);
  try {
    const data = await heyreachConversations({ offset, limit });
    return NextResponse.json({ configured: true, ...(data as object) });
  } catch (e) {
    return NextResponse.json({ configured: true, items: [], error: e instanceof Error ? e.message : "LinkedIn platform error" });
  }
}
