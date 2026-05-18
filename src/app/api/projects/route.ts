import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { ensureClientPortalUser } from "@/lib/client-portal-user";

type ProjectDoc = {
  id: string;
  clientName?: string;
  clientId?: string;
};

export async function GET() {
  await connectDB();
  const projects = await Project.find({}).sort({ id: 1 }).lean<ProjectDoc[]>();
  // Backfill: any project that's missing a portal user gets one provisioned now.
  // Cheap when everything's already provisioned (single indexed lookup per project).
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
    ? await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }).catch(() => null)
    : null;
  return NextResponse.json({ project, portalUser: portal });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const { id, data } = await req.json();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const project = await Project.findOneAndUpdate({ id }, { $set: data }, { new: true }).lean<ProjectDoc>();
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  const portal = await ensureClientPortalUser({ id: project.id, clientName: project.clientName, clientId: project.clientId }).catch(() => null);
  return NextResponse.json({ project, portalUser: portal });
}
