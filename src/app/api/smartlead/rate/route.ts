import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { sharedRateCount, sharedRateLimit, smartleadUsageInWindow, isSmartleadRateLimited, getSmartleadCooldownRemainingMs } from "@/lib/smartlead";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const shared = await sharedRateCount();
  return NextResponse.json({
    ok: true,
    shared,
    limit: sharedRateLimit(),
    distributed: shared !== null,
    thisInstance: smartleadUsageInWindow(),
    cooldownMs: isSmartleadRateLimited() ? getSmartleadCooldownRemainingMs() : 0,
  });
}
