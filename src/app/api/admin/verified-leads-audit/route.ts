import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountLeadLink from "@/lib/models/account-lead-link";
import AccountsSheet from "@/lib/models/accounts-sheet";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  await connectDB();

  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();

  if (!projectId) {
    // Overview: verified-link count per project so we can find the 4,331 one.
    const agg = await AccountLeadLink.aggregate<{ _id: string; verifiedLinks: number }>([
      { $match: { verified: true } },
      { $group: { _id: "$projectId", verifiedLinks: { $sum: 1 } } },
      { $sort: { verifiedLinks: -1 } },
    ]);
    const sheets = await AccountsSheet.find({ projectId: { $in: agg.map((a) => a._id) } }).select("projectId verifiedLeadRowIds").lean<{ projectId: string; verifiedLeadRowIds?: string[] }[]>();
    const listByPid = new Map(sheets.map((s) => [s.projectId, (s.verifiedLeadRowIds || []).length]));
    const projects = await Project.find({ id: { $in: agg.map((a) => a._id) } }).select("id clientName").lean<{ id: string; clientName?: string }[]>();
    const nameByPid = new Map(projects.map((p) => [p.id, p.clientName || ""]));
    return NextResponse.json({
      projects: agg.map((a) => ({ projectId: a._id, clientName: nameByPid.get(a._id) || "", verifiedLinks: a.verifiedLinks, verifiedLeadRowIds: listByPid.get(a._id) ?? 0 })),
    });
  }

  const sheet = await AccountsSheet.findOne({ projectId }).select("verifiedLeadRowIds").lean<{ verifiedLeadRowIds?: string[] }>();
  const listSet = new Set((sheet?.verifiedLeadRowIds || []).map((r) => String(r)));
  const verified = await AccountLeadLink.find({ projectId, verified: true }).select("leadRowId dnc stage").lean<{ leadRowId?: string; dnc?: boolean; stage?: string }[]>();
  const verifiedByStage: Record<string, number> = {};
  for (const v of verified) { const s = v.stage || "icp_in_progress"; verifiedByStage[s] = (verifiedByStage[s] || 0) + 1; }
  const stageAgg = await AccountLeadLink.aggregate<{ _id: string; n: number }>([
    { $match: { projectId } },
    { $group: { _id: "$stage", n: { $sum: 1 } } },
  ]);
  const allByStage: Record<string, number> = {};
  for (const s of stageAgg) allByStage[s._id || "icp_in_progress"] = s.n;
  const rowIds = verified.map((v) => String(v.leadRowId || ""));
  const inList = rowIds.filter((r) => listSet.has(r)).length;
  const notInList = rowIds.filter((r) => !listSet.has(r)).length; // carry/legacy extras
  const dncButVerified = verified.filter((v) => v.dnc).length;
  const dupRowIds = rowIds.length - new Set(rowIds).size;
  // list entries that don't currently resolve to a verified link
  const verifiedRowSet = new Set(rowIds);
  const listNotVerified = Array.from(listSet).filter((r) => !verifiedRowSet.has(r)).length;

  return NextResponse.json({
    projectId,
    verifiedLeadRowIds: listSet.size,
    verifiedLinks: verified.length,
    inListMatched: inList,
    carryOnlyExtras: notInList,
    duplicateVerifiedRowIds: dupRowIds,
    dncButStillVerified: dncButVerified,
    listEntriesWithoutVerifiedLink: listNotVerified,
    verifiedByStage,
    allLeadsByStage: allByStage,
  });
}
