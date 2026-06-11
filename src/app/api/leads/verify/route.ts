import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; rowIds?: string[]; verified?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const role = await actorRole(String(body.actor || ""));
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  const verified = body.verified !== false;
  const rowIds = Array.from(new Set((Array.isArray(body.rowIds) ? body.rowIds : []).map((r) => String(r)).filter(Boolean)));
  if (!projectId || rowIds.length === 0) {
    return NextResponse.json({ error: "projectId and rowIds are required" }, { status: 400 });
  }

  await connectDB();
  const res = await AccountLeadLink.updateMany(
    { projectId, leadRowId: { $in: rowIds } },
    { $set: { verified } },
  );
  return NextResponse.json({ ok: true, verified, matched: res.matchedCount, modified: res.modifiedCount });
}
