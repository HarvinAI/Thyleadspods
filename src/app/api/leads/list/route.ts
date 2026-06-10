import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { syncLeadsFromGoogleSheet, recordLeadsSyncError } from "@/lib/leads-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";
import { runOnce } from "@/lib/background-sync";

const LEADS_SYNC_TTL_MS = 60_000;
import { defaultLeadColumns, mergeWithDefaults, sortForDisplay, applyColumnOrder, type LeadColumn } from "@/lib/leads-columns";
import { isDemoProject, demoLeadsList } from "@/lib/demo-data";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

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
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json(demoLeadsList());
  }

  await connectDB();

  const [project, initialSnapshot] = await Promise.all([
    Project.findOne({ id: projectId }).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }>(),
    LeadsSheet.findOne({ projectId }).lean<{
      rows?: StoredRow[];
      totals?: { uploaded: number };
      originalFileName?: string;
      uploadedBy?: string;
      updatedAt?: Date | null;
      source?: string;
      googleSheet?: GoogleSheetMeta;
      columns?: LeadColumn[];
      hiddenDefaultKeys?: string[];
      columnOrder?: string[];
    }>(),
  ]);
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }

  const snapshot: typeof initialSnapshot = initialSnapshot;
  const syncedNow = false;
  const syncError = "";

  const gs = snapshot?.googleSheet;
  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    runOnce(`leads-sync:${projectId}`, LEADS_SYNC_TTL_MS, () =>
      syncLeadsFromGoogleSheet({
        projectId,
        spreadsheetId: gs.spreadsheetId!,
        tabTitle: gs.tabTitle!,
        tabSheetId: gs.tabSheetId ?? null,
        sheetUrl: gs.sheetUrl,
        actor,
      }).catch((e) => recordLeadsSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {})),
    );
  }

  if (!snapshot) {
    return NextResponse.json({
      projectId,
      clientName: project.clientName || "",
      clientId: project.clientId || "",
      rows: [],
      totals: { uploaded: 0 },
      originalFileName: "",
      uploadedBy: "",
      updatedAt: null,
      source: "none",
      googleSheet: null,
      columns: sortForDisplay(defaultLeadColumns()),
      hiddenDefaultKeys: [],
      syncedNow: false,
      syncError: "",
    });
  }

  const baseRows = (snapshot.rows || []).map((r) => ({ id: r.id, extras: r.extras || {} }));

  // Attach the stable Lead ID (LD-NNN) + parent Account ID (AC-<CLIENT>-NNN) to
  // each lead by joining the account↔lead links. Build them if missing.
  const links = await AccountLeadLink.find({ projectId }).select("leadRowId leadId accountId accountDomain campaignIds campaignNames").lean<{ leadRowId: string; leadId: string; accountId: string; accountDomain: string; campaignIds?: string[]; campaignNames?: Record<string, string> }[]>();
  if (links.length === 0 && baseRows.length > 0) {
    runOnce(`acct-links:${projectId}`, LEADS_SYNC_TTL_MS, () => buildAccountLeadLinks(projectId));
  }
  const linkByRow = new Map(links.map((l) => [l.leadRowId, l]));
  const rows = baseRows.map((r) => {
    const l = linkByRow.get(r.id);
    const inCampaign = (l?.campaignIds?.length ?? 0) > 0;
    return { ...r, leadCode: l?.leadId || "", accountCode: l?.accountId || "", accountDomain: l?.accountDomain || "", inCampaign, campaignName: inCampaign ? (Object.values(l?.campaignNames || {})[0] || "Campaign") : "" };
  });

  const mergedCols = (snapshot.columns && snapshot.columns.length > 0)
    ? mergeWithDefaults(snapshot.columns)
    : defaultLeadColumns();
  const columns = applyColumnOrder(sortForDisplay(mergedCols), snapshot.columnOrder);

  const gsOut = snapshot.googleSheet?.spreadsheetId
    ? {
        sheetUrl: snapshot.googleSheet.sheetUrl || "",
        spreadsheetId: snapshot.googleSheet.spreadsheetId,
        tabTitle: snapshot.googleSheet.tabTitle || "",
        tabSheetId: snapshot.googleSheet.tabSheetId ?? null,
        connectedAt: snapshot.googleSheet.connectedAt?.toISOString?.() || null,
        connectedBy: snapshot.googleSheet.connectedBy || "",
        lastSyncAt: snapshot.googleSheet.lastSyncAt?.toISOString?.() || null,
        lastSyncError: snapshot.googleSheet.lastSyncError || "",
        detectedHeaders: snapshot.googleSheet.detectedHeaders || [],
      }
    : null;

  return NextResponse.json({
    projectId,
    clientName: project.clientName || "",
    clientId: project.clientId || "",
    rows,
    totals: { uploaded: rows.length },
    originalFileName: snapshot.originalFileName || "",
    uploadedBy: snapshot.uploadedBy || "",
    updatedAt: snapshot.updatedAt?.toISOString?.() || null,
    source: snapshot.source || "upload",
    googleSheet: gsOut,
    columns,
    hiddenDefaultKeys: snapshot.hiddenDefaultKeys || [],
    columnOrder: snapshot.columnOrder || [],
    syncedNow,
    syncError,
  });
}
