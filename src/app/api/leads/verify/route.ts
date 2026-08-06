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
  let body: { actor?: string; projectId?: string; rowIds?: string[]; verified?: boolean };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const role = await actorRole(String(body.actor || ""));
  const verified = body.verified !== false;
  if (verified) {
    if (role !== "superadmin" && role !== "admin" && role !== "pod") {
      return NextResponse.json({ error: "Only staff can push leads to the Verified Database." }, { status: 403 });
    }
  } else if (role !== "superadmin") {
    return NextResponse.json({ error: "Only a super admin can remove data from the Verified Database." }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  const rowIds = Array.from(new Set((Array.isArray(body.rowIds) ? body.rowIds : []).map((r) => String(r)).filter(Boolean)));
  if (!projectId || rowIds.length === 0) {
    return NextResponse.json({ error: "projectId and rowIds are required" }, { status: 400 });
  }

  await connectDB();

  // Persist verified leads as a source-of-truth list on the sheet (like
  // verifiedDomains for accounts). buildAccountLeadLinks re-derives each link's
  // `verified` from this list, so the background delete+reinsert map can never
  // wipe a verification — the bug this fixes.
  // A DNC lead (unsubscribed / opted out) can never be in the Verified DB — skip
  // any row that's flagged dnc when verifying.
  const dncRows = verified
    ? new Set((await AccountLeadLink.find({ projectId, leadRowId: { $in: rowIds }, dnc: true }).select("leadRowId").lean<{ leadRowId?: string }[]>()).map((l) => String(l.leadRowId || "")))
    : new Set<string>();
  const applyRowIds = verified ? rowIds.filter((r) => !dncRows.has(r)) : rowIds;

  const sheet = await AccountsSheet.findOne({ projectId }).select("verifiedLeadRowIds leadStages").lean<{ verifiedLeadRowIds?: string[]; leadStages?: Record<string, string> }>();
  const set = new Set((sheet?.verifiedLeadRowIds || []).map((r) => String(r)).filter(Boolean));
  for (const r of applyRowIds) { if (verified) set.add(r); else set.delete(r); }

  const sheetSet: Record<string, unknown> = { verifiedLeadRowIds: Array.from(set) };
  // The Verified DB IS the Final Lead List: the verified derivation requires
  // stage === "final" AND membership in verifiedLeadRowIds. Adding a row to the
  // list is not enough — if its stage is anything else it silently never appears
  // in the Verified DB. So verifying a lead also forces it to the "final" stage,
  // guaranteeing every non-DNC selected lead actually transfers.
  if (verified && applyRowIds.length > 0) {
    const stages: Record<string, string> = { ...(sheet?.leadStages || {}) };
    for (const r of applyRowIds) { stages[r] = "final"; }
    sheetSet.leadStages = stages;
  }
  await AccountsSheet.updateOne(
    { projectId },
    { $set: sheetSet, $setOnInsert: { projectId, rows: [] } },
    { upsert: true },
  );

  // Immediate flag update so the current view is correct without waiting for a rebuild.
  const res = applyRowIds.length > 0
    ? await AccountLeadLink.updateMany(
        { projectId, leadRowId: { $in: applyRowIds } },
        { $set: verified ? { verified: true, stage: "final" } : { verified: false } },
      )
    : { matchedCount: 0, modifiedCount: 0 };
  return NextResponse.json({ ok: true, verified, matched: res.matchedCount, modified: res.modifiedCount, skippedDnc: rowIds.length - applyRowIds.length });
}
