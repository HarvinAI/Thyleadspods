import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { pushVerifiedAccounts, pushVerifiedLeads } from "@/lib/thyleads/master-snapshot";

export const maxDuration = 60;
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
  const projectId = String(body.projectId || "").trim();
  const kind = String(body.kind || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (kind !== "accounts" && kind !== "leads") return NextResponse.json({ error: "kind must be accounts or leads" }, { status: 400 });

  const result = kind === "accounts"
    ? await pushVerifiedAccounts(projectId, actor.toLowerCase())
    : await pushVerifiedLeads(projectId, actor.toLowerCase());

  return NextResponse.json({ ok: true, ...result });
}
