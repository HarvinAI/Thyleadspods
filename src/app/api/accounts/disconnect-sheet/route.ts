import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; alsoClearRows?: boolean; sheetKey?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string }>();
  if (!project) return NextResponse.json({ error: "project not found" }, { status: 404 });

  type SheetConn = { sheetUrl?: string; spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; connectedAt?: Date | null; connectedBy?: string; lastSyncAt?: Date | null; lastSyncError?: string; domainColumn?: string; companyColumn?: string; lastRowCount?: number };
  const keyOf = (s: SheetConn) => `${s.spreadsheetId || ""}:${s.tabSheetId ?? s.tabTitle ?? ""}`;
  const sheetKey = String(body.sheetKey || "").trim();

  const doc = await AccountsSheet.findOne({ projectId }).select("googleSheets googleSheet").lean<{ googleSheets?: SheetConn[]; googleSheet?: SheetConn }>();
  const conns: SheetConn[] = (doc?.googleSheets && doc.googleSheets.length > 0)
    ? doc.googleSheets
    : (doc?.googleSheet?.spreadsheetId ? [doc.googleSheet] : []);
  // With a sheetKey, unlink just that sheet; without one, unlink all.
  const remaining = sheetKey ? conns.filter((s) => keyOf(s) !== sheetKey) : [];
  const primary = remaining[0];
  const emptyGoogleSheet = { sheetUrl: "", spreadsheetId: "", tabTitle: "", tabSheetId: null, connectedAt: null, connectedBy: "", lastSyncAt: null, lastSyncError: "", domainColumn: "", companyColumn: "" };
  const legacyGoogleSheet = primary ? {
    sheetUrl: primary.sheetUrl || "", spreadsheetId: primary.spreadsheetId || "", tabTitle: primary.tabTitle || "",
    tabSheetId: primary.tabSheetId ?? null, connectedAt: primary.connectedAt || null, connectedBy: primary.connectedBy || "",
    lastSyncAt: primary.lastSyncAt || null, lastSyncError: primary.lastSyncError || "", domainColumn: primary.domainColumn || "", companyColumn: primary.companyColumn || "",
  } : emptyGoogleSheet;

  const $set: Record<string, unknown> = {
    googleSheets: remaining,
    googleSheet: legacyGoogleSheet,
    updatedAt: new Date(),
  };
  if (remaining.length === 0) $set.source = "upload";
  // Removing the rows a sheet brought in is a deletion — superadmin only, and off by default (append-only).
  if (body.alsoClearRows && role === "superadmin") {
    $set.rows = [];
    $set.totals = { uploaded: 0, dnc: 0, net: 0, uniqueDomains: 0 };
  }

  const res = await AccountsSheet.updateOne({ projectId }, { $set });
  return NextResponse.json({ ok: true, matched: res.matchedCount, remaining: remaining.length, cleared: !!(body.alsoClearRows && role === "superadmin") });
}
