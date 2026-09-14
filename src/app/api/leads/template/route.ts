import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { presetColumns } from "@/lib/client-column-presets";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";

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
  const preset = presetColumns(project?.clientName || "", "leads");
  const { presetKey, presetLabel } = preset;
  // Optional: caller-selected columns in a specific order (from the import modal), so
  // the downloaded template exactly matches what the user chose to import.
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
    XLSX.utils.book_append_sheet(wb, ws, "Leads");
    const isCsv = download === "csv";
    const bodyBuf = isCsv ? XLSX.write(wb, { type: "buffer", bookType: "csv" }) : XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(new Uint8Array(bodyBuf), {
      headers: {
        "Content-Type": isCsv ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="leads-template.${isCsv ? "csv" : "xlsx"}"`,
      },
    });
  }

  const sheet = await AccountsSheet.findOne({ projectId }).select("templateDeletedLeadsCols templateLeadsColOrder templateExcludedLeadsCols").lean<{ templateDeletedLeadsCols?: string[]; templateLeadsColOrder?: string[]; templateExcludedLeadsCols?: string[] }>();
  const leadCfg = await LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols mandatoryColumns mandatoryColumnsSet").lean<{ templateCustomLeadsCols?: Array<{ key: string; label: string }>; mandatoryColumns?: string[]; mandatoryColumnsSet?: boolean }>();

  const slugCol = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  const merged: Array<{ key: string; label: string; optional?: boolean; custom?: boolean }> = cols.map((c) => ({ key: c.key, label: c.label, optional: c.optional }));
  const present = new Set(merged.map((c) => c.key));
  for (const cc of (leadCfg?.templateCustomLeadsCols || [])) {
    const key = (cc?.key || slugCol(String(cc?.label || ""))).trim();
    if (key && cc?.label && !present.has(key)) { merged.push({ key, label: String(cc.label), optional: true, custom: true }); present.add(key); }
  }
  /**
   * Columns the client has removed never reach the list.
   *
   * Applied before the mandatory and order passes so nothing downstream has to remember
   * that a key might refer to a column that is no longer part of the format.
   */
  const deleted = new Set((sheet?.templateDeletedLeadsCols || []).map(String).filter(Boolean));
  const kept = merged.filter((c) => !deleted.has(c.key));
  merged.length = 0;
  merged.push(...kept);

  const adminMandatory = new Set((leadCfg?.mandatoryColumns || []).map(String).filter(Boolean));
  /**
   * An empty list means "nothing is mandatory" ONLY once somebody has said so.
   *
   * Inferring it from the list being empty made "every column optional" impossible to
   * save: it read back as "never configured" and the preset's own required columns came
   * straight back. The flag is what separates a decision from an absence.
   */
  const useAdmin = leadCfg?.mandatoryColumnsSet === true;
  const columns = merged.map((c) => {
    const mandatory = useAdmin ? adminMandatory.has(c.key) : !c.optional;
    // `custom` travels with the column because only a column somebody ADDED can be
    // removed; a preset one would simply be regenerated on the next read.
    return { key: c.key, label: c.label, optional: !mandatory, mandatory, custom: !!c.custom };
  });

  /**
   * Put the columns back in the order the user arranged them.
   *
   * A ranking, not a replacement: anything the saved order does not name keeps its preset
   * position after the ranked ones, so a column added to a preset later appears at the end
   * rather than vanishing because an older saved order predates it.
   */
  const savedOrder = (sheet?.templateLeadsColOrder || []).map(String).filter(Boolean);
  if (savedOrder.length > 0) {
    const rank = new Map(savedOrder.map((k, i) => [k, i]));
    columns.sort((a, b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  }

  return NextResponse.json({
    columns,
    colOrder: savedOrder,
    deletedCols: Array.from(deleted).sort(),
    mandatoryColumns: columns.filter((c) => c.mandatory).map((c) => c.key),
    excludedCols: sheet?.templateExcludedLeadsCols || [],
    presetKey,
    presetLabel,
    canEditMandatory: role === "admin" || role === "superadmin",
  });
}

// Mandatory columns are now fixed by the client's preset format (non-optional
// columns), so there is nothing to save — this endpoint just echoes them back.
export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; excludedCols?: string[]; colOrder?: string[]; customCols?: Array<{ label?: string }>; removeCustomCols?: string[]; deleteCols?: string[]; restoreCols?: string[]; mandatoryCols?: string[] };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const projectId = String(body.projectId || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  const role = await actorRole(String(body.actor || ""));
  if (!isStaff(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const isAdmin = role === "admin" || role === "superadmin";
  await connectDB();
  const slugCol = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";

  if (Array.isArray(body.excludedCols)) {
    const excluded = Array.from(new Set(body.excludedCols.map((c) => String(c || "").trim()).filter(Boolean)));
    await AccountsSheet.updateOne(
      { projectId },
      { $set: { templateExcludedLeadsCols: excluded }, $setOnInsert: { projectId, rows: [] } },
      { upsert: true },
    );
  }

  // The order the columns were arranged into — saved for the same reason the ticks are:
  // it is a decision the user made, and it survives nowhere else. Kept alongside the
  // leads exclusions on AccountsSheet, which is already where that pair lives.
  if (Array.isArray(body.colOrder)) {
    const colOrder = Array.from(new Set(body.colOrder.map((c) => String(c || "").trim()).filter(Boolean)));
    await AccountsSheet.updateOne(
      { projectId },
      { $set: { templateLeadsColOrder: colOrder }, $setOnInsert: { projectId, rows: [] } },
      { upsert: true },
    );
  }

  const leadSet: Record<string, unknown> = {};
  if (Array.isArray(body.customCols)) {
    const existing = await LeadsSheet.findOne({ projectId }).select("templateCustomLeadsCols").lean<{ templateCustomLeadsCols?: Array<{ key: string; label: string }> }>();
    const byKey = new Map<string, { key: string; label: string }>();
    for (const cc of (existing?.templateCustomLeadsCols || [])) if (cc?.key) byKey.set(cc.key, { key: cc.key, label: String(cc.label || cc.key) });
    for (const cc of body.customCols) {
      const label = String(cc?.label || "").trim();
      if (!label) continue;
      const key = slugCol(label);
      if (key) byKey.set(key, { key, label });
    }
    leadSet.templateCustomLeadsCols = Array.from(byKey.values());
  }

  /**
   * Remove a column from the format, or put one back. See the accounts route for why a
   * removal is recorded rather than applied to the preset.
   *
   * The leads format is split across two collections — its custom columns and mandatory
   * list sit on LeadsSheet while its removals, exclusions and order sit on AccountsSheet
   * beside the accounts ones — so the write has to touch both.
   */
  if (Array.isArray(body.deleteCols) || Array.isArray(body.restoreCols)) {
    const drop = new Set((body.deleteCols || []).map((c) => String(c || "").trim()).filter(Boolean));
    const back = new Set((body.restoreCols || []).map((c) => String(c || "").trim()).filter(Boolean));

    const curAcc = await AccountsSheet.findOne({ projectId })
      .select("templateDeletedLeadsCols templateExcludedLeadsCols templateLeadsColOrder")
      .lean<{ templateDeletedLeadsCols?: string[]; templateExcludedLeadsCols?: string[]; templateLeadsColOrder?: string[] } | null>();

    const nextDeleted = new Set((curAcc?.templateDeletedLeadsCols || []).map(String).filter(Boolean));
    for (const k of drop) nextDeleted.add(k);
    for (const k of back) nextDeleted.delete(k);

    const accSet: Record<string, unknown> = { templateDeletedLeadsCols: Array.from(nextDeleted).sort() };
    if (drop.size > 0) {
      accSet.templateExcludedLeadsCols = (curAcc?.templateExcludedLeadsCols || []).filter((k) => !drop.has(String(k)));
      accSet.templateLeadsColOrder = (curAcc?.templateLeadsColOrder || []).filter((k) => !drop.has(String(k)));
    }
    await AccountsSheet.updateOne({ projectId }, { $set: accSet, $setOnInsert: { projectId, rows: [] } }, { upsert: true });

    if (drop.size > 0) {
      const curLead = await LeadsSheet.findOne({ projectId }).select("mandatoryColumns")
        .lean<{ mandatoryColumns?: string[] } | null>();
      leadSet.mandatoryColumns = (curLead?.mandatoryColumns || []).filter((k) => !drop.has(String(k)));
    }
  }

  if (Array.isArray(body.mandatoryCols) && isAdmin) {
    leadSet.mandatoryColumns = Array.from(new Set(body.mandatoryCols.map((c) => String(c || "").trim()).filter(Boolean)));
    leadSet.mandatoryColumnsSet = true;
  }
  if (Object.keys(leadSet).length > 0) {
    await LeadsSheet.updateOne({ projectId }, { $set: leadSet, $setOnInsert: { projectId, rows: [] } }, { upsert: true });
  }

  return NextResponse.json({ ok: true });
}
