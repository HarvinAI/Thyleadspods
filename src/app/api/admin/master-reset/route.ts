import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clearMasterSnapshot } from "@/lib/thyleads/master-snapshot";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const confirm = String(body.confirm || "");
  const role = await actorRole(actor);
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (confirm !== "DELETE") {
    return NextResponse.json({ error: "Pass confirm: \"DELETE\" to clear the master data." }, { status: 400 });
  }
  await clearMasterSnapshot(actor.toLowerCase());
  return NextResponse.json({ ok: true });
}
