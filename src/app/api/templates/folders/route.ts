import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import TemplateFolder from "@/lib/models/template-folder";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 30;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const CAN_WRITE = new Set(["superadmin", "admin", "pod"]);

type FolderDoc = {
  id: string;
  projectId: string;
  createdBy: string;
  name: string;
  color?: string;
  templateIds?: string[];
  createdAt?: Date;
  updatedAt?: Date;
};

function serialize(f: FolderDoc) {
  return {
    id: f.id,
    name: f.name,
    color: f.color || "",
    templateIds: f.templateIds || [],
    createdBy: f.createdBy,
    createdAt: f.createdAt?.toISOString?.() || null,
    updatedAt: f.updatedAt?.toISOString?.() || null,
  };
}

// GET — the actor's own folders for a project.
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (!CAN_WRITE.has(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const folders = await TemplateFolder.find({ projectId, createdBy: actor })
    .sort({ createdAt: 1 })
    .lean<FolderDoc[]>();
  return NextResponse.json({ folders: folders.map(serialize) });
}

// POST — create a folder owned by the actor.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; name?: string; color?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (!CAN_WRITE.has(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const projectId = String(body.projectId || "").trim();
  const name = String(body.name || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const dup = await TemplateFolder.findOne({ projectId, createdBy: actor, name }).select("id").lean<{ id: string }>();
  if (dup) return NextResponse.json({ error: "A folder with that name already exists" }, { status: 409 });

  const doc = await TemplateFolder.create({
    id: randomUUID(),
    projectId,
    createdBy: actor,
    name,
    color: String(body.color || "").trim(),
    templateIds: [],
  });
  return NextResponse.json({ ok: true, folder: serialize(doc.toObject() as FolderDoc) });
}

// PUT — rename/recolour or add/remove templates. Owner-only.
export async function PUT(req: NextRequest) {
  let body: {
    actor?: string; projectId?: string; id?: string;
    name?: string; color?: string;
    addTemplateId?: string; removeTemplateId?: string; templateIds?: unknown;
  };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (!CAN_WRITE.has(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const id = String(body.id || "").trim();
  const projectId = String(body.projectId || "").trim();
  if (!id || !projectId) return NextResponse.json({ error: "id and projectId required" }, { status: 400 });

  await connectDB();
  const folder = await TemplateFolder.findOne({ id, projectId, createdBy: actor });
  if (!folder) return NextResponse.json({ error: "folder not found" }, { status: 404 });

  if (typeof body.name === "string" && body.name.trim()) folder.set("name", body.name.trim());
  if (typeof body.color === "string") folder.set("color", body.color.trim());

  if (Array.isArray(body.templateIds)) {
    folder.set("templateIds", Array.from(new Set(body.templateIds.map((x) => String(x)).filter(Boolean))));
  }
  const cur: string[] = folder.get("templateIds") || [];
  if (body.addTemplateId) {
    const tid = String(body.addTemplateId);
    if (!cur.includes(tid)) folder.set("templateIds", [...cur, tid]);
  }
  if (body.removeTemplateId) {
    const tid = String(body.removeTemplateId);
    folder.set("templateIds", cur.filter((x) => x !== tid));
  }

  await folder.save();
  return NextResponse.json({ ok: true, folder: serialize(folder.toObject() as FolderDoc) });
}

// DELETE — remove a folder (the templates themselves are untouched). Owner-only.
export async function DELETE(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (!CAN_WRITE.has(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const id = (req.nextUrl.searchParams.get("id") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!id || !projectId) return NextResponse.json({ error: "id and projectId required" }, { status: 400 });

  await connectDB();
  const res = await TemplateFolder.deleteOne({ id, projectId, createdBy: actor });
  if (res.deletedCount === 0) return NextResponse.json({ error: "folder not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
