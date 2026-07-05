import LeadsSheet from "@/lib/models/leads-sheet";
import { fetchTabRows } from "@/lib/google-sheets";
import { defaultLeadColumns, detectLeadHeader, mergeWithDefaults, type LeadColumn } from "@/lib/leads-columns";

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

  const existing = await LeadsSheet.findOne({ projectId: args.projectId }).select("_id columns hiddenDefaultKeys totals googleSheet.connectedAt googleSheet.sheetUrl rows").lean<{
    _id: unknown;
    columns?: LeadColumn[];
    hiddenDefaultKeys?: string[];
    totals?: { uploaded?: number };
    googleSheet?: { connectedAt?: Date | null; sheetUrl?: string };
    rows?: { id: string; extras: Record<string, string> }[];
  }>();

  const headerSet = new Set(headers);
  const overrides = args.columnOverrides || {};
  let resolved: LeadColumn[];
  if (args.userColumns && args.userColumns.length > 0) {
    // Free-form: the user's chosen sheet columns are the lead fields.
    resolved = args.userColumns
      .filter((c) => c.sourceHeader && headerSet.has(c.sourceHeader))
      .map((c) => ({ key: c.key, label: c.label, type: c.type, needles: [c.label.toLowerCase()], custom: false, system: false, sourceHeader: c.sourceHeader || "" }));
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

  const parsed = rowsFromTabular(rawRows, resolved);

  const prevUploaded = existing?.totals?.uploaded || 0;
  if (prevUploaded >= 50 && parsed.length < prevUploaded * 0.6) {
    const msg = `Sheet read returned ${parsed.length} leads, far fewer than the ${prevUploaded} previously synced — skipped to avoid wiping leads. Remove any filter/hidden rows on the sheet and re-sync.`;
    await recordLeadsSyncError(args.projectId, msg).catch(() => {});
    throw new Error(msg);
  }

  const googleSheetDoc = {
    sheetUrl: args.sheetUrl || existing?.googleSheet?.sheetUrl || "",
    spreadsheetId: args.spreadsheetId,
    tabTitle: args.tabTitle,
    tabSheetId: typeof args.tabSheetId === "number" ? args.tabSheetId : null,
    connectedAt: existing?.googleSheet?.connectedAt || new Date(),
    connectedBy: args.actor?.toLowerCase() || "",
    lastSyncAt: new Date(),
    lastSyncError: "",
    detectedHeaders: headers,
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

  const $set: Record<string, unknown> = {
    rows: mergedLeadRows,
    totals: { uploaded: mergedLeadRows.length },
    source: "google-sheet",
    googleSheet: googleSheetDoc,
    columns: resolved,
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

export async function recordLeadsSyncError(projectId: string, message: string): Promise<void> {
  await LeadsSheet.updateOne(
    { projectId },
    { $set: { "googleSheet.lastSyncError": message } },
  );
}
