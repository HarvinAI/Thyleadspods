import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { defaultLeadColumns, isDefaultLeadKey, slugifyLeadKey, type LeadColumn } from "@/lib/leads-columns";
import { resyncAllLeadSheets, recordLeadsSyncError } from "@/lib/leads-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type IncomingColumn = {
  key?: string;
  label?: string;
  type?: LeadColumn["type"];
  needles?: string[];
  custom?: boolean;
};

function normalizeColumns(input: IncomingColumn[]): LeadColumn[] {
  const out: LeadColumn[] = defaultLeadColumns();
  const seen = new Set(out.map((c) => c.key));

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    let key = String(raw.key || "").trim();
    if (!key && raw.label) key = slugifyLeadKey(String(raw.label));
    if (!key) continue;
    if (isDefaultLeadKey(key)) continue;
    if (seen.has(key)) continue;

    const label = String(raw.label || "").trim();
    if (!label) continue;
    const type = raw.type === "url" ? "url" : "text";
    const needles = Array.isArray(raw.needles) && raw.needles.length > 0
      ? raw.needles.map((n) => String(n).trim().toLowerCase()).filter(Boolean)
      : [label.toLowerCase(), key.replace(/_/g, " ")];
    out.push({
      key: slugifyLeadKey(key),
      label,
      type,
      needles: Array.from(new Set(needles)),
      custom: true,
    });
    seen.add(key);
  }
  return out;
}

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  await connectDB();
  const sheet = await LeadsSheet.findOne({ projectId }).select("columns mandatoryColumns").lean<{ columns?: LeadColumn[]; mandatoryColumns?: string[] }>();
  const columns = (sheet?.columns && sheet.columns.length > 0) ? sheet.columns : defaultLeadColumns();
  return NextResponse.json({ columns, mandatoryColumns: sheet?.mandatoryColumns || [] });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; columns?: IncomingColumn[]; hiddenDefaultKeys?: string[]; mandatoryColumns?: string[] };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!Array.isArray(body.columns)) return NextResponse.json({ error: "columns array required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  const normalized = normalizeColumns(body.columns);
  const hiddenDefaultKeys = Array.isArray(body.hiddenDefaultKeys)
    ? Array.from(new Set(
        body.hiddenDefaultKeys
          .map((k) => String(k || "").trim())
          .filter((k) => k && isDefaultLeadKey(k))
      ))
    : [];
  const validKeys = new Set(normalized.map((c) => c.key));
  const mandatoryColumns = Array.isArray(body.mandatoryColumns)
    ? Array.from(new Set(body.mandatoryColumns.map((k) => String(k || "").trim()).filter((k) => k && validKeys.has(k))))
    : [];

  await LeadsSheet.updateOne(
    { projectId },
    { $set: { columns: normalized, hiddenDefaultKeys, mandatoryColumns }, $setOnInsert: { projectId, rows: [] } },
    { upsert: true },
  );

  const sheet = await LeadsSheet.findOne({ projectId }).select("googleSheet").lean<{
    googleSheet?: { spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string };
  }>();
  const gs = sheet?.googleSheet;
  let resynced = false;
  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    try {
      await resyncAllLeadSheets(projectId, actor);
      resynced = true;
    } catch (e) {
      await recordLeadsSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {});
    }
  }

  return NextResponse.json({ ok: true, columns: normalized, resynced });
}

export async function PATCH(req: NextRequest) {
  let body: { actor?: string; projectId?: string; columnOrder?: string[] };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!Array.isArray(body.columnOrder)) return NextResponse.json({ error: "columnOrder array required" }, { status: 400 });

  const columnOrder = Array.from(new Set(body.columnOrder.map((k) => String(k || "").trim()).filter(Boolean)));

  await connectDB();
  const res = await LeadsSheet.updateOne({ projectId }, { $set: { columnOrder } });
  if (res.matchedCount === 0) return NextResponse.json({ error: "no leads data for project" }, { status: 404 });
  return NextResponse.json({ ok: true, columnOrder });
}
