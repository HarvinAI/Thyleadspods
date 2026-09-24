import { NextRequest, NextResponse } from "next/server";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { ensureClientPortalUser } from "@/lib/client-portal-user";
import { purgeProject } from "@/lib/purge-project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

type ProjectDoc = {
  id: string;
  clientName?: string;
  clientId?: string;
};

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET() {
  await connectDB();
  const projects = await Project.find(AGENCY_PROJECTS).sort({ id: 1 }).lean<ProjectDoc[]>();
  await Promise.all(
    projects.map((p) => ensureClientPortalUser({ id: p.id, clientName: p.clientName, clientId: p.clientId }).catch(() => null)),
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
  const rename: Record<string, unknown> = {};
  if (data && typeof data.clientName === "string" && data.clientName.trim()) {
    const before = await Project.findOne({ id }).select("clientName formerNames")
      .lean<{ clientName?: string; formerNames?: string[] } | null>();
    const was = (before?.clientName || "").trim();
    const now = data.clientName.trim();
    if (was && was.toLowerCase() !== now.toLowerCase()) rename.$addToSet = { formerNames: was };
  }

  const project = await Project.findOneAndUpdate({ id }, { $set: data, ...rename }, { new: true }).lean<ProjectDoc>();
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
