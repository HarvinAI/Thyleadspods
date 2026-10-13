import { NextRequest, NextResponse } from "next/server";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { ensureClientPortalUser } from "@/lib/agencies/client-portal-user";
import { purgeProject } from "@/lib/purge-project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { removeImportedTemplatesForCampaign } from "@/lib/templates-sync";

type ProjectDoc = {
  id: string;
  clientName?: string;
  clientId?: string;
  companyId?: string;
};

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();

  const ent = actor ? await enterpriseActor(actor) : null;
  const filter = ent
    ? { companyId: ent.companyId }
    : AGENCY_PROJECTS;

  let projects = await Project.find(filter).sort({ id: 1 }).lean<ProjectDoc[]>();

  if (ent) {
    const heads = await UserModel.find({ companyId: ent.companyId, entRole: "ent_admin" })
      .select("email").lean<Array<{ email?: string }>>();
    const headEmails = new Set(heads.map((h) => (h.email || "").toLowerCase()).filter(Boolean));
    if (headEmails.size > 0) {
      projects = projects.filter((p) => !headEmails.has(String((p as { sdrEmail?: string }).sdrEmail || "").toLowerCase()));
    }
  }

  await Promise.all(
    projects
      .filter((p) => !(p as { companyId?: string }).companyId)
      .map((p) => ensureClientPortalUser({ id: p.id, clientName: p.clientName, clientId: p.clientId }).catch(() => null)),
  );
  return NextResponse.json({ projects });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const body = await req.json();
  if (!body?.id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  const project = await Project.findOneAndUpdate(
    { id: body.id },
    { $set: body },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean<ProjectDoc>();
  const portal = project
    ? await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }, { reviveTombstoned: true }).catch(() => null)
    : null;
  return NextResponse.json({ project, portalUser: portal });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const { id, data } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  let unpinned: string[] = [];
  if (data && Array.isArray(data.smartleadCampaignIds)) {
    const before = await Project.findOne({ id }).select("smartleadCampaignIds")
      .lean<{ smartleadCampaignIds?: string[] } | null>();
    const was = new Set((before?.smartleadCampaignIds || []).map((x) => String(x).trim()).filter(Boolean));
    const now = new Set((data.smartleadCampaignIds as unknown[]).map((x) => String(x).trim()).filter(Boolean));
    unpinned = [...was].filter((x) => !now.has(x));
  }

  const rename: Record<string, unknown> = {};
  if (data && typeof data.clientName === "string" && data.clientName.trim()) {
    const before = await Project.findOne({ id }).select("clientName formerNames")
      .lean<{ clientName?: string; formerNames?: string[] } | null>();
    const was = (before?.clientName || "").trim();
    const now = data.clientName.trim();
    if (was && was.toLowerCase() !== now.toLowerCase()) rename.$addToSet = { formerNames: was };
  }

  const project = await Project.findOneAndUpdate({ id }, { $set: data, ...rename }, { new: true }).lean<ProjectDoc>();
  for (const cid of unpinned) {
    void removeImportedTemplatesForCampaign(id, cid).catch(() => undefined);
  }
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  const portal = await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }).catch(() => null);
  return NextResponse.json({ project, portalUser: portal });
}

export async function DELETE(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const id = req.nextUrl.searchParams.get("id") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const purge = await purgeProject(id, actor);
  if (!purge.ok) return NextResponse.json({ error: "purge failed" }, { status: 500 });
  return NextResponse.json({ ok: true, purgedProject: purge.projectId, purge: purge.deleted });
}
