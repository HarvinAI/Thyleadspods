import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import LeadsSheet from "@/lib/models/leads-sheet";
import { actorRole } from "@/lib/execution/access";
import { deleteProjectLeads } from "@/lib/enterprise/sdr-delete";
import { leadRowIdentity } from "@/lib/leads-sync";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") {
    return NextResponse.json({ error: "Only the superadmin can delete leads." }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const identities = new Set((Array.isArray(body.identities) ? body.identities : []).map((d: unknown) => String(d || "").trim()).filter(Boolean) as string[]);
  if (!projectId || identities.size === 0) return NextResponse.json({ error: "Pick at least one lead." }, { status: 400 });
  if (identities.size > 10000) return NextResponse.json({ error: "Delete at most 10,000 leads at a time." }, { status: 400 });
  await connectDB();
  const sheet = await LeadsSheet.findOne({ projectId }).select("rows.id rows.extras").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }> } | null>();
  const rowIds = (sheet?.rows || []).filter((r) => identities.has(leadRowIdentity(r.extras || {}))).map((r) => String(r.id));
  if (rowIds.length === 0) return NextResponse.json({ error: "These leads were not found. Refresh and try again." }, { status: 404 });
  const leads = await deleteProjectLeads(projectId, rowIds);
  return NextResponse.json({ ok: true, leads });
}
