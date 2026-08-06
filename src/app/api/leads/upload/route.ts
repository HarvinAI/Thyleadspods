import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountsSheet from "@/lib/models/accounts-sheet";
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
  // When importing from the Verified Database, the uploaded leads should land
  // straight in the Verified DB (verified + Final stage) instead of only the
  // master list — otherwise they upload but never show in that view.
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
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

  if (rawRows.length === 0) {
    return NextResponse.json({ error: "no rows in file" }, { status: 400 });
  }

  const headers = Object.keys(rawRows[0] || {});

  const existing = await LeadsSheet.findOne({ projectId }).select("columns rows mandatoryColumns").lean<{ columns?: LeadColumn[]; rows?: { id: string; extras: Record<string, string> }[]; mandatoryColumns?: string[] }>();
  const mandatoryKeys = (existing?.mandatoryColumns || []).map(String).filter(Boolean);
  const baseCols: LeadColumn[] = (existing?.columns && existing.columns.length > 0)
    ? mergeWithDefaults(existing.columns)
    : defaultLeadColumns();
  const resolved = resolveLeadColumnHeaders(headers, baseCols);

  const mappedLeadHeaders = new Set<string>();
  for (const c of resolved) { const sh = (c as { sourceHeader?: string }).sourceHeader; if (sh) mappedLeadHeaders.add(sh); }
  const usedLeadKeys = new Set<string>(resolved.map((c) => c.key));
  const slugLeadKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  for (const h of headers) {
    if (!h || mappedLeadHeaders.has(h)) continue;
    let key = slugLeadKey(h);
    while (usedLeadKeys.has(key)) key = `${key}_x`;
    usedLeadKeys.add(key);
    resolved.push({ key, label: h, type: "text", needles: [h.toLowerCase()], custom: true, system: false, sourceHeader: h } as LeadColumn);
  }

  const allParsed = rowsFromTabular(rawRows, resolved);
  // Reject leads missing any admin-defined mandatory column; keep the rest.
  const leadLabelByKey = new Map(resolved.map((c) => [c.key, c.label]));
  let rejectedMandatory = 0;
  const rejectedSample: Array<{ name: string; missing: string[] }> = [];
  const parsed = mandatoryKeys.length === 0 ? allParsed : allParsed.filter((r) => {
    const missing = mandatoryKeys.filter((k) => !String(r.extras?.[k] ?? "").trim());
    if (missing.length === 0) return true;
    rejectedMandatory++;
    if (rejectedSample.length < 20) {
      const nm = String(r.extras?.["full_name"] || `${r.extras?.["first_name"] || ""} ${r.extras?.["last_name"] || ""}`.trim() || r.extras?.["email"] || "Lead");
      rejectedSample.push({ name: nm, missing: missing.map((k) => leadLabelByKey.get(k) || k) });
    }
    return false;
  });

  const mergedLeadsMap = new Map<string, { extras: Record<string, string> }>();
  for (const r of existing?.rows || []) {
    const k = leadRowIdentity(r.extras || {});
    if (k) mergedLeadsMap.set(k, { extras: r.extras || {} });
  }
  for (const r of parsed) {
    const k = leadRowIdentity(r.extras || {});
    if (k) mergedLeadsMap.set(k, { extras: r.extras });
  }
  const mergedLeadRows = Array.from(mergedLeadsMap.values()).map((r, i) => ({ id: `r${i + 1}`, extras: r.extras }));

  await LeadsSheet.updateOne(
    { projectId },
    {
      $set: {
        projectId,
        rows: mergedLeadRows,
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

  let verifiedCount = 0;
  if (verifyUploaded && parsed.length > 0) {
    // Row ids of the just-imported leads (matched by their stable identity key).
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
      // Rebuild links now so the imported leads appear as verified immediately
      // (the derivation re-reads verifiedLeadRowIds + leadStages).
      try { await buildAccountLeadLinks(projectId); } catch { /* best-effort — background list load will rebuild */ }
    }
  }

  return NextResponse.json({
    ok: true,
    uploaded: parsed.length,
    verifiedCount,
    rejectedMandatory,
    rejectedSample,
    mandatoryColumns: mandatoryKeys.map((k) => leadLabelByKey.get(k) || k),
    projectId,
    clientName: project.clientName || "",
    detected: { allHeaders: headers, columns: resolved.filter((c) => c.sourceHeader).map((c) => ({ key: c.key, sourceHeader: c.sourceHeader })) },
  });
}
