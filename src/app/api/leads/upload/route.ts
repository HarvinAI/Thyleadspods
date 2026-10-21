import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import * as XLSX from "xlsx";
import { applyHeaderMapping } from "@/lib/column-match";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountsSheet from "@/lib/models/accounts-sheet";
import UploadBatch from "@/lib/models/upload-batch";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { defaultLeadColumns, mergeWithDefaults, type LeadColumn } from "@/lib/leads-columns";
import { resolveLeadColumnHeaders, rowsFromTabular, leadRowIdentity } from "@/lib/leads-sync";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function POST(req: NextRequest) {
  let formData: FormData;
  try { formData = await req.formData(); }
  catch { return NextResponse.json({ error: "expected multipart/form-data" }, { status: 400 }); }

  const actor = String(formData.get("actor") || "");
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const projectId = String(formData.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  const verifyUploaded = String(formData.get("verifyUploaded") || "") === "true";

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }

  const file = formData.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "file field required (.xlsx or .csv)" }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  let workbook: XLSX.WorkBook;
  try { workbook = XLSX.read(buf, { type: "buffer" }); }
  catch (e) {
    return NextResponse.json({ error: `failed to parse file: ${e instanceof Error ? e.message : "unknown"}` }, { status: 400 });
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return NextResponse.json({ error: "no sheets in file" }, { status: 400 });
  const sheet = workbook.Sheets[sheetName];
  let headerMapping: Record<string, string> = {};
  try { const m = JSON.parse(String(formData.get("mappingJson") || "{}")); if (m && typeof m === "object") headerMapping = m as Record<string, string>; } catch {  }
  const rawRows = applyHeaderMapping(XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }), headerMapping);

  if (rawRows.length === 0) {
    return NextResponse.json({ error: "no rows in file" }, { status: 400 });
  }

  const headers = Object.keys(rawRows[0] || {});
  const slugLeadKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  const normLabel = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\boptional\b/g, "").trim();

  const existing = await LeadsSheet.findOne({ projectId }).select("columns rows mandatoryColumns mandatoryColumnsSet rejectedRows").lean<{ columns?: LeadColumn[]; rows?: { id: string; extras: Record<string, string> }[]; mandatoryColumns?: string[]; mandatoryColumnsSet?: boolean; rejectedRows?: Array<{ name?: string; missing?: string[]; extras?: Record<string, string> }> }>();

  let presetCols: Array<{ label?: string; type?: string; optional?: boolean }> | null = null;
  try { const raw = JSON.parse(String(formData.get("columnsJson") || "")); if (Array.isArray(raw) && raw.length) presetCols = raw; } catch {  }

  let resolved: LeadColumn[];
  let mandatoryKeys: string[];
  if (presetCols) {
    const headerByNorm = new Map<string, string>();
    for (const h of headers) { const n = normLabel(h); if (n && !headerByNorm.has(n)) headerByNorm.set(n, h); }
    const usedKeys = new Set<string>();
    resolved = presetCols.filter((c) => c.label).map((c) => {
      let key = slugLeadKey(String(c.label)); while (usedKeys.has(key)) key = `${key}_x`; usedKeys.add(key);
      const sh = headerByNorm.get(normLabel(String(c.label))) || "";
      return { key, label: String(c.label), type: (c.type === "url" ? "url" : "text"), needles: [normLabel(String(c.label))], system: true, sourceHeader: sh } as LeadColumn;
    });
    const covered = new Set(resolved.map((c) => (c as { sourceHeader?: string }).sourceHeader).filter(Boolean));
    for (const h of headers) {
      if (!h || covered.has(h)) continue;
      let key = slugLeadKey(h); while (usedKeys.has(key)) key = `${key}_x`; usedKeys.add(key);
      resolved.push({ key, label: h, type: "text", needles: [normLabel(h)], custom: true, system: false, sourceHeader: h } as LeadColumn);
    }
    mandatoryKeys = existing?.mandatoryColumnsSet === true
      ? (existing.mandatoryColumns || []).map(String).filter(Boolean)
      : presetCols.filter((c) => c.label && c.optional !== true).map((c) => slugLeadKey(String(c.label)));
  } else {
    mandatoryKeys = (existing?.mandatoryColumns || []).map(String).filter(Boolean);
    const baseCols: LeadColumn[] = (existing?.columns && existing.columns.length > 0)
      ? mergeWithDefaults(existing.columns)
      : defaultLeadColumns();
    resolved = resolveLeadColumnHeaders(headers, baseCols);
    const mappedLeadHeaders = new Set<string>();
    for (const c of resolved) { const sh = (c as { sourceHeader?: string }).sourceHeader; if (sh) mappedLeadHeaders.add(sh); }
    const usedLeadKeys = new Set<string>(resolved.map((c) => c.key));
    for (const h of headers) {
      if (!h || mappedLeadHeaders.has(h)) continue;
      let key = slugLeadKey(h);
      while (usedLeadKeys.has(key)) key = `${key}_x`;
      usedLeadKeys.add(key);
      resolved.push({ key, label: h, type: "text", needles: [h.toLowerCase()], custom: true, system: false, sourceHeader: h } as LeadColumn);
    }
  }

  const allParsed = rowsFromTabular(rawRows, resolved);
  const mappedKeys = new Set(resolved.filter((c) => (c as { sourceHeader?: string }).sourceHeader).map((c) => c.key));
  const enforceKeys = mandatoryKeys.filter((k) => mappedKeys.has(k));
  const leadLabelByKey = new Map(resolved.map((c) => [c.key, c.label]));
  let rejectedMandatory = 0;
  const rejectedSample: Array<{ name: string; missing: string[] }> = [];
  const leadDisplayName = (extras: Record<string, string>): string =>
    String(extras?.["full_name"] || `${extras?.["first_name"] || ""} ${extras?.["last_name"] || ""}`.trim() || extras?.["email"] || "Lead");
  const rejectedByIdentity = new Map<string, { name: string; missing: string[]; extras: Record<string, string> }>();
  const parsed = enforceKeys.length === 0 ? allParsed : allParsed.filter((r) => {
    const missing = enforceKeys.filter((k) => !String(r.extras?.[k] ?? "").trim());
    if (missing.length === 0) return true;
    rejectedMandatory++;
    const nm = leadDisplayName(r.extras || {});
    const miss = missing.map((k) => leadLabelByKey.get(k) || k);
    const ident = leadRowIdentity(r.extras || {});
    if (ident) rejectedByIdentity.set(ident, { name: nm, missing: miss, extras: r.extras || {} });
    if (rejectedSample.length < 20) rejectedSample.push({ name: nm, missing: miss });
    return false;
  });

  const now = new Date();
  const mergedLeadsMap = new Map<string, { extras: Record<string, string>; importedAt: Date | null }>();
  const identsBefore = new Set<string>();
  for (const r of existing?.rows || []) {
    const ik = leadRowIdentity(r.extras || {});
    if (ik) identsBefore.add(ik);
  }
  for (const r of existing?.rows || []) {
    const k = leadRowIdentity(r.extras || {});
    if (k) mergedLeadsMap.set(k, { extras: r.extras || {}, importedAt: (r as { importedAt?: Date | null }).importedAt || null });
  }
  for (const r of parsed) {
    const k = leadRowIdentity(r.extras || {});
    if (k) mergedLeadsMap.set(k, { extras: r.extras, importedAt: mergedLeadsMap.get(k)?.importedAt || now });
  }
  let mergedLeadValues = Array.from(mergedLeadsMap.values());
  if (enforceKeys.length > 0) {
    const kept: Array<{ extras: Record<string, string>; importedAt: Date | null }> = [];
    for (const r of mergedLeadValues) {
      const missing = enforceKeys.filter((k) => !String(r.extras?.[k] ?? "").trim());
      if (missing.length === 0) { kept.push(r); continue; }
      const ident = leadRowIdentity(r.extras || {});
      if (ident && !rejectedByIdentity.has(ident)) {
        rejectedByIdentity.set(ident, { name: leadDisplayName(r.extras || {}), missing: missing.map((k) => leadLabelByKey.get(k) || k), extras: r.extras || {} });
      }
    }
    mergedLeadValues = kept;
  }
  const mergedLeadRows = mergedLeadValues.map((r, i) => ({ id: `r${i + 1}`, extras: r.extras, importedAt: r.importedAt }));

  const keptIdentities = new Set(mergedLeadRows.map((r) => leadRowIdentity(r.extras || {})).filter(Boolean));
  const rejectedMerged = new Map<string, { name: string; missing: string[]; extras: Record<string, string> }>();
  for (const r of existing?.rejectedRows || []) {
    const ident = leadRowIdentity(r.extras || {});
    if (ident && !keptIdentities.has(ident)) {
      rejectedMerged.set(ident, { name: r.name || leadDisplayName(r.extras || {}), missing: Array.isArray(r.missing) ? r.missing : [], extras: r.extras || {} });
    }
  }
  for (const [ident, r] of rejectedByIdentity) {
    if (!keptIdentities.has(ident)) rejectedMerged.set(ident, r);
  }
  const rejectedRows = Array.from(rejectedMerged.values());

  await LeadsSheet.updateOne(
    { projectId },
    {
      $set: {
        projectId,
        rows: mergedLeadRows,
        rejectedRows,
        totals: { uploaded: mergedLeadRows.length },
        columns: resolved,
        source: "upload",
        originalFileName: (file as File).name || "leads.xlsx",
        uploadedBy: actor.toLowerCase(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
  const reuploadedLeads = Array.from(new Set(parsed.map((r) => leadRowIdentity(r.extras)).filter(Boolean)));
  if (reuploadedLeads.length) await LeadsSheet.updateOne({ projectId }, { $pull: { removedLeadIdentities: { $in: reuploadedLeads } } }).catch(() => undefined);

  let verifiedCount = 0;
  if (verifyUploaded && parsed.length > 0) {
    const parsedKeys = new Set(parsed.map((r) => leadRowIdentity(r.extras)).filter(Boolean));
    const uploadedRowIds = mergedLeadRows
      .filter((r) => { const k = leadRowIdentity(r.extras); return k && parsedKeys.has(k); })
      .map((r) => r.id);
    if (uploadedRowIds.length > 0) {
      const asheet = await AccountsSheet.findOne({ projectId }).select("verifiedLeadRowIds leadStages").lean<{ verifiedLeadRowIds?: string[]; leadStages?: Record<string, string> }>();
      const set = new Set((asheet?.verifiedLeadRowIds || []).map(String).filter(Boolean));
      const stages: Record<string, string> = { ...(asheet?.leadStages || {}) };
      for (const id of uploadedRowIds) { set.add(id); stages[id] = "final"; }
      await AccountsSheet.updateOne(
        { projectId },
        { $set: { verifiedLeadRowIds: Array.from(set), leadStages: stages }, $setOnInsert: { projectId, rows: [] } },
        { upsert: true },
      );
      verifiedCount = uploadedRowIds.length;
      try { await buildAccountLeadLinks(projectId); } catch {  }
    }
  }

  const batchIdents = Array.from(new Set(parsed.map((r) => leadRowIdentity(r.extras || {})).filter((k) => k && keptIdentities.has(k))));
  const batchId = `upl_${randomUUID()}`;
  await UploadBatch.create({
    batchId,
    projectId,
    kind: "leads",
    fileName: (file as File).name || "leads.xlsx",
    uploadedBy: actor.toLowerCase(),
    rowsInFile: rawRows.length,
    added: batchIdents.filter((k) => !identsBefore.has(k)).length,
    updated: batchIdents.filter((k) => identsBefore.has(k)).length,
    headers,
    identities: batchIdents,
  }).catch(() => undefined);

  return NextResponse.json({
    ok: true,
    batchId,
    uploaded: batchIdents.length,
    rowsInFile: rawRows.length,
    duplicatesInFile: Math.max(0, parsed.length - batchIdents.length),
    added: batchIdents.filter((k) => !identsBefore.has(k)).length,
    updated: batchIdents.filter((k) => identsBefore.has(k)).length,
    verifiedCount,
    rejectedMandatory,
    rejectedSample,
    mandatoryColumns: mandatoryKeys.map((k) => leadLabelByKey.get(k) || k),
    projectId,
    clientName: project.clientName || "",
    detected: { allHeaders: headers, columns: resolved.filter((c) => c.sourceHeader).map((c) => ({ key: c.key, sourceHeader: c.sourceHeader })) },
  });
}
