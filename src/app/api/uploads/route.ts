import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UploadBatch from "@/lib/models/upload-batch";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const kind = (req.nextUrl.searchParams.get("kind") || "accounts").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const rows = await UploadBatch.find({ projectId, kind })
    .select("batchId fileName uploadedBy uploadedAt rowsInFile added updated undoneAt undoneBy undoneRemoved undoneRestored headers")
    .sort({ uploadedAt: -1 })
    .limit(40)
    .lean<Array<Record<string, unknown>>>();

  return NextResponse.json({
    uploads: rows.map((r) => ({
      batchId: r.batchId,
      fileName: r.fileName || "",
      uploadedBy: r.uploadedBy || "",
      uploadedAt: r.uploadedAt || null,
      rowsInFile: r.rowsInFile || 0,
      added: r.added || 0,
      updated: r.updated || 0,
      headers: Array.isArray(r.headers) ? (r.headers as string[]).slice(0, 12) : [],
      undoneAt: r.undoneAt || null,
      undoneBy: r.undoneBy || "",
      undoneRemoved: r.undoneRemoved || 0,
      undoneRestored: r.undoneRestored || 0,
    })),
  });
}
