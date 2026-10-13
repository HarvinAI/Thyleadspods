import { NextRequest, NextResponse } from "next/server";
import { enterpriseCanEditFormat } from "@/lib/enterprise/enterprise";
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

  const sheet = await AccountsSheet.findOne({ projectId }).select("templateDeletedAccountsCols templateAccountsColOrder templateExcludedAccountsCols templateCustomAccountsCols mandatoryColumns mandatoryColumnsSet").lean<{ templateDeletedAccountsCols?: string[]; templateAccountsColOrder?: string[]; templateExcludedAccountsCols?: string[]; templateCustomAccountsCols?: Array<{ key: string; label: string }>; mandatoryColumns?: string[]; mandatoryColumnsSet?: boolean }>();

  const slugCol = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  const merged: Array<{ key: string; label: string; optional?: boolean; custom?: boolean }> = cols.map((c) => ({ key: c.key, label: c.label, optional: c.optional }));
  const present = new Set(merged.map((c) => c.key));
  for (const cc of (sheet?.templateCustomAccountsCols || [])) {
    const key = (cc?.key || slugCol(String(cc?.label || ""))).trim();
    if (key && cc?.label && !present.has(key)) { merged.push({ key, label: String(cc.label), optional: true, custom: true }); present.add(key); }
  }
  const deleted = new Set((sheet?.templateDeletedAccountsCols || []).map(String).filter(Boolean));
  const kept = merged.filter((c) => !deleted.has(c.key));
  merged.length = 0;
  merged.push(...kept);

  const adminMandatory = new Set((sheet?.mandatoryColumns || []).map(String).filter(Boolean));
  const useAdmin = sheet?.mandatoryColumnsSet === true;
  const columns = merged.map((c) => {
    const mandatory = useAdmin ? adminMandatory.has(c.key) : !c.optional;
    return { key: c.key, label: c.label, optional: !mandatory, mandatory, custom: !!c.custom };
  });

  const savedOrder = (sheet?.templateAccountsColOrder || []).map(String).filter(Boolean);
  if (savedOrder.length > 0) {
    const rank = new Map(savedOrder.map((k, i) => [k, i]));
    columns.sort((a, b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  }

  return NextResponse.json({
    columns,
    colOrder: savedOrder,
    deletedCols: Array.from(deleted).sort(),
    mandatoryColumns: columns.filter((c) => c.mandatory).map((c) => c.key),
    excludedCols: sheet?.templateExcludedAccountsCols || [],
    presetKey,
    presetLabel,
    canEditMandatory: role === "admin" || role === "superadmin" || await enterpriseCanEditFormat(actor, projectId),
  });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; excludedCols?: string[]; colOrder?: string[]; customCols?: Array<{ label?: string }>; removeCustomCols?: string[]; deleteCols?: string[]; restoreCols?: string[]; mandatoryCols?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(String(body.actor || ""));
  if (!isStaff(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const isAdmin = role === "admin" || role === "superadmin" || await enterpriseCanEditFormat(String(body.actor || ""), String(body.projectId || ""));
  await connectDB();
  const slugCol = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";

  const set: Record<string, unknown> = {};
  if (Array.isArray(body.excludedCols)) {
    set.templateExcludedAccountsCols = Array.from(new Set(body.excludedCols.map((c) => String(c || "").trim()).filter(Boolean)));
  }
  if (Array.isArray(body.colOrder)) {
    set.templateAccountsColOrder = Array.from(new Set(body.colOrder.map((c) => String(c || "").trim()).filter(Boolean)));
  }
  if (Array.isArray(body.customCols)) {
    const existing = await AccountsSheet.findOne({ projectId }).select("templateCustomAccountsCols").lean<{ templateCustomAccountsCols?: Array<{ key: string; label: string }> }>();
    const byKey = new Map<string, { key: string; label: string }>();
    for (const cc of (existing?.templateCustomAccountsCols || [])) if (cc?.key) byKey.set(cc.key, { key: cc.key, label: String(cc.label || cc.key) });
    for (const cc of body.customCols) {
      const label = String(cc?.label || "").trim();
      if (!label) continue;
      const key = slugCol(label);
      if (key) byKey.set(key, { key, label });
    }
    set.templateCustomAccountsCols = Array.from(byKey.values());
  }

  if (Array.isArray(body.deleteCols) || Array.isArray(body.restoreCols)) {
    const drop = new Set((body.deleteCols || []).map((c) => String(c || "").trim()).filter(Boolean));
    const back = new Set((body.restoreCols || []).map((c) => String(c || "").trim()).filter(Boolean));
    const cur = await AccountsSheet.findOne({ projectId })
      .select("templateDeletedAccountsCols templateExcludedAccountsCols templateAccountsColOrder mandatoryColumns")
      .lean<{ templateDeletedAccountsCols?: string[]; templateExcludedAccountsCols?: string[]; templateAccountsColOrder?: string[]; mandatoryColumns?: string[] } | null>();

    const nextDeleted = new Set((cur?.templateDeletedAccountsCols || []).map(String).filter(Boolean));
    for (const k of drop) nextDeleted.add(k);
    for (const k of back) nextDeleted.delete(k);
    set.templateDeletedAccountsCols = Array.from(nextDeleted).sort();

    if (drop.size > 0) {
      set.templateExcludedAccountsCols = (cur?.templateExcludedAccountsCols || []).filter((k) => !drop.has(String(k)));
      set.templateAccountsColOrder = (cur?.templateAccountsColOrder || []).filter((k) => !drop.has(String(k)));
      set.mandatoryColumns = (cur?.mandatoryColumns || []).filter((k) => !drop.has(String(k)));
    }
  }

  if (Array.isArray(body.mandatoryCols) && isAdmin) {
    set.mandatoryColumns = Array.from(new Set(body.mandatoryCols.map((c) => String(c || "").trim()).filter(Boolean)));
    set.mandatoryColumnsSet = true;
  }

  if (Object.keys(set).length > 0) {
    await AccountsSheet.updateOne({ projectId }, { $set: set, $setOnInsert: { projectId, rows: [] } }, { upsert: true });
  }
  return NextResponse.json({ ok: true });
}
