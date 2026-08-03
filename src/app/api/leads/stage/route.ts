import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountLeadLink from "@/lib/models/account-lead-link";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { isValidStage } from "@/lib/lead-stages";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; rowIds?: string[]; stage?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  const stage = String(body.stage || "").trim();
  const rowIds = Array.from(new Set((Array.isArray(body.rowIds) ? body.rowIds : []).map((r) => String(r)).filter(Boolean)));
  if (!projectId || !isValidStage(stage) || rowIds.length === 0) {
    return NextResponse.json({ error: "projectId, a valid stage, and rowIds are required" }, { status: 400 });
  }

  await connectDB();

  // Persist the stage in a source-of-truth map on the sheet (like verifiedLeadRowIds),
  // keyed by stable leadRowId. buildAccountLeadLinks re-derives each link's stage from
  // this, so the background delete+reinsert remap can never revert a lead's stage
  // (e.g. Final Lead List → ICP Enrichment) — the bug this fixes.
  const sheet = await AccountsSheet.findOne({ projectId }).select("leadStages verifiedLeadRowIds").lean<{ leadStages?: Record<string, string>; verifiedLeadRowIds?: string[] }>();
  const stages: Record<string, string> = { ...(sheet?.leadStages || {}) };
  for (const r of rowIds) { stages[r] = stage; }
  const sheetSet: Record<string, unknown> = { leadStages: stages };
  // The Verified DB IS the Final Lead List — moving a lead to any other stage removes
  // it from the Verified DB.
  if (stage !== "final") {
    const rem = new Set(rowIds);
    sheetSet.verifiedLeadRowIds = (sheet?.verifiedLeadRowIds || []).map((r) => String(r)).filter((r) => r && !rem.has(r));
  }
  await AccountsSheet.updateOne(
    { projectId },
    { $set: sheetSet, $setOnInsert: { projectId, rows: [] } },
    { upsert: true },
  );

  const res = await AccountLeadLink.updateMany(
    { projectId, leadRowId: { $in: rowIds } },
    { $set: { stage, ...(stage !== "final" ? { verified: false } : {}) } },
  );
  return NextResponse.json({ ok: true, stage, matched: res.matchedCount, modified: res.modifiedCount });
}
