import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { unblockEmailAccount } from "@/lib/smartlead";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden — admin or superadmin only" }, { status: 403 });
  }
  if (!id || id === "undefined") {
    return NextResponse.json({ error: "Mailbox id required" }, { status: 400 });
  }
  try {
    const result = await unblockEmailAccount(id);
    return NextResponse.json({ ok: true, id, via: result.via, message: result.message });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Unblock failed" }, { status: 502 });
  }
}
