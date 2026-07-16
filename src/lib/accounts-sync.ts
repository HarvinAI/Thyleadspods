import AccountsSheet from "@/lib/models/accounts-sheet";
import AccountsDailySnapshot from "@/lib/models/accounts-daily-snapshot";
import { fetchTabRows } from "@/lib/google-sheets";
import { normalizeDomain, rootKeyFor, accountKeyFor } from "@/lib/accounts-domain";
import { CATALOG_COLUMNS, detectHeader, type AccountColumn } from "@/lib/accounts-columns";
import { buildRawExtras, extractExtras, resolveColumnHeaders } from "@/lib/accounts-extract";
import { collapseColumns, foldRowExtras } from "@/lib/header-normalize";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function recordDailySnapshot(
  projectId: string,
  totals: {
    totalRows: number;
    uniqueDomains: number;
    allDomains: string[];
    allRows: string[];
  },
): Promise<void> {
  const date = todayKey();
  await AccountsDailySnapshot.updateOne(
    { projectId, date },
    {
      $set: {
        totalRows: totals.totalRows,
        uniqueDomains: totals.uniqueDomains,
        allDomains: totals.allDomains,
        allRows: totals.allRows,
        recordedAt: new Date(),
      },
      $setOnInsert: { projectId, date },
    },
    { upsert: true },
  );
}

const DOMAIN_NEEDLES = ["domain", "website", "url", "site"];
const COMPANY_NEEDLES = ["company", "account", "organization", "organisation", "brand", "client"];
const COMPANY_NAME_ONLY_NEEDLES = ["name"];

function detectColumn(headers: string[], needles: string[]): string | null {
  return detectHeader(headers, needles);
}

