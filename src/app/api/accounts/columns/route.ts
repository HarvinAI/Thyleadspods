import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";
import {
  SYSTEM_COLUMNS,
  CATALOG_COLUMNS,
  type AccountColumn,
  findCatalogByKey,
  slugifyColumnKey,
  isReservedKey,
} from "@/lib/accounts-columns";
import { resyncAllSheets, recordSyncError } from "@/lib/accounts-sync";
import { isApiKeyConfigured } from "@/lib/google-sheets";
import { reExtractFromRawExtras } from "@/lib/accounts-extract";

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
  type?: AccountColumn["type"];
  needles?: string[];
  custom?: boolean;
  fromCatalog?: boolean;
};

function normalizeColumns(input: IncomingColumn[]): AccountColumn[] {
  const out: AccountColumn[] = SYSTEM_COLUMNS.map((c) => ({ ...c }));
  const seen = new Set(out.map((c) => c.key));

  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    let key = String(raw.key || "").trim();
    if (!key && raw.label) key = slugifyColumnKey(String(raw.label));
    if (!key) continue;
    if (isReservedKey(key)) continue;
    if (seen.has(key)) continue;

    const catalog = findCatalogByKey(key);
    if (catalog) {
      out.push({ ...catalog });
      seen.add(catalog.key);
      continue;
    }

    const label = String(raw.label || "").trim();
    if (!label) continue;
    const type = (raw.type === "number" || raw.type === "url") ? raw.type : "text";
    const needles = Array.isArray(raw.needles) && raw.needles.length > 0
      ? raw.needles.map((n) => String(n).trim().toLowerCase()).filter(Boolean)
      : [label.toLowerCase(), key.replace(/_/g, " ")];
    out.push({
      key: slugifyColumnKey(key),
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
  await migrateLegacyGlobalSheet();
  const sheet = await AccountsSheet.findOne({ projectId }).select("columns mandatoryColumns").lean<{ columns?: AccountColumn[]; mandatoryColumns?: string[] }>();
  const columns = sheet?.columns && sheet.columns.length > 0 ? sheet.columns : SYSTEM_COLUMNS.map((c) => ({ ...c }));
  return NextResponse.json({ columns, catalog: CATALOG_COLUMNS, mandatoryColumns: sheet?.mandatoryColumns || [] });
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
  const hasColumns = Array.isArray(body.columns);
  const hasHidden = Array.isArray(body.hiddenDefaultKeys);
  if (!hasColumns && !hasHidden) return NextResponse.json({ error: "columns or hiddenDefaultKeys required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });
  await migrateLegacyGlobalSheet();

  const set: Record<string, unknown> = {};
  let normalized: ReturnType<typeof normalizeColumns> = [];
  if (hasColumns) {
    normalized = normalizeColumns(body.columns as IncomingColumn[]);
    set.columns = normalized;
  } else {
    const existing = await AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: AccountColumn[] }>();
    normalized = (existing?.columns || []) as ReturnType<typeof normalizeColumns>;
  }
  if (hasHidden) {
    set.hiddenDefaultKeys = Array.from(new Set((body.hiddenDefaultKeys as string[]).map((k) => String(k || "").trim()).filter(Boolean)));
  }
  if (Array.isArray(body.mandatoryColumns)) {
    const validKeys = new Set(normalized.map((c) => c.key));
    set.mandatoryColumns = Array.from(new Set((body.mandatoryColumns as string[]).map((k) => String(k || "").trim()).filter((k) => k && validKeys.has(k))));
  }

  await AccountsSheet.updateOne(
    { projectId },
    { $set: set, $setOnInsert: { projectId, rows: [], manualDnc: [] } },
    { upsert: true },
  );

  if (!hasColumns) {
    return NextResponse.json({ ok: true, columns: normalized, hiddenDefaultKeys: set.hiddenDefaultKeys || [] });
  }

  const sheet = await AccountsSheet.findOne({ projectId }).select("googleSheet rows").lean<{
    googleSheet?: { spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string };
    rows?: Array<{ domain: string; rawExtras?: Record<string, string> }>;
  }>();
  const gs = sheet?.googleSheet;
  let resynced = false;
  let reExtracted = 0;

  if (gs?.spreadsheetId && gs.tabTitle && isApiKeyConfigured()) {
    try {
      await resyncAllSheets(projectId, actor);
      resynced = true;
    } catch (e) {
      await recordSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {});
    }
  } else if (Array.isArray(sheet?.rows) && sheet.rows.length > 0) {
    const userCols = normalized.filter((c) => !c.system);
    const fresh = sheet.rows.map((r) => {
      const raw = r.rawExtras || {};
      return { domain: r.domain, extras: reExtractFromRawExtras(raw, userCols) };
    });
    const byDomain = new Map(fresh.filter((r) => Object.keys(r.extras).length > 0).map((r) => [r.domain, r.extras]));
    if (byDomain.size > 0) {
      const full = await AccountsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<Record<string, unknown> & { domain: string }> }>();
      const seen = new Set<string>();
      const rows = (full?.rows || []).map((r) => {
        const extras = seen.has(r.domain) ? undefined : byDomain.get(r.domain);
        seen.add(r.domain);
        return extras ? { ...r, extras } : r;
      });
      await AccountsSheet.updateOne({ projectId }, { $set: { rows } });
      reExtracted = byDomain.size;
    }
  }

  return NextResponse.json({ ok: true, columns: normalized, resynced, reExtracted });
}
