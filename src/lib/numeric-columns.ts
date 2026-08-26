/**
 * Columns that are quantities, and should be filtered by range rather than by picking
 * values off a list.
 *
 * "Employee Count" and "MAU" were offering a tick-list of every distinct number in the
 * file — which for a quantity is useless: nobody wants companies with exactly 47 or 112
 * staff, they want between 50 and 500.
 *
 * Matched on the column's name, because the type recorded against a column cannot be
 * trusted: anything surfaced from the Required Format is stored as text regardless of what
 * it holds.
 */
const NUMERIC_LABEL = /\b(employee|employees|headcount|head count|mau|monthly active users?|dau|daily active users?|revenue|arr|mrr|funding|raised|valuation|downloads?|installs?|traffic|visits?|sessions?|followers?|reviews?|count|volume|spend|budget)\b/i;

export function looksNumericColumn(label: string): boolean {
  return NUMERIC_LABEL.test(String(label || ""));
}

/**
 * Whether the values actually are numbers.
 *
 * A guard against banded data — "51-200", "1M+" — where a min/max box would silently match
 * nothing. The name alone is not enough to decide.
 */
export function valuesAreNumeric(values: Iterable<string>, sample = 40): boolean {
  let seen = 0;
  let numeric = 0;
  for (const v of values) {
    const raw = String(v ?? "").trim();
    if (!raw) continue;
    seen += 1;
    // Commas and a trailing + are still a number people meant numerically.
    if (/^[0-9][0-9,\s]*\+?$/.test(raw)) numeric += 1;
    if (seen >= sample) break;
  }
  return seen > 0 && numeric / seen >= 0.8;
}