function coerceValue(raw: unknown, type: AccountColumn["type"]): string {
  if (raw === null || raw === undefined) return "";
  const s = String(raw).trim();
  if (!s) return "";
  if (type === "number") {
    const cleaned = s.replace(/[,_\s]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? String(n) : s;
  }
  return s;
}

export type SyncResult = {
  uploaded: number;
  uniqueDomains: number;
  skippedNoDomain: number;
  domainColumn: string;
  companyColumn: string | null;
  headers: string[];
};

export async function syncFromGoogleSheet(args: {
  projectId: string;
  spreadsheetId: string;
  tabTitle: string;
  tabSheetId?: number | null;
  sheetUrl?: string;
  actor?: string;
  columnOverrides?: Record<string, string>;
  // When provided, these ARE the account fields (free-form, driven by the user's
  // own sheet columns) — bypassing the hardcoded catalog. Each field's source
  // header comes from columnOverrides[key]. Domain stays the only required key.
  userColumns?: Array<{ key: string; label: string; type: "text" | "number" | "url"; sourceHeader?: string; needles?: string[] }>;
}): Promise<SyncResult> {
  const rawRows = await fetchTabRows(args.spreadsheetId, args.tabTitle);
  if (rawRows.length === 0) {
    throw new Error("Tab has no rows after header");
  }

  const headers = Object.keys(rawRows[0] || {});
  // Explicit column→header mappings are PERSISTED so a manual map (e.g. the
  // "Category" column pulling from a "new category" header) survives every
  // auto re-sync instead of reverting to needle-based auto-detection.
  const storedOverridesDoc = await AccountsSheet.findOne({ projectId: args.projectId }).select("columnOverrides").lean<{ columnOverrides?: Record<string, string> }>();
  const overrides: Record<string, string> = { ...(storedOverridesDoc?.columnOverrides || {}), ...(args.columnOverrides || {}) };
  const overrideOf = (key: string, fallback: string | null): string | null => {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const v = overrides[key];
      if (v === "" || v === null) return null;
      if (typeof v === "string" && headers.includes(v)) return v;
    }
    return fallback;
  };
  const domainCol = overrideOf("domain", detectColumn(headers, DOMAIN_NEEDLES));
  if (!domainCol) {
    const err = new Error("Could not find a Domain column in the selected tab.");
    (err as unknown as { detectedHeaders?: string[] }).detectedHeaders = headers;
    throw err;
  }
  const companyCol = overrideOf("company", detectColumn(headers, COMPANY_NEEDLES) || detectColumn(headers, COMPANY_NAME_ONLY_NEEDLES));
  // Fallback source for the domain: if a row's Domain cell is blank, derive it from
  // a Website/URL column so accounts entered with only a website still sync.
  const websiteCol = headers.find((h) => h !== domainCol && /website|^url$|web\s*site|company.?site/i.test(h)) || "";

  let userCols: AccountColumn[];
  if (args.userColumns && args.userColumns.length > 0) {
    // Free-form mode: the user's chosen sheet columns are the account fields.
    userCols = args.userColumns
      .filter((c) => c.key !== "domain" && c.key !== "company")
      .map((c) => ({ key: c.key, label: c.label, type: c.type, needles: c.needles && c.needles.length ? c.needles : [c.label.toLowerCase()], custom: false, system: false }));
  } else {
    const existingConfig = await AccountsSheet.findOne({ projectId: args.projectId }).select("columns").lean<{ columns?: AccountColumn[] }>();
    const existingUserCols = (existingConfig?.columns || []).filter((c) => !c.system);
    const existingKeys = new Set(existingUserCols.map((c) => c.key));
    const autoAttached: AccountColumn[] = [];
    for (const cat of CATALOG_COLUMNS) {
      if (existingKeys.has(cat.key)) continue;
      const overrideHeader = Object.prototype.hasOwnProperty.call(overrides, cat.key) ? overrides[cat.key] : "";
      const detected = overrideHeader || detectHeader(headers, cat.needles || []) || "";
      if (!detected) continue;
      autoAttached.push({ ...cat });
    }
    userCols = [...existingUserCols, ...autoAttached];
  }
  const colOverrides: Record<string, string> = {};
  for (const c of userCols) {
    if (Object.prototype.hasOwnProperty.call(overrides, c.key)) {
      colOverrides[c.key] = overrides[c.key] || "";
    }
  }
  const resolvedUserCols = resolveColumnHeaders(userCols, headers, colOverrides);

  const mappedHeaders = new Set<string>([domainCol, companyCol].filter(Boolean) as string[]);
  for (const c of resolvedUserCols) if (c.sourceHeader) mappedHeaders.add(c.sourceHeader);
  const usedKeys = new Set<string>(resolvedUserCols.map((c) => c.key));
  const slugKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";
  for (const h of headers) {
    if (!h || mappedHeaders.has(h)) continue;
    let key = slugKey(h);
    while (usedKeys.has(key)) key = `${key}_x`;
    usedKeys.add(key);
    resolvedUserCols.push({ key, label: h, type: "text", needles: [h.toLowerCase()], custom: true, system: false, sourceHeader: h });
  }

  const parsed: { domain: string; company: string; dnc: boolean; rootKey: string; extras: Record<string, string>; rawExtras: Record<string, string> }[] = [];
  const seen = new Set<string>();
  let skippedNoDomain = 0;

  for (const r of rawRows) {
    let rawDomain = String(r[domainCol] ?? "").trim();
    if (!rawDomain && websiteCol) rawDomain = String(r[websiteCol] ?? "").trim();
    const domain = normalizeDomain(rawDomain);
    if (!domain) { skippedNoDomain++; continue; }
    const company = companyCol ? String(r[companyCol] ?? "").trim() : "";
    // De-dupe by domain AND company, so abb.com "ABB India" and abb.com "ABB"
    // both survive as separate accounts.
    const dedupeKey = accountKeyFor(domain, company);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const extras = extractExtras(r, resolvedUserCols);
    const rawExtras = buildRawExtras(r, headers);
    parsed.push({ domain, company, dnc: false, rootKey: rootKeyFor(domain), extras, rawExtras });
  }

  const uniqueDomains = new Set(parsed.map((r) => r.rootKey)).size;

  type ParsedRow = (typeof parsed)[number];
  type SheetConn = { sheetUrl?: string; spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; connectedAt?: Date | null; connectedBy?: string; lastSyncAt?: Date | null; lastSyncError?: string; domainColumn?: string; companyColumn?: string; lastRowCount?: number; rawRowCount?: number; skippedNoDomain?: number };
  const existing = await AccountsSheet.findOne({ projectId: args.projectId }).select("_id googleSheet.connectedAt googleSheet.sheetUrl googleSheets columns totals rows").lean<{ _id: unknown; googleSheet?: { connectedAt?: Date | null; sheetUrl?: string }; googleSheets?: SheetConn[]; columns?: AccountColumn[]; totals?: { uploaded?: number }; rows?: ParsedRow[] }>();
  const sheetConnKey = (s: { spreadsheetId?: string; tabSheetId?: number | null; tabTitle?: string }) => `${s.spreadsheetId || ""}:${s.tabSheetId ?? s.tabTitle ?? ""}`;
  const thisKey = sheetConnKey({ spreadsheetId: args.spreadsheetId, tabSheetId: typeof args.tabSheetId === "number" ? args.tabSheetId : null, tabTitle: args.tabTitle });
  const existingConns: SheetConn[] = existing?.googleSheets || [];
  const priorConn = existingConns.find((s) => sheetConnKey(s) === thisKey);

  // Shrink guard: a Google Sheets read should return ALL rows regardless of any
  // basic filter (values.get is filter-agnostic), but a sheet-side filter that hides
  // rows, a partial API response, or a racing sync can still make a read come back
  // short — and overwriting with it would silently shrink the dashboard's account
  // list. If a read returns far fewer rows than the last good sync, abort WITHOUT
  // touching the stored data so nothing is lost; the next full read recovers.
  const perSheetBaseline = priorConn?.lastRowCount || 0;
  if (perSheetBaseline >= 50 && parsed.length < perSheetBaseline * 0.6) {
    const msg = `Sheet "${args.tabTitle}" read returned ${parsed.length} accounts, far fewer than the ${perSheetBaseline} previously synced from it — skipped to avoid wiping accounts. Remove any filter/hidden rows on the sheet (or check sharing) and re-sync.`;
    await recordSyncError(args.projectId, msg).catch(() => {});
    throw new Error(msg);
  }

  const thisConn: SheetConn = {
    sheetUrl: args.sheetUrl || priorConn?.sheetUrl || "",
    spreadsheetId: args.spreadsheetId,
    tabTitle: args.tabTitle,
    tabSheetId: typeof args.tabSheetId === "number" ? args.tabSheetId : null,
    connectedAt: priorConn?.connectedAt || new Date(),
    connectedBy: args.actor?.toLowerCase() || priorConn?.connectedBy || "",
    lastSyncAt: new Date(),
    lastSyncError: "",
    domainColumn: domainCol,
    companyColumn: companyCol || "",
    lastRowCount: parsed.length,
    rawRowCount: rawRows.length,
    skippedNoDomain,
  };
  const priorIdx = existingConns.findIndex((s) => sheetConnKey(s) === thisKey);
  const googleSheets: SheetConn[] = priorIdx >= 0
    ? existingConns.map((c, i) => (i === priorIdx ? thisConn : c))
    : [...existingConns, thisConn];
  const primary = googleSheets[0] || thisConn;
  const googleSheetDoc = {
    sheetUrl: primary.sheetUrl || "",
    spreadsheetId: primary.spreadsheetId || "",
    tabTitle: primary.tabTitle || "",
    tabSheetId: primary.tabSheetId ?? null,
    connectedAt: primary.connectedAt || null,
    connectedBy: primary.connectedBy || "",
    lastSyncAt: primary.lastSyncAt || null,
    lastSyncError: primary.lastSyncError || "",
    domainColumn: primary.domainColumn || "",
    companyColumn: primary.companyColumn || "",
  };

  const existingColsMap = new Map<string, AccountColumn>();
  for (const c of existing?.columns || []) existingColsMap.set(c.key, c);
  for (const r of resolvedUserCols) {
    if (!existingColsMap.has(r.key)) {
      existingColsMap.set(r.key, { key: r.key, label: r.label, type: r.type, needles: r.needles || [], custom: false, system: false });
    }
  }
  const updatedColumns = Array.from(existingColsMap.values()).map((c) => {
    if (c.system) return c;
    const resolved = resolvedUserCols.find((rc) => rc.key === c.key);
    const sourceHeader = resolved?.sourceHeader || detectHeader(headers, c.needles || []) || "";
    return { ...c, sourceHeader } as AccountColumn & { sourceHeader: string };
  });

  const mergedMap = new Map<string, ParsedRow>();
  for (const r of existing?.rows || []) {
    const key = accountKeyFor(r.domain, r.company);
    if (key) mergedMap.set(key, r);
  }
  for (const r of parsed) {
    const key = accountKeyFor(r.domain, r.company);
    if (key) mergedMap.set(key, r);
  }
  const mergedRows = Array.from(mergedMap.values());

  // Two sheets can spell the same field differently — "Sub Category" vs
  // "Sub-Category". Collapse columns whose labels are equal ignoring case,
  // spaces, hyphens and underscores into ONE column and fold their row values
  // together, so the dashboard shows a single column instead of duplicates.
  const { columns: collapsedColumns, remap: colRemap } = collapseColumns(updatedColumns);
  foldRowExtras(mergedRows, colRemap);

  const mergedDomainsList = Array.from(new Set(mergedRows.map((r) => r.rootKey)));
  const mergedUniqueDomains = mergedDomainsList.length;

  const $set: Record<string, unknown> = {
    rows: mergedRows,
    totals: { uploaded: mergedRows.length, dnc: 0, net: mergedRows.length, uniqueDomains: mergedUniqueDomains },
    columnOverrides: overrides,
    source: "google-sheet",
    googleSheet: googleSheetDoc,
    googleSheets,
    originalFileName: `${args.tabTitle} · ${args.spreadsheetId.slice(0, 8)}…`,
    uploadedHeaders: headers,
    updatedAt: new Date(),
  };
  if (collapsedColumns.length > 0) $set.columns = collapsedColumns;
  if (args.actor) $set.uploadedBy = args.actor.toLowerCase();

  if (existing) {
    await AccountsSheet.updateOne({ _id: existing._id }, { $set });
  } else {
    await AccountsSheet.create({
      projectId: args.projectId,
      manualDnc: [],
      ...$set,
    });
  }

  await recordDailySnapshot(args.projectId, {
    totalRows: mergedRows.length,
    uniqueDomains: mergedUniqueDomains,
    allDomains: mergedDomainsList,
    allRows: mergedRows.map((r) => r.domain),
  });

  await rebuildProjectAccounts(args.projectId).catch(() => {});

  return {
    uploaded: parsed.length,
    uniqueDomains,
    skippedNoDomain,
    domainColumn: domainCol,
    companyColumn: companyCol,
    headers,
  };
}

export async function resyncAllSheets(projectId: string, actor?: string): Promise<void> {
  const doc = await AccountsSheet.findOne({ projectId }).select("googleSheets googleSheet").lean<{
    googleSheets?: Array<{ spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string }>;
    googleSheet?: { spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string };
  }>();
  const conns = (doc?.googleSheets && doc.googleSheets.length > 0)
    ? doc.googleSheets
    : (doc?.googleSheet?.spreadsheetId ? [doc.googleSheet] : []);
  for (const c of conns) {
    if (!c.spreadsheetId || !c.tabTitle) continue;
    try {
      await syncFromGoogleSheet({
        projectId,
        spreadsheetId: c.spreadsheetId,
        tabTitle: c.tabTitle,
        tabSheetId: c.tabSheetId ?? null,
        sheetUrl: c.sheetUrl,
        actor,
      });
    } catch (e) {
      await recordSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {});
    }
  }
}

export async function recordSyncError(projectId: string, message: string): Promise<void> {
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { "googleSheet.lastSyncError": message } },
  );
}
