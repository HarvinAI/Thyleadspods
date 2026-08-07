import LeadsSheet from "@/lib/models/leads-sheet";
import { fetchTabRows } from "@/lib/google-sheets";
import { DEFAULT_LEAD_COLUMNS, defaultLeadColumns, detectLeadHeader, isDefaultLeadKey, mergeWithDefaults, type LeadColumn } from "@/lib/leads-columns";

// Map a free-form sheet column to a canonical default lead column when its header/label
// matches (e.g. sheet header "Full Name" → the system full_name column). Without this,
// the sheet's data lands under a non-canonical key and the standard columns show as
// "unmapped" even though the sheet clearly has them.
function canonicalLeadColumn(label: string, sourceHeader: string): LeadColumn | null {
  const cand = [sourceHeader, label].filter(Boolean);
  for (const def of DEFAULT_LEAD_COLUMNS) {
    if (detectLeadHeader(cand, def.needles || [], new Set())) return def;
  }
  return null;
}
import { collapseColumns, foldRowExtras, resolveHeaderCanonically } from "@/lib/header-normalize";

function coerceValue(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim();
}

export type LeadsSyncResult = {
  uploaded: number;
  headers: string[];
  detectedColumns: { key: string; sourceHeader: string }[];
};

export function resolveLeadColumnHeaders(headers: string[], cols: LeadColumn[]): LeadColumn[] {
  const claimed = new Set<string>();
  return cols.map((c) => {
    const sourceHeader = detectLeadHeader(headers, c.needles || [], claimed) || "";
    if (sourceHeader) claimed.add(sourceHeader);
    return { ...c, sourceHeader };
  });
}

export function leadRowIdentity(extras: Record<string, string>): string {
  const vals = Object.values(extras || {}).map((v) => (v || "").trim().toLowerCase()).filter(Boolean);
  for (const v of vals) if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return "e:" + v;
  for (const v of vals) if (v.includes("linkedin.com/")) return "l:" + v.replace(/\/+$/, "");
  return "h:" + JSON.stringify(Object.keys(extras || {}).sort().map((k) => extras[k]));
}

export function rowsFromTabular(rawRows: Record<string, unknown>[], cols: LeadColumn[]): { id: string; extras: Record<string, string> }[] {
  const out: { id: string; extras: Record<string, string> }[] = [];
  rawRows.forEach((r, idx) => {
    const extras: Record<string, string> = {};
    let hasAny = false;
    for (const col of cols) {
      if (!col.sourceHeader) continue;
      const v = coerceValue(r[col.sourceHeader]);
      if (v) { extras[col.key] = v; hasAny = true; }
    }
    if (!hasAny) return;
    out.push({ id: `r${idx + 1}`, extras });
  });
  return out;
}

