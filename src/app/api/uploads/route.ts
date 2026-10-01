import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UploadBatch from "@/lib/models/upload-batch";
import { legacyAccountUploads, legacyLeadUploads } from "@/lib/legacy-uploads";

export const dynamic = "force-dynamic";

const LIMIT = 40;

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const kind = (req.nextUrl.searchParams.get("kind") || "accounts").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const rows = await UploadBatch.find({ projectId, kind })
    .select("batchId fileName uploadedBy uploadedAt rowsInFile added updated undoneAt undoneBy undoneRemoved undoneRestored headers legacy")
    .sort({ uploadedAt: -1 })
    .limit(LIMIT)
    .lean<Array<Record<string, unknown>>>();

  const uploads = rows.map((r) => ({
    batchId: String(r.batchId),
    fileName: String(r.fileName || ""),
    uploadedBy: String(r.uploadedBy || ""),
    uploadedAt: (r.uploadedAt as Date | undefined) || null,
    rowsInFile: Number(r.rowsInFile || 0),
    added: Number(r.added || 0),
    updated: Number(r.updated || 0),
    headers: Array.isArray(r.headers) ? (r.headers as string[]).slice(0, 12) : [],
    undoneAt: (r.undoneAt as Date | undefined) || null,
    undoneBy: String(r.undoneBy || ""),
    undoneRemoved: Number(r.undoneRemoved || 0),
    undoneRestored: Number(r.undoneRestored || 0),
    legacy: r.legacy === true,
  }));

  if (kind === "accounts" || kind === "leads") {
    const first = await UploadBatch.findOne({ projectId, kind, legacy: { $ne: true } })
      .sort({ uploadedAt: 1 }).select("uploadedAt").lean<{ uploadedAt?: Date } | null>();
    const known = new Set(uploads.map((u) => u.batchId));
    const legacy = await (kind === "leads" ? legacyLeadUploads : legacyAccountUploads)(projectId, first?.uploadedAt || null, LIMIT).catch(() => []);
    for (const g of legacy) {
      if (known.has(g.batchId)) continue;
      uploads.push({
        batchId: g.batchId, fileName: "", uploadedBy: "", uploadedAt: g.uploadedAt,
        rowsInFile: 0, added: g.added, updated: 0, headers: [],
        undoneAt: null, undoneBy: "", undoneRemoved: 0, undoneRestored: 0, legacy: true,
      });
    }
    uploads.sort((a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime());
  }

  return NextResponse.json({ uploads: uploads.slice(0, LIMIT * 2) });
}
