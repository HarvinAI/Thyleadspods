import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import UploadBatch from "@/lib/models/upload-batch";
import ProjectAccount from "@/lib/models/project-account";
import LeadsSheet from "@/lib/models/leads-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { leadRowIdentity } from "@/lib/leads-sync";
import { parseLegacyBatchId, parseLegacyLeadsBatchId, legacyAddedKeys, legacyLeadRowIds } from "@/lib/legacy-uploads";

export const dynamic = "force-dynamic";

async function canRead(actor: string, projectId: string): Promise<boolean> {
  const e = (actor || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  if (["superadmin", "admin", "pod"].includes(u?.role || "")) return true;
  return clientOwnsProject(e, projectId);
}

async function domainsForKeys(projectId: string, keys: string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await ProjectAccount.find({ projectId, acctKey: { $in: keys } }).select("domain").lean<{ domain?: string }[]>();
  return Array.from(new Set(rows.map((r) => r.domain || "").filter(Boolean)));
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const projectId = (sp.get("projectId") || "").trim();
  const batchId = (sp.get("batchId") || "").trim();
  if (!projectId || !batchId) return NextResponse.json({ error: "projectId and batchId required" }, { status: 400 });
  if (!(await canRead(sp.get("actor") || "", projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();

  const legacyAcct = parseLegacyBatchId(batchId);
  if (legacyAcct) {
    if (legacyAcct.projectId !== projectId) return NextResponse.json({ error: "no such upload" }, { status: 404 });
    const domains = await domainsForKeys(projectId, await legacyAddedKeys(projectId, legacyAcct.at));
    return NextResponse.json({ kind: "accounts", domains, count: domains.length });
  }
  const legacyLeads = parseLegacyLeadsBatchId(batchId);
  if (legacyLeads) {
    if (legacyLeads.projectId !== projectId) return NextResponse.json({ error: "no such upload" }, { status: 404 });
    const rowIds = Array.from(new Set(await legacyLeadRowIds(projectId, legacyLeads.at)));
    return NextResponse.json({ kind: "leads", rowIds, count: rowIds.length });
  }

  const batch = await UploadBatch.findOne({ batchId, projectId })
    .select("kind addedKeys updatedBefore.key identities")
    .lean<{ kind: string; addedKeys?: string[]; updatedBefore?: Array<{ key?: string }>; identities?: string[] } | null>();
  if (!batch) return NextResponse.json({ error: "no such upload" }, { status: 404 });

  if (batch.kind === "leads") {
    const want = new Set(batch.identities || []);
    const sheet = await LeadsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }> } | null>();
    const rowIds = (sheet?.rows || []).filter((r) => want.has(leadRowIdentity(r.extras || {}))).map((r) => r.id);
    return NextResponse.json({ kind: "leads", rowIds, count: rowIds.length });
  }

  const keys = Array.from(new Set([...(batch.addedKeys || []), ...(batch.updatedBefore || []).map((u) => u.key || "")].filter(Boolean)));
  const domains = await domainsForKeys(projectId, keys);
  return NextResponse.json({ kind: "accounts", domains, count: domains.length });
}
