import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ProjectDocument from "@/lib/models/project-document";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 30;

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "client";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "client";
}

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const docs = await ProjectDocument
    .find({ projectId })
    .select("id name mimeType size category description uploadedBy uploadedByRole createdAt updatedAt")
    .sort({ createdAt: -1 })
    .lean<{
      id: string;
      name: string;
      mimeType: string;
      size: number;
      category: string;
      description: string;
      uploadedBy: string;
      uploadedByRole: string;
      createdAt: Date;
      updatedAt: Date;
    }[]>();

  return NextResponse.json({
    documents: docs.map((d) => ({
      id: d.id,
      name: d.name,
      mimeType: d.mimeType,
      size: d.size,
      category: d.category || "general",
      description: d.description || "",
      uploadedBy: d.uploadedBy || "",
      uploadedByRole: d.uploadedByRole || "",
      uploadedAt: d.createdAt ? d.createdAt.toISOString() : "",
      updatedAt: d.updatedAt ? d.updatedAt.toISOString() : "",
    })),
  });
}

export async function POST(req: NextRequest) {
  let formData: FormData;
  try { formData = await req.formData(); }
  catch { return NextResponse.json({ error: "expected multipart/form-data" }, { status: 400 }); }

  const projectId = String(formData.get("projectId") || "").trim();
  const actor = String(formData.get("actor") || "").trim();
  const category = String(formData.get("category") || "general").trim();
  const description = String(formData.get("description") || "").trim();
  const file = formData.get("file");

  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: "file required" }, { status: 400 });
  if (file.size === 0) return NextResponse.json({ error: "empty file" }, { status: 400 });
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: `file too large (max ${Math.round(MAX_FILE_SIZE / 1024 / 1024)}MB)` }, { status: 413 });
  }

  const role = await actorRole(actor);
  const arrayBuf = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const id = `doc-${crypto.randomBytes(8).toString("hex")}`;

  await connectDB();
  await ProjectDocument.create({
    id,
    projectId,
    name: file.name,
    mimeType: file.type || "application/octet-stream",
    size: file.size,
    category: category || "general",
    description,
    content: buffer,
    uploadedBy: actor,
    uploadedByRole: role,
  });

  return NextResponse.json({
    ok: true,
    document: {
      id,
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      category: category || "general",
      description,
      uploadedBy: actor,
      uploadedByRole: role,
      uploadedAt: new Date().toISOString(),
    },
  });
}
