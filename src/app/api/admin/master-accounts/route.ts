import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { getMasterSnapshot } from "@/lib/master-snapshot";

export const maxDuration = 60;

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
  if (!(await actorTabAccess(actor, "accounts"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const snap = await getMasterSnapshot("accounts");
  const totals = snap.totals || {};
  return NextResponse.json({
    accounts: snap.rows,
    columns: snap.columns,
    totals,
    truncated: (Number(totals.accounts) || 0) > (Number(totals.shown) || 0),
    builtAt: snap.builtAt,
    cleared: snap.cleared,
    building: snap.building,
  });
}