export async function syncLeadsFromGoogleSheet(args: {
  projectId: string;
  spreadsheetId: string;
  tabTitle: string;
  tabSheetId?: number | null;
  sheetUrl?: string;
  actor?: string;
  columnOverrides?: Record<string, string>;
  // Free-form mode: the user's own sheet columns are the lead fields.
  userColumns?: Array<{ key: string; label: string; type: "text" | "url"; sourceHeader?: string }>;
}): Promise<LeadsSyncResult> {
  const rawRows = await fetchTabRows(args.spreadsheetId, args.tabTitle);
  if (rawRows.length === 0) {
    throw new Error("Tab has no rows after header");
  }

  const headers = Object.keys(rawRows[0] || {});

  type LeadSheetConn = { sheetUrl?: string; spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; connectedAt?: Date | null; connectedBy?: string; lastSyncAt?: Date | null; lastSyncError?: string; detectedHeaders?: string[]; lastRowCount?: number };
  const existing = await LeadsSheet.findOne({ projectId: args.projectId }).select("_id columns hiddenDefaultKeys totals googleSheet.connectedAt googleSheet.sheetUrl googleSheets rows").lean<{
    _id: unknown;
    columns?: LeadColumn[];
    hiddenDefaultKeys?: string[];
    totals?: { uploaded?: number };
    googleSheet?: { connectedAt?: Date | null; sheetUrl?: string };
    googleSheets?: LeadSheetConn[];
    rows?: { id: string; extras: Record<string, string> }[];
  }>();
  const leadSheetKey = (s: { spreadsheetId?: string; tabSheetId?: number | null; tabTitle?: string }) => `${s.spreadsheetId || ""}:${s.tabSheetId ?? s.tabTitle ?? ""}`;
  const thisKey = leadSheetKey({ spreadsheetId: args.spreadsheetId, tabSheetId: typeof args.tabSheetId === "number" ? args.tabSheetId : null, tabTitle: args.tabTitle });
  const existingConns: LeadSheetConn[] = existing?.googleSheets || [];
  const priorConn = existingConns.find((s) => leadSheetKey(s) === thisKey);

  const headerSet = new Set(headers);
  const overrides = args.columnOverrides || {};
  let resolved: LeadColumn[];
  if (args.userColumns && args.userColumns.length > 0) {
    // Free-form: the user's chosen sheet columns are the lead fields. Match each
    // selected column to a real sheet header CANONICALLY (ignoring case, spaces,
    // hyphens, underscores) so a column the user picked — e.g. Email — is never
    // dropped just because its header is spelled slightly differently.
    const usedCanonical = new Set<string>();
    resolved = args.userColumns
      .map((c) => {
        const actual = (c.sourceHeader && headerSet.has(c.sourceHeader))
          ? c.sourceHeader
          : resolveHeaderCanonically(c.sourceHeader || c.label, headers);
        if (!actual) return { key: c.key, label: c.label, type: c.type, needles: [c.label.toLowerCase()], custom: false, system: false, sourceHeader: "" };
        // Canonicalize to the standard column when the header matches one, so the data
        // lands under the system key (full_name, email, …) and shows as mapped.
        const def = canonicalLeadColumn(c.label, actual);
        if (def && !usedCanonical.has(def.key)) {
          usedCanonical.add(def.key);
          return { key: def.key, label: def.label, type: def.type, needles: def.needles, custom: false, system: false, sourceHeader: actual };
        }
        return { key: c.key, label: c.label, type: c.type, needles: [c.label.toLowerCase()], custom: false, system: false, sourceHeader: actual };
      })
      .filter((c) => !!c.sourceHeader);
  } else {
    const baseCols: LeadColumn[] = (existing?.columns && existing.columns.length > 0)
      ? mergeWithDefaults(existing.columns)
      : defaultLeadColumns();
    const autoResolved = resolveLeadColumnHeaders(headers, baseCols);
    const hidden = new Set(existing?.hiddenDefaultKeys || []);
    resolved = autoResolved.map((c) => {
      if (hidden.has(c.key)) return { ...c, sourceHeader: "" };
      if (Object.prototype.hasOwnProperty.call(overrides, c.key)) {
        const v = overrides[c.key];
        if (v === "" || v === null) return { ...c, sourceHeader: "" };
        if (typeof v === "string" && headerSet.has(v)) return { ...c, sourceHeader: v };
      }
      return c;
    });
  }

  // Canonicalize + dedupe: fold any column that matches a standard field (by header/
  // label) into its system key, so we never keep a custom "Full Name" AND an unmapped
  // default full_name. This clears the "N columns couldn't be auto-detected" banner for
  // linked sheets whose earlier sync stored the standard fields under custom keys.
  {
    const byKey = new Map<string, LeadColumn>();
    for (const c of resolved) {
      let col = c;
      const sh = (c as { sourceHeader?: string }).sourceHeader || "";
      if (!isDefaultLeadKey(c.key)) {
        const def = canonicalLeadColumn(c.label, sh);
        if (def) col = { ...def, custom: false, system: false, sourceHeader: sh } as LeadColumn;
      }
      const prev = byKey.get(col.key);
      // Prefer the mapped occurrence when a key appears twice.
      if (!prev || (!((prev as { sourceHeader?: string }).sourceHeader) && sh)) byKey.set(col.key, col);
    }
    resolved = Array.from(byKey.values());
  }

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

  const parsed = rowsFromTabular(rawRows, resolved);

  const perSheetBaseline = priorConn?.lastRowCount || 0;
  if (perSheetBaseline >= 50 && parsed.length < perSheetBaseline * 0.6) {
    const msg = `Sheet "${args.tabTitle}" read returned ${parsed.length} leads, far fewer than the ${perSheetBaseline} previously synced from it — skipped to avoid wiping leads. Remove any filter/hidden rows on the sheet and re-sync.`;
    await recordLeadsSyncError(args.projectId, msg).catch(() => {});
    throw new Error(msg);
  }

  const thisConn: LeadSheetConn = {
    sheetUrl: args.sheetUrl || priorConn?.sheetUrl || "",
    spreadsheetId: args.spreadsheetId,
    tabTitle: args.tabTitle,
    tabSheetId: typeof args.tabSheetId === "number" ? args.tabSheetId : null,
    connectedAt: priorConn?.connectedAt || new Date(),
    connectedBy: args.actor?.toLowerCase() || priorConn?.connectedBy || "",
    lastSyncAt: new Date(),
    lastSyncError: "",
    detectedHeaders: headers,
    lastRowCount: parsed.length,
  };
  const priorIdx = existingConns.findIndex((s) => leadSheetKey(s) === thisKey);
  const googleSheets: LeadSheetConn[] = priorIdx >= 0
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
    detectedHeaders: primary.detectedHeaders || headers,
  };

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

  // Union columns across ALL linked sheets (don't overwrite with just this
  // sheet's) so a field like Email that only exists on one sheet keeps its
  // definition — otherwise syncing a second sheet would drop the Email column
  // even though its data is still in the rows. Then collapse any columns whose
  // labels are the same ignoring case/spaces/hyphens.
  const colByKey = new Map<string, LeadColumn>();
  for (const c of (existing?.columns || [])) colByKey.set(c.key, c);
  for (const c of resolved) colByKey.set(c.key, c);
  const unionColumns = Array.from(colByKey.values());
  const { columns: collapsedColumns, remap: colRemap } = collapseColumns(unionColumns);
  foldRowExtras(mergedLeadRows, colRemap);

  const $set: Record<string, unknown> = {
    rows: mergedLeadRows,
    totals: { uploaded: mergedLeadRows.length },
    source: "google-sheet",
    googleSheet: googleSheetDoc,
    googleSheets,
    columns: collapsedColumns,
    originalFileName: `${args.tabTitle} · ${args.spreadsheetId.slice(0, 8)}…`,
    updatedAt: new Date(),
  };
  if (args.actor) $set.uploadedBy = args.actor.toLowerCase();

  if (existing) {
    await LeadsSheet.updateOne({ _id: existing._id }, { $set });
  } else {
    await LeadsSheet.create({
      projectId: args.projectId,
      ...$set,
    });
  }

  return {
    uploaded: parsed.length,
    headers,
    detectedColumns: resolved.filter((c) => c.sourceHeader).map((c) => ({ key: c.key, sourceHeader: c.sourceHeader || "" })),
  };
}

