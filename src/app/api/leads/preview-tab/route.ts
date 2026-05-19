import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchTabHeaders, fetchTabRows, isApiKeyConfigured, parseSpreadsheetId } from "@/lib/google-sheets";
import { defaultLeadColumns, mergeWithDefaults, type LeadColumn } from "@/lib/leads-columns";
import { resolveLeadColumnHeaders } from "@/lib/leads-sync";

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; sheetUrl?: string; spreadsheetId?: string; tabTitle?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!isApiKeyConfigured()) {
    return NextResponse.json({ error: "Google Sheets credentials not configured" }, { status: 503 });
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

  let headers: string[] = [];
  let sampleRow: Record<string, unknown> = {};
  try {
    headers = await fetchTabHeaders(spreadsheetId, tabTitle);
    if (headers.length === 0) {
      const rows = await fetchTabRows(spreadsheetId, tabTitle);
      if (rows.length > 0) headers = Object.keys(rows[0] || {});
      if (rows.length > 0) sampleRow = rows[0] as Record<string, unknown>;
    } else {
      const rows = await fetchTabRows(spreadsheetId, tabTitle);
      if (rows.length > 0) sampleRow = rows[0] as Record<string, unknown>;
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to read sheet";
    return NextResponse.json({ error: msg, hint: "Make sure the sheet is shared with the service account or with 'anyone in Thyleads' if the service account is in your Workspace." }, { status: 502 });
  }

  if (headers.length === 0) {
    return NextResponse.json({ headers: [], columns: [], samplePreview: {}, error: "No headers found in this tab" }, { status: 200 });
  }

  const existing = await LeadsSheet.findOne({ projectId }).select("columns").lean<{ columns?: LeadColumn[] }>();
  const baseCols: LeadColumn[] = (existing?.columns && existing.columns.length > 0)
    ? mergeWithDefaults(existing.columns)
    : defaultLeadColumns();
  const resolved = resolveLeadColumnHeaders(headers, baseCols);

  return NextResponse.json({
    headers,
    samplePreview: sampleRow,
    columns: resolved.map((c) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      sourceHeader: c.sourceHeader || "",
      system: c.system,
      custom: c.custom,
    })),
  });
}
