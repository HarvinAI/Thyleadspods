import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchTabHeaders, fetchTabRows, isApiKeyConfigured, parseSpreadsheetId } from "@/lib/google-sheets";
import { SYSTEM_COLUMNS, CATALOG_COLUMNS, detectHeader, type AccountColumn } from "@/lib/accounts-columns";

export const maxDuration = 60;

const DOMAIN_NEEDLES = ["domain", "website", "url", "site"];
const COMPANY_NEEDLES = ["company", "account", "organization", "organisation", "brand", "client"];
const COMPANY_NAME_ONLY_NEEDLES = ["name"];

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
    const rows = await fetchTabRows(spreadsheetId, tabTitle);
    if (headers.length === 0 && rows.length > 0) headers = Object.keys(rows[0] || {});
    if (rows.length > 0) sampleRow = rows[0] as Record<string, unknown>;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to read sheet";
    return NextResponse.json({
      error: msg,
      hint: "Make sure the sheet is shared with the service account (or 'Anyone at thyleads.com with the link').",
    }, { status: 502 });
  }

  if (headers.length === 0) {
    return NextResponse.json({ headers: [], columns: [], samplePreview: {}, error: "No headers found in this tab" }, { status: 200 });
  }

  const existing = await AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: AccountColumn[] }>();
  const userCustom = (existing?.columns || []).filter((c) => !c.system);

  type PreviewColumn = {
    key: string;
    label: string;
    type: "text" | "number" | "url";
    sourceHeader: string;
    system?: boolean;
    custom?: boolean;
  };

  const cols: PreviewColumn[] = [];
  const usedKeys = new Set<string>();
  for (const sys of SYSTEM_COLUMNS) {
    let sourceHeader = "";
    if (sys.key === "domain") {
      sourceHeader = detectHeader(headers, DOMAIN_NEEDLES) || "";
    } else if (sys.key === "company") {
      sourceHeader = detectHeader(headers, COMPANY_NEEDLES) || detectHeader(headers, COMPANY_NAME_ONLY_NEEDLES) || "";
    } else {
      sourceHeader = detectHeader(headers, sys.needles || []) || "";
    }
    cols.push({ key: sys.key, label: sys.label, type: sys.type, system: true, sourceHeader });
    usedKeys.add(sys.key);
  }
  for (const c of userCustom) {
    cols.push({
      key: c.key,
      label: c.label,
      type: c.type,
      custom: !!c.custom,
      sourceHeader: detectHeader(headers, c.needles || []) || "",
    });
    usedKeys.add(c.key);
  }
  for (const cat of CATALOG_COLUMNS) {
    if (usedKeys.has(cat.key)) continue;
    const sourceHeader = detectHeader(headers, cat.needles || []);
    if (!sourceHeader) continue;
    cols.push({ key: cat.key, label: cat.label, type: cat.type, sourceHeader });
  }

  return NextResponse.json({
    headers,
    samplePreview: sampleRow,
    columns: cols,
  });
}
