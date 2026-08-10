import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { presetColumns } from "@/lib/client-column-presets";
import AccountsSheet from "@/lib/models/accounts-sheet";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const isStaff = (r: string) => r === "superadmin" || r === "admin" || r === "pod";

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(actor);
  if (!isStaff(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>();
  const preset = presetColumns(project?.clientName || "", "accounts");
  const { presetKey, presetLabel } = preset;
  const selRaw = req.nextUrl.searchParams.get("cols");
  const cols = selRaw
    ? selRaw.split("|").map((s) => s.trim()).filter(Boolean).map((label) => {
        const match = preset.columns.find((c) => c.label.toLowerCase() === label.toLowerCase());
        return match || { key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"), label, optional: false };
      })
    : preset.columns;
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

  const sheet = await AccountsSheet.findOne({ projectId }).select("templateExcludedAccountsCols").lean<{ templateExcludedAccountsCols?: string[] }>();

  return NextResponse.json({
    columns: cols.map((c) => ({ key: c.key, label: c.label, optional: c.optional, mandatory: !c.optional })),
    mandatoryColumns: cols.filter((c) => !c.optional).map((c) => c.key),
    excludedCols: sheet?.templateExcludedAccountsCols || [],
    presetKey,
    presetLabel,
    canEditMandatory: false,
  });
}

// Mandatory columns are now fixed by the client's preset format (non-optional
// columns), so there is nothing to save — this endpoint just echoes them back.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; excludedCols?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(String(body.actor || ""));
  if (!isStaff(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>();
  const { columns } = presetColumns(project?.clientName || "", "accounts");
  // Persist the user's excluded columns per project (global for all users), so a
  // column unselected in the Required Format modal stays unselected after refresh.
  if (Array.isArray(body.excludedCols)) {
    const excluded = Array.from(new Set(body.excludedCols.map((c) => String(c || "").trim()).filter(Boolean)));
    await AccountsSheet.updateOne(
      { projectId },
      { $set: { templateExcludedAccountsCols: excluded }, $setOnInsert: { projectId, rows: [] } },
      { upsert: true },
    );
  }
  return NextResponse.json({ ok: true, mandatoryColumns: columns.filter((c) => !c.optional).map((c) => c.key) });
}