export async function resyncAllLeadSheets(projectId: string, actor?: string): Promise<void> {
  const doc = await LeadsSheet.findOne({ projectId }).select("googleSheets googleSheet").lean<{
    googleSheets?: Array<{ spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string }>;
    googleSheet?: { spreadsheetId?: string; tabTitle?: string; tabSheetId?: number | null; sheetUrl?: string };
  }>();
  const conns = (doc?.googleSheets && doc.googleSheets.length > 0)
    ? doc.googleSheets
    : (doc?.googleSheet?.spreadsheetId ? [doc.googleSheet] : []);
  for (const c of conns) {
    if (!c.spreadsheetId || !c.tabTitle) continue;
    try {
      await syncLeadsFromGoogleSheet({
        projectId,
        spreadsheetId: c.spreadsheetId,
        tabTitle: c.tabTitle,
        tabSheetId: c.tabSheetId ?? null,
        sheetUrl: c.sheetUrl,
        actor,
      });
    } catch (e) {
      await recordLeadsSyncError(projectId, e instanceof Error ? e.message : "Sync failed").catch(() => {});
    }
  }
}

export async function recordLeadsSyncError(projectId: string, message: string): Promise<void> {
  await LeadsSheet.updateOne(
    { projectId },
    { $set: { "googleSheet.lastSyncError": message } },
  );
}
