import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import * as XLSX from "xlsx";
import { canActOnProject } from "@/lib/meeting-scope";
import { applyHeaderMapping } from "@/lib/column-match";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import AccountsSheet from "@/lib/models/accounts-sheet";
import UploadBatch from "@/lib/models/upload-batch";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { normalizeDomain, rootKeyFor, accountKeyFor } from "@/lib/accounts-domain";
import { migrateLegacyGlobalSheet } from "@/lib/accounts-migrate";
import { recordDailySnapshot } from "@/lib/accounts-sync";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { CATALOG_COLUMNS, type AccountColumn } from "@/lib/accounts-columns";
import { buildRawExtras, extractExtras, resolveColumnHeaders } from "@/lib/accounts-extract";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const DOMAIN_NEEDLES = ["domain", "website", "url", "site"];
const COMPANY_NEEDLES = ["company", "account", "organization", "organisation", "brand", "client"];
const COMPANY_NAME_ONLY_NEEDLES = ["name"];

function detectColumn(headers: string[], needles: string[]): string | null {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const needle of needles) {
    const idx = lower.indexOf(needle);
    if (idx >= 0) return headers[idx];
  }
  for (const needle of needles) {
    const idx = lower.findIndex((h) => h.includes(needle));
    if (idx >= 0) return headers[idx];
  }
  return null;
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

  await connectDB();
  const project = await Project.findOne({ id: projectId }).select("id clientName").lean<{ id: string; clientName?: string }>();
  if (!project) {
    return NextResponse.json({ error: "project not found" }, { status: 404 });
  }
  if (!(await canActOnProject(actor, role, projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
  const domainCol = detectColumn(headers, DOMAIN_NEEDLES);
  if (!domainCol) {
    return NextResponse.json(
      {
        error: "Could not find a Domain column in the sheet.",
        detectedHeaders: headers,
        hint: "Rename one of your columns to 'Domain' (or include words like website/url/site).",
      },
      { status: 400 },
    );
  }
  const companyCol = detectColumn(headers, COMPANY_NEEDLES) || detectColumn(headers, COMPANY_NAME_ONLY_NEEDLES);

  await migrateLegacyGlobalSheet();
  type ParsedAcctRow = { domain: string; company: string; dnc: boolean; rootKey: string; extras: Record<string, string>; rawExtras: Record<string, string> };
  const existingConfig = await AccountsSheet.findOne({ projectId }).select("columns rows mandatoryColumns mandatoryColumnsSet rejectedRows manualDnc").lean<{ columns?: AccountColumn[]; rows?: ParsedAcctRow[]; mandatoryColumns?: string[]; mandatoryColumnsSet?: boolean; rejectedRows?: Array<{ company?: string; domain: string; missing?: string[]; extras?: Record<string, string> }>; manualDnc?: string[] }>();
  const slugKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  const normLabel = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\boptional\b/g, "").trim();

  let presetCols: Array<{ label?: string; type?: string; optional?: boolean }> | null = null;
  try { const raw = JSON.parse(String(formData.get("columnsJson") || "")); if (Array.isArray(raw) && raw.length) presetCols = raw; } catch {  }

  let mandatoryKeys: string[];
  let resolvedCols: Array<AccountColumn & { sourceHeader: string }>;
  const autoAttached: AccountColumn[] = [];
  if (presetCols) {
    const headerByNorm = new Map<string, string>();
    for (const h of headers) { const n = normLabel(h); if (n && !headerByNorm.has(n)) headerByNorm.set(n, h); }
    const usedKeys = new Set<string>();
    resolvedCols = presetCols.filter((c) => c.label).map((c) => {
      let key = slugKey(String(c.label)); while (usedKeys.has(key)) key = `${key}_x`; usedKeys.add(key);
      const sh = headerByNorm.get(normLabel(String(c.label))) || "";
      return { key, label: String(c.label), type: (c.type === "url" ? "url" : "text"), needles: [normLabel(String(c.label))], system: true, sourceHeader: sh } as AccountColumn & { sourceHeader: string };
    });
    const covered = new Set(resolvedCols.map((c) => c.sourceHeader).filter(Boolean));
    for (const h of headers) {
      if (!h || covered.has(h) || h === domainCol || h === companyCol) continue;
      let key = slugKey(h); while (usedKeys.has(key)) key = `${key}_x`; usedKeys.add(key);
      resolvedCols.push({ key, label: h, type: "text", needles: [normLabel(h)], custom: true, system: false, sourceHeader: h } as AccountColumn & { sourceHeader: string });
    }
    mandatoryKeys = existingConfig?.mandatoryColumnsSet === true
      ? (existingConfig.mandatoryColumns || []).map(String).filter(Boolean)
      : presetCols.filter((c) => c.label && c.optional !== true).map((c) => slugKey(String(c.label)));
  } else {
    mandatoryKeys = (existingConfig?.mandatoryColumns || []).map(String).filter(Boolean);
    const existingUserCols = (existingConfig?.columns || []).filter((c) => !c.system);
    const existingKeys = new Set(existingUserCols.map((c) => c.key));
    for (const cat of CATALOG_COLUMNS) {
      if (existingKeys.has(cat.key)) continue;
      if (detectColumn(headers, cat.needles || [])) autoAttached.push({ ...cat });
    }
    const userCols = [...existingUserCols, ...autoAttached];
    resolvedCols = resolveColumnHeaders(userCols, headers);
    const mappedHeaders = new Set<string>([domainCol, companyCol].filter(Boolean) as string[]);
    for (const c of resolvedCols) if (c.sourceHeader) mappedHeaders.add(c.sourceHeader);
    const usedKeys = new Set<string>(resolvedCols.map((c) => c.key));
    for (const h of headers) {
      if (!h || mappedHeaders.has(h)) continue;
      let key = slugKey(h);
      while (usedKeys.has(key)) key = `${key}_x`;
      usedKeys.add(key);
      resolvedCols.push({ key, label: h, type: "text", needles: [h.toLowerCase()], custom: true, system: false, sourceHeader: h });
    }
  }

  const parsed: { domain: string; company: string; dnc: boolean; rootKey: string; extras: Record<string, string>; rawExtras: Record<string, string> }[] = [];
  let skippedNoDomain = 0;
  const byDomain = new Map<string, { domain: string; company: string; dnc: boolean; rootKey: string; extras: Record<string, string>; rawExtras: Record<string, string> }>();
  let duplicateInFile = 0;
  const duplicateSample: Array<{ company: string; domain: string }> = [];
  let rejectedMandatory = 0;
  const rejectedSample: Array<{ company: string; domain: string; missing: string[] }> = [];
  const rejectedByDomain = new Map<string, { company: string; domain: string; missing: string[]; extras: Record<string, string> }>();
  const labelByKey = new Map(resolvedCols.map((c) => [c.key, c.label]));
  const mappedKeys = new Set<string>(resolvedCols.filter((c) => c.sourceHeader).map((c) => c.key));
  if (domainCol) mappedKeys.add("domain");
  if (companyCol) mappedKeys.add("company");
  const enforceKeys = mandatoryKeys.filter((k) => mappedKeys.has(k));

  for (const r of rawRows) {
    const rawDomain = String(r[domainCol] ?? "").trim();
    const domain = normalizeDomain(rawDomain);
    if (!domain) {
      skippedNoDomain++;
      const company = companyCol ? String(r[companyCol] ?? "").trim() : "";
      const label = company || `Row ${skippedNoDomain}`;
      const key = `nodomain:${(company || String(skippedNoDomain)).toLowerCase()}`;
      rejectedByDomain.set(key, { company: label, domain: "", missing: [domainCol || "Domain"], extras: extractExtras(r, resolvedCols) });
      if (rejectedSample.length < 20) rejectedSample.push({ company: label, domain: "", missing: [domainCol || "Domain"] });
      continue;
    }

    const company = companyCol ? String(r[companyCol] ?? "").trim() : "";
    const extras = extractExtras(r, resolvedCols);
    const rawExtras = buildRawExtras(r, headers);

    const already = byDomain.get(domain);
    if (already) {
      duplicateInFile++;
      if (duplicateSample.length < 20) duplicateSample.push({ company: company || already.company || domain, domain });
      if (!already.company && company) already.company = company;
      for (const [k, v] of Object.entries(extras)) if (v && !already.extras[k]) already.extras[k] = v;
      for (const [k, v] of Object.entries(rawExtras)) if (v && !already.rawExtras[k]) already.rawExtras[k] = v;
      continue;
    }
    byDomain.set(domain, { domain, company, dnc: false, rootKey: rootKeyFor(domain), extras, rawExtras });
  }

  for (const row of byDomain.values()) {
    const { domain, company, extras } = row;

    if (enforceKeys.length > 0) {
      const valueFor = (k: string): string => k === "domain" ? domain : k === "company" ? company : String(extras[k] ?? "").trim();
      const missing = enforceKeys.filter((k) => !valueFor(k));
      if (missing.length > 0) {
        rejectedMandatory++;
        const miss = missing.map((k) => labelByKey.get(k) || k);
        rejectedByDomain.set(domain, { company: company || domain, domain, missing: miss, extras });
        if (rejectedSample.length < 20) rejectedSample.push({ company: company || domain, domain, missing: miss });
        continue;
      }
    }

    parsed.push(row);
  }

  const uniqueDomains = new Set(parsed.map((r) => r.rootKey)).size;

  const updatedColumns = resolvedCols.length > 0 ? resolvedCols : undefined;
  if (autoAttached.length > 0 && updatedColumns) {
    for (const c of updatedColumns) {
      const wasAuto = autoAttached.find((a) => a.key === c.key);
      if (wasAuto) c.system = false;
    }
  }

  const mergedMap = new Map<string, ParsedAcctRow>();
  for (const r of existingConfig?.rows || []) {
    const key = accountKeyFor(r.domain, r.company);
    if (key) mergedMap.set(key, r);
  }
  const keysBefore = new Set(mergedMap.keys());
  const addedKeys: string[] = [];
  const updatedBefore: Array<{ key: string; row: ParsedAcctRow }> = [];
  let alreadyExisted = 0;
  let newlyAdded = 0;
  for (const r of parsed) {
    const key = accountKeyFor(r.domain, r.company);
    if (!key) continue;
    const prior = mergedMap.get(key);
    if (prior && keysBefore.has(key)) {
      alreadyExisted++;
      updatedBefore.push({ key, row: prior });
      mergedMap.set(key, {
        ...prior,
        company: r.company || prior.company || "",
        rootKey: r.rootKey || prior.rootKey,
        extras: { ...(prior.extras || {}), ...Object.fromEntries(Object.entries(r.extras || {}).filter(([, v]) => String(v ?? "").trim())) },
        rawExtras: { ...(prior.rawExtras || {}), ...Object.fromEntries(Object.entries(r.rawExtras || {}).filter(([, v]) => String(v ?? "").trim())) },
      });
      continue;
    }
    newlyAdded++;
    addedKeys.push(key);
    mergedMap.set(key, r);
  }
  let mergedRows = Array.from(mergedMap.values());
  if (enforceKeys.length > 0) {
    const seenReject = new Set(rejectedSample.map((r) => r.domain));
    const kept: ParsedAcctRow[] = [];
    for (const r of mergedRows) {
      const valueFor = (k: string): string => k === "domain" ? r.domain : k === "company" ? (r.company || "") : String(r.extras?.[k] ?? "").trim();
      const missing = enforceKeys.filter((k) => !valueFor(k));
      if (missing.length > 0) {
        const miss = missing.map((k) => labelByKey.get(k) || k);
        rejectedByDomain.set(r.domain, { company: r.company || r.domain, domain: r.domain, missing: miss, extras: r.extras || {} });
        if (!seenReject.has(r.domain)) {
          rejectedMandatory++;
          seenReject.add(r.domain);
          if (rejectedSample.length < 50) rejectedSample.push({ company: r.company || r.domain, domain: r.domain, missing: miss });
        }
        continue;
      }
      kept.push(r);
    }
    mergedRows = kept;
  }
  const dncSet = new Set((existingConfig?.manualDnc || []).map((d) => normalizeDomain(String(d))).filter(Boolean));
  const dncRoots = new Set(Array.from(dncSet).map(rootKeyFor).filter(Boolean));
  const dncMatchedRows = parsed.filter((r) => dncSet.has(r.domain) || dncRoots.has(rootKeyFor(r.domain)));
  const dncMatched = dncMatchedRows.length;
  const dncSample = dncMatchedRows.slice(0, 20).map((r) => ({ company: r.company || r.domain, domain: r.domain }));

  const mergedDomainsList = Array.from(new Set(mergedRows.map((r) => r.rootKey)));
  const mergedUniqueDomains = mergedDomainsList.length;

  const keptDomains = new Set(mergedRows.map((r) => r.domain));
  const rejectedKey = (r: { company?: string; domain?: string }) =>
    (r.domain || "").trim() || (r.company ? `nodomain:${r.company.toLowerCase()}` : "");
  const rejectedMerged = new Map<string, { company: string; domain: string; missing: string[]; extras: Record<string, string> }>();
  for (const r of existingConfig?.rejectedRows || []) {
    const key = rejectedKey(r || {});
    if (!key) continue;
    if (r.domain && keptDomains.has(r.domain)) continue;
    rejectedMerged.set(key, { company: r.company || r.domain || "", domain: r.domain || "", missing: Array.isArray(r.missing) ? r.missing : [], extras: r.extras || {} });
  }
  for (const [key, r] of rejectedByDomain) {
    if (r.domain && keptDomains.has(r.domain)) continue;
    rejectedMerged.set(key, r);
  }
  const rejectedRows = Array.from(rejectedMerged.values());

  const $set: Record<string, unknown> = {
    projectId,
    rows: mergedRows,
    rejectedRows,
    totals: {
      uploaded: mergedRows.length,
      dnc: 0,
      net: mergedRows.length,
      uniqueDomains: mergedUniqueDomains,
    },
    originalFileName: (file as File).name || "accounts.xlsx",
    uploadedBy: actor.toLowerCase(),
    source: "upload",
    uploadedHeaders: headers,
    updatedAt: new Date(),
  };
  if (updatedColumns) $set.columns = updatedColumns;

  await AccountsSheet.updateOne(
    { projectId },
    { $set },
    { upsert: true },
  );
  const reuploaded = Array.from(new Set(parsed.flatMap((r) => [r.domain, String(r.domain || "").toLowerCase()]).filter(Boolean)));
  if (reuploaded.length) await AccountsSheet.updateOne({ projectId }, { $pull: { removedDomains: { $in: reuploaded } } }).catch(() => undefined);

  await recordDailySnapshot(projectId, {
    totalRows: mergedRows.length,
    uniqueDomains: mergedUniqueDomains,
    allDomains: mergedDomainsList,
    allRows: mergedRows.map((r) => r.domain),
  });

  const batchId = `upl_${randomUUID()}`;
  await UploadBatch.create({
    batchId,
    projectId,
    kind: "accounts",
    fileName: (file as File).name || "accounts.xlsx",
    uploadedBy: actor.toLowerCase(),
    rowsInFile: rawRows.length,
    added: newlyAdded,
    updated: alreadyExisted,
    headers,
    addedKeys,
    updatedBefore,
  }).catch(() => undefined);

  void rebuildProjectAccounts(projectId).catch(() => {});

  return NextResponse.json({
    ok: true,
    batchId,
    rowsInFile: rawRows.length,
    added: newlyAdded,
    alreadyExisted,
    duplicateInFile,
    duplicateSample,
    dncMatched,
    dncSample,
    totalAccounts: mergedRows.length,
    uploaded: parsed.length,
    uniqueDomains,
    skippedNoDomain,
    rejectedMandatory,
    rejectedSample,
    mandatoryColumns: mandatoryKeys.map((k) => labelByKey.get(k) || k),
    projectId,
    clientName: project.clientName || "",
    detected: {
      domain: domainCol,
      company: companyCol,
      allHeaders: headers,
    },
  });
}
