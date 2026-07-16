import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { isApiKeyConfigured, parseSpreadsheetId } from "@/lib/google-sheets";
import { syncLeadsFromGoogleSheet } from "@/lib/leads-sync";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { runOnce } from "@/lib/background-sync";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: {
    actor?: string;
    projectId?: string;
    sheetUrl?: string;
    spreadsheetId?: string;
    tabTitle?: string;
    tabSheetId?: number;
    columnOverrides?: Record<string, string>;
    userColumns?: Array<{ key: string; label: string; type: "text" | "url"; sourceHeader?: string }>;
  };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isApiKeyConfigured()) {
    return NextResponse.json({ error: "Google Sheets credentials are not configured on the server" }, { status: 503 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const tabTitle = String(body.tabTitle || "").trim();
  if (!tabTitle) return NextResponse.json({ error: "tabTitle required" }, { status: 400 });

  const spreadsheetId = (String(body.spreadsheetId || "").trim()) || parseSpreadsheetId(String(body.sheetUrl || ""));
  if (!spreadsheetId) return NextResponse.json({ error: "spreadsheetId or sheetUrl required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const columnOverrides: Record<string, string> = {};
  if (body.columnOverrides && typeof body.columnOverrides === "object") {
    for (const [k, v] of Object.entries(body.columnOverrides)) {
      if (typeof k === "string" && typeof v === "string") columnOverrides[k] = v;
    }
  }

  try {
    const result = await syncLeadsFromGoogleSheet({
      projectId,
      spreadsheetId,
      tabTitle,
      tabSheetId: typeof body.tabSheetId === "number" ? body.tabSheetId : null,
      sheetUrl: String(body.sheetUrl || ""),
      userColumns: Array.isArray(body.userColumns) ? body.userColumns : undefined,
      actor,
      columnOverrides,
    });
    // Kick off the account↔lead mapping immediately in the background so it's ready
    // by the time the user opens the list — instead of waiting for a later list load.
    // runOnce registers the shared key so the list-load trigger won't run it again.
    runOnce(`acct-links:${projectId}`, 60_000, () =>
      buildAccountLeadLinks(projectId).then(() => { void rebuildProjectAccounts(projectId).catch(() => undefined); }).catch(() => undefined),
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Sync failed";
    console.error("[leads/save-tab] sync failed:", msg);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
