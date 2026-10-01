import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UploadBatch from "@/lib/models/upload-batch";
import AccountsSheet from "@/lib/models/accounts-sheet";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor } from "@/lib/admin-tabs";
import { accountKeyFor } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { recordDailySnapshot } from "@/lib/accounts-sync";
import { parseLegacyBatchId, legacyAddedKeys } from "@/lib/legacy-uploads";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Row = { domain: string; company?: string; rootKey?: string; dnc?: boolean; extras?: Record<string, unknown>; rawExtras?: Record<string, unknown> };

async function canWrite(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role clientAccess").lean<{ role?: string; clientAccess?: Record<string, string> }>();
  if (!u) return false;
  return canWriteFor(u.role || "pod", u.clientAccess, projectId);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const batchId = String(body.batchId || "").trim();
  if (!batchId) return NextResponse.json({ error: "batchId required" }, { status: 400 });

  await connectDB();
  type Batch = { batchId: string; projectId: string; kind: string; fileName?: string; addedKeys?: string[]; updatedBefore?: Array<{ key: string; row: Row }>; undoneAt?: Date | null; uploadedAt?: Date };
  let batch = await UploadBatch.findOne({ batchId }).lean<Batch | null>();
  const legacy = batch ? null : parseLegacyBatchId(batchId);
  if (!batch && legacy) {
    const addedKeys = await legacyAddedKeys(legacy.projectId, legacy.at);
    if (addedKeys.length > 0) {
      batch = { batchId, projectId: legacy.projectId, kind: "accounts", fileName: "", addedKeys, updatedBefore: [], undoneAt: null, uploadedAt: legacy.at };
    }
  }
  if (!batch) return NextResponse.json({ error: "no such upload" }, { status: 404 });
  if (batch.undoneAt) return NextResponse.json({ error: "this upload has already been undone" }, { status: 409 });
  if (!(await canWrite(actor, batch.projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (batch.kind !== "accounts") return NextResponse.json({ error: `undo is not supported for ${batch.kind} yet` }, { status: 400 });

  const sheet = await AccountsSheet.findOne({ projectId: batch.projectId })
    .select("rows").lean<{ rows?: Row[] } | null>();
  const rows = sheet?.rows || [];

  const drop = new Set(batch.addedKeys || []);
  const restore = new Map((batch.updatedBefore || []).map((u) => [u.key, u.row]));

  let removed = 0;
  let restored = 0;
  const next: Row[] = [];
  for (const r of rows) {
    const key = accountKeyFor(r.domain, r.company || "");
    if (key && drop.has(key)) { removed++; continue; }
    if (key && restore.has(key)) { next.push(restore.get(key) as Row); restored++; continue; }
    next.push(r);
  }

  const apply = body.apply === true;
  if (!apply) {
    return NextResponse.json({
      ok: true, apply: false, batchId, fileName: batch.fileName || "", legacy: !!legacy,
      wouldRemove: removed, wouldRestore: restored, rowsAfter: next.length, rowsNow: rows.length,
    });
  }

  const uniqueDomains = new Set(next.map((r) => String(r.rootKey || r.domain || ""))).size;
  await AccountsSheet.updateOne(
    { projectId: batch.projectId },
    {
      $set: {
        rows: next,
        totals: { uploaded: next.length, dnc: 0, net: next.length, uniqueDomains },
        updatedAt: new Date(),
      },
    },
  );

  if (legacy) {
    await UploadBatch.updateOne(
      { batchId },
      {
        $setOnInsert: {
          batchId, projectId: batch.projectId, kind: "accounts", fileName: "", uploadedAt: batch.uploadedAt,
          added: (batch.addedKeys || []).length, addedKeys: batch.addedKeys || [], updatedBefore: [], legacy: true,
        },
      },
      { upsert: true },
    );
  }
  await UploadBatch.updateOne(
    { batchId },
    { $set: { undoneAt: new Date(), undoneBy: actor, undoneRemoved: removed, undoneRestored: restored } },
  );

  await recordDailySnapshot(batch.projectId, {
    totalRows: next.length,
    uniqueDomains,
    allDomains: Array.from(new Set(next.map((r) => String(r.rootKey || "")))).filter(Boolean),
    allRows: next.map((r) => r.domain),
  }).catch(() => undefined);

  void rebuildProjectAccounts(batch.projectId).catch(() => {});

  const project = await Project.findOne({ id: batch.projectId }).select("clientName").lean<{ clientName?: string } | null>();
  return NextResponse.json({
    ok: true, apply: true, batchId, fileName: batch.fileName || "",
    removed, restored, rowsAfter: next.length, client: project?.clientName || "",
  });
}
