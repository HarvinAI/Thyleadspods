import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ProjectDocument from "@/lib/models/project-document";

export const maxDuration = 30;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const doc = await ProjectDocument
    .findOne({ id })
    .select("+content name mimeType size")
    .lean<{ name: string; mimeType: string; size: number; content: Buffer }>();
  if (!doc || !doc.content) return NextResponse.json({ error: "not found" }, { status: 404 });

  const headers = new Headers();
  headers.set("Content-Type", doc.mimeType || "application/octet-stream");
  headers.set("Content-Length", String(doc.size || doc.content.length));
  const wantsDownload = req.nextUrl.searchParams.get("download") === "1";
  const disposition = wantsDownload ? "attachment" : "inline";
  const safeName = (doc.name || "file").replace(/[\r\n"]/g, "_");
  headers.set("Content-Disposition", `${disposition}; filename="${safeName}"`);
  headers.set("Cache-Control", "private, no-store");

  return new NextResponse(new Uint8Array(doc.content), { status: 200, headers });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const res = await ProjectDocument.deleteOne({ id });
  return NextResponse.json({ ok: true, deleted: res.deletedCount || 0 });
}
