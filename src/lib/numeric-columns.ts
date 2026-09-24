const NUMERIC_LABEL = /\b(employee|employees|headcount|head count|mau|monthly active users?|dau|daily active users?|revenue|arr|mrr|funding|raised|valuation|downloads?|installs?|traffic|visits?|sessions?|followers?|reviews?|count|volume|spend|budget)\b/i;

export function looksNumericColumn(label: string): boolean {
  return NUMERIC_LABEL.test(String(label || ""));
}

export function valuesAreNumeric(values: Iterable<string>, sample = 40): boolean {
  let seen = 0;
  let numeric = 0;
  for (const v of values) {
    const raw = String(v ?? "").trim();
    if (!raw) continue;
    seen += 1;
    if (/^[0-9][0-9,\s]*\+?$/.test(raw)) numeric += 1;
    if (seen >= sample) break;
  }
  return seen > 0 && numeric / seen >= 0.8;
}
