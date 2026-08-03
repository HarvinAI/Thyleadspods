import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountLeadLink from "@/lib/models/account-lead-link";
import AccountsSheet from "@/lib/models/accounts-sheet";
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
  let body: { actor?: string; projectId?: string; rowIds?: string[]; dnc?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  const dnc = body.dnc !== false;
  const rowIds = Array.from(new Set((Array.isArray(body.rowIds) ? body.rowIds : []).map((r) => String(r)).filter(Boolean)));
  if (!projectId || rowIds.length === 0) {
    return NextResponse.json({ error: "projectId and rowIds are required" }, { status: 400 });
  }

  await connectDB();
  const res = await AccountLeadLink.updateMany(
    { projectId, leadRowId: { $in: rowIds } },
    { $set: { dnc, dncAt: dnc ? new Date() : null, dncBy: dnc ? actor.toLowerCase() : "", ...(dnc ? { verified: false } : {}) } },
  );
  // A DNC lead leaves the Verified DB — drop it from the source-of-truth list.
  if (dnc) {
    const sheet = await AccountsSheet.findOne({ projectId }).select("verifiedLeadRowIds").lean<{ verifiedLeadRowIds?: string[] }>();
    const rem = new Set(rowIds);
    const next = (sheet?.verifiedLeadRowIds || []).map((r) => String(r)).filter((r) => r && !rem.has(r));
    await AccountsSheet.updateOne({ projectId }, { $set: { verifiedLeadRowIds: next }, $setOnInsert: { projectId, rows: [] } }, { upsert: true }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, dnc, matched: res.matchedCount, modified: res.modifiedCount });
}
