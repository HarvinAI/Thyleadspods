import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import { syncLeadsFromGoogleSheet, recordLeadsSyncError } from "@/lib/leads-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";
import { defaultLeadColumns, mergeWithDefaults, sortForDisplay, isDefaultLeadKey, type LeadColumn } from "@/lib/leads-columns";

type StoredRow = { id: string; extras?: Record<string, string> };

type GoogleSheetMeta = {
  sheetUrl?: string;
  spreadsheetId?: string;
  tabTitle?: string;
  tabSheetId?: number | null;
  connectedAt?: Date | null;
  connectedBy?: string;
  lastSyncAt?: Date | null;
  lastSyncError?: string;
  detectedHeaders?: string[];
};

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const [project, initialSnapshot] = await Promise.all([
    Project.findOne({ id: projectId }).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }>(),
    LeadsSheet.findOne({ projectId }).lean<{
      rows?: StoredRow[];
      totals?: { uploaded: number };
      updatedAt?: Date | null;
      googleSheet?: GoogleSheetMeta;
      columns?: LeadColumn[];
    }>(),
  ]);
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  let snapshot: typeof initialSnapshot = initialSnapshot;
  const gs = snapshot?.googleSheet;
  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    const STALE_MS = 60_000;
    const lastSyncMs = gs.lastSyncAt ? new Date(gs.lastSyncAt).getTime() : 0;
    const isFirstSync = !snapshot?.rows || snapshot.rows.length === 0;
    const hasUnmappedDefaultCol = (snapshot?.columns || []).some((c) => isDefaultLeadKey(c.key) && !c.sourceHeader);
    if (isFirstSync || hasUnmappedDefaultCol) {
      try {
        await syncLeadsFromGoogleSheet({
          projectId,
          spreadsheetId: gs.spreadsheetId,
          tabTitle: gs.tabTitle,
          tabSheetId: gs.tabSheetId ?? null,
          sheetUrl: gs.sheetUrl,
        });
        snapshot = await LeadsSheet.findOne({ projectId }).lean<typeof snapshot>();
      } catch (e) {
        await recordLeadsSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {});
      }
    } else if (Date.now() - lastSyncMs > STALE_MS) {
      void syncLeadsFromGoogleSheet({
        projectId,
        spreadsheetId: gs.spreadsheetId,
        tabTitle: gs.tabTitle,
        tabSheetId: gs.tabSheetId ?? null,
        sheetUrl: gs.sheetUrl,
      }).catch(() => {});
    }
  }

  if (!snapshot) {
    return NextResponse.json({
      projectId,
      clientName: project.clientName || "",
      rows: [],
      totals: { uploaded: 0 },
      columns: sortForDisplay(defaultLeadColumns()),
      updatedAt: null,
    }, { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=300" } });
  }

  const rows = (snapshot.rows || []).map((r) => ({ id: r.id, extras: r.extras || {} }));
  const mergedCols = (snapshot.columns && snapshot.columns.length > 0)
    ? mergeWithDefaults(snapshot.columns)
    : defaultLeadColumns();
  const columns = sortForDisplay(mergedCols);

  return NextResponse.json({
    projectId,
    clientName: project.clientName || "",
    rows,
    totals: { uploaded: rows.length },
    columns,
    updatedAt: snapshot.updatedAt?.toISOString?.() || null,
  }, { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=300" } });
}
