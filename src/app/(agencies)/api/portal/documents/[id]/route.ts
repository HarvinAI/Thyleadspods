import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ProjectDocument from "@/lib/models/project-document";

export const maxDuration = 30;

function toBytes(content: unknown): Uint8Array<ArrayBuffer> | null {
  if (!content) return null;
  if (Buffer.isBuffer(content)) return Uint8Array.from(content);
  if (content instanceof Uint8Array) return Uint8Array.from(content);
  const c = content as { buffer?: unknown; value?: (asRaw?: boolean) => Buffer; data?: number[] };
  if (typeof c.value === "function") {
    const b = c.value(true);
    if (Buffer.isBuffer(b)) return Uint8Array.from(b);
  }
  if (c.buffer && Buffer.isBuffer(c.buffer)) return Uint8Array.from(c.buffer);
  if (Array.isArray(c.data)) return Uint8Array.from(c.data);
  return null;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const doc = await ProjectDocument
    .findOne({ id })
    .select("+content name mimeType size")
    .lean<{ name: string; mimeType: string; size: number; content: unknown }>();
  if (!doc) return NextResponse.json({ error: "not found" }, { status: 404 });

  const bytes = toBytes(doc.content);
  if (!bytes || bytes.byteLength === 0) return NextResponse.json({ error: "file content unavailable" }, { status: 404 });

  const headers = new Headers();
  headers.set("Content-Type", doc.mimeType || "application/octet-stream");
  headers.set("Content-Length", String(bytes.byteLength));
  const wantsDownload = req.nextUrl.searchParams.get("download") === "1";
  const disposition = wantsDownload ? "attachment" : "inline";
  const safeName = (doc.name || "file").replace(/[\r\n"]/g, "_");
  headers.set("Content-Disposition", `${disposition}; filename="${safeName}"`);
  headers.set("Cache-Control", "private, no-store");

  return new NextResponse(bytes, { status: 200, headers });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const res = await ProjectDocument.deleteOne({ id });
  return NextResponse.json({ ok: true, deleted: res.deletedCount || 0 });
}
