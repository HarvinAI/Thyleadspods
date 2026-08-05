import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountsSheet from "@/lib/models/accounts-sheet";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { defaultColumnsForNewProject, type AccountColumn } from "@/lib/accounts-columns";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const isStaff = (r: string) => r === "superadmin" || r === "admin" || r === "pod";

// The upload template's columns mirror the client's own columns (populated from
// their first linked sheet), so the sheet they upload lands in the right format.
async function effectiveColumns(projectId: string): Promise<AccountColumn[]> {
  const doc = await AccountsSheet.findOne({ projectId }).select("columns").lean<{ columns?: AccountColumn[] }>();
  const cols = (doc?.columns || []).filter(Boolean);
  return cols.length > 0 ? cols : defaultColumnsForNewProject();
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(actor);
  if (!isStaff(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const [cols, doc] = await Promise.all([
    effectiveColumns(projectId),
    AccountsSheet.findOne({ projectId }).select("mandatoryColumns").lean<{ mandatoryColumns?: string[] }>(),
  ]);
  const mandatory = new Set((doc?.mandatoryColumns || []).map(String));
  const download = req.nextUrl.searchParams.get("download");

  if (download) {
    const headers = cols.map((c) => c.label);
    const ws = XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Accounts");
    const isCsv = download === "csv";
    const body = isCsv ? XLSX.write(wb, { type: "buffer", bookType: "csv" }) : XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": isCsv ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="accounts-template.${isCsv ? "csv" : "xlsx"}"`,
      },
    });
  }

  return NextResponse.json({
    columns: cols.map((c) => ({ key: c.key, label: c.label, system: !!c.system, mandatory: mandatory.has(c.key) })),
    mandatoryColumns: Array.from(mandatory),
    canEditMandatory: role === "superadmin" || role === "admin",
  });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; mandatoryColumns?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(String(body.actor || ""));
  // Only admins/superadmins may change the mandatory-column set.
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Only admins can change mandatory columns." }, { status: 403 });
  }
  await connectDB();
  const cols = await effectiveColumns(projectId);
  const valid = new Set(cols.map((c) => c.key));
  const next = Array.from(new Set((Array.isArray(body.mandatoryColumns) ? body.mandatoryColumns : []).map(String).filter((k) => valid.has(k))));
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { mandatoryColumns: next, mandatoryUpdatedBy: String(body.actor || "").toLowerCase() }, $setOnInsert: { projectId, rows: [] } },
    { upsert: true },
  );
  return NextResponse.json({ ok: true, mandatoryColumns: next });
}
