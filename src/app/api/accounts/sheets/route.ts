import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

type SheetConn = { sheetUrl?: string; spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; connectedAt?: Date | null; connectedBy?: string; lastSyncAt?: Date | null; lastSyncError?: string; lastRowCount?: number };

const keyOf = (s: SheetConn) => `${s.spreadsheetId || ""}:${s.tabSheetId ?? s.tabTitle ?? ""}`;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const projectId = String(req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  await connectDB();
  const doc = await AccountsSheet.findOne({ projectId }).select("googleSheets googleSheet").lean<{ googleSheets?: SheetConn[]; googleSheet?: SheetConn }>();
  const conns: SheetConn[] = (doc?.googleSheets && doc.googleSheets.length > 0)
    ? doc.googleSheets
    : (doc?.googleSheet?.spreadsheetId ? [doc.googleSheet] : []);
  const sheets = conns.map((s) => ({
    key: keyOf(s),
    tabTitle: s.tabTitle || "",
    sheetUrl: s.sheetUrl || "",
    spreadsheetId: s.spreadsheetId || "",
    tabSheetId: s.tabSheetId ?? null,
    connectedAt: s.connectedAt || null,
    lastSyncAt: s.lastSyncAt || null,
    lastSyncError: s.lastSyncError || "",
    rowCount: s.lastRowCount || 0,
    rawRowCount: (s as { rawRowCount?: number }).rawRowCount ?? null,
    skippedNoDomain: (s as { skippedNoDomain?: number }).skippedNoDomain ?? null,
  }));
  return NextResponse.json({ sheets });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; sheetKey?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const role = await actorRole(String(body.actor || ""));
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = String(body.projectId || "").trim();
  const sheetKey = String(body.sheetKey || "").trim();
  if (!projectId || !sheetKey) return NextResponse.json({ error: "projectId and sheetKey required" }, { status: 400 });

  await connectDB();
  const doc = await AccountsSheet.findOne({ projectId }).select("googleSheets googleSheet").lean<{ googleSheets?: SheetConn[]; googleSheet?: SheetConn }>();
  const conns: SheetConn[] = (doc?.googleSheets && doc.googleSheets.length > 0)
    ? doc.googleSheets
    : (doc?.googleSheet?.spreadsheetId ? [doc.googleSheet] : []);
  const remaining = conns.filter((s) => keyOf(s) !== sheetKey);
  const primary = remaining[0];
  const emptyGoogleSheet = { sheetUrl: "", spreadsheetId: "", tabTitle: "", tabSheetId: null, connectedAt: null, connectedBy: "", lastSyncAt: null, lastSyncError: "", domainColumn: "", companyColumn: "" };
  const legacyGoogleSheet = primary ? {
    sheetUrl: primary.sheetUrl || "", spreadsheetId: primary.spreadsheetId || "", tabTitle: primary.tabTitle || "",
    tabSheetId: primary.tabSheetId ?? null, connectedAt: primary.connectedAt || null, connectedBy: primary.connectedBy || "",
    lastSyncAt: primary.lastSyncAt || null, lastSyncError: primary.lastSyncError || "", domainColumn: "", companyColumn: "",
  } : emptyGoogleSheet;
  const $set: Record<string, unknown> = { googleSheets: remaining, googleSheet: legacyGoogleSheet, updatedAt: new Date() };
  if (remaining.length === 0) $set.source = "upload";
  await AccountsSheet.updateOne({ projectId }, { $set });
  return NextResponse.json({ ok: true, remaining: remaining.length });
}
