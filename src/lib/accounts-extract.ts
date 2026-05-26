import { detectHeader, type AccountColumn } from "@/lib/accounts-columns";

export function coerceValue(raw: unknown, type: AccountColumn["type"]): string {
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

export function buildRawExtras(rawRow: Record<string, unknown>, headers: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headers) {
    const v = rawRow[h];
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (!s) continue;
    out[h] = s;
  }
  return out;
}

export function resolveColumnHeaders(
  columns: AccountColumn[],
  headers: string[],
  overrides: Record<string, string> = {},
): Array<AccountColumn & { sourceHeader: string }> {
  return columns.filter((c) => !c.system).map((c) => {
    const explicit = overrides[c.key];
    let sourceHeader = "";
    if (typeof explicit === "string" && headers.includes(explicit)) {
      sourceHeader = explicit;
    } else if (explicit === "" || explicit === undefined) {
      sourceHeader = detectHeader(headers, c.needles || []) || "";
    }
    return { ...c, sourceHeader };
  });
}

export function extractExtras(
  rawRow: Record<string, unknown>,
  resolvedCols: Array<AccountColumn & { sourceHeader: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const col of resolvedCols) {
    if (!col.sourceHeader) continue;
    const v = coerceValue(rawRow[col.sourceHeader], col.type);
    if (v) out[col.key] = v;
  }
  return out;
}

export function reExtractFromRawExtras(
  rawExtras: Record<string, string>,
  columns: AccountColumn[],
): Record<string, string> {
  const headers = Object.keys(rawExtras);
  const resolved = resolveColumnHeaders(columns, headers);
  const out: Record<string, string> = {};
  for (const col of resolved) {
    if (!col.sourceHeader) continue;
    const v = coerceValue(rawExtras[col.sourceHeader], col.type);
    if (v) out[col.key] = v;
  }
  return out;
}
