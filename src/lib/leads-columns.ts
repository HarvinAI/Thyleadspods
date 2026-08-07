export type LeadColumnType = "text" | "url";

export type LeadColumn = {
  key: string;
  label: string;
  type: LeadColumnType;
  needles: string[];
  system?: boolean;
  custom?: boolean;
  sourceHeader?: string;
};

// These MUST match the standard lead import preset (client-column-presets.ts) so the
// leads view's expected columns line up with the sheet the user imports: Email + Domain
// are standard lead fields; Category is an ACCOUNT field, not a lead field. Note that
// `website` no longer claims the "domain" needle — Domain is its own column now.
export const DEFAULT_LEAD_COLUMNS: LeadColumn[] = [
  { key: "full_name",        label: "Full Name",        type: "text", needles: ["full name", "fullname", "lead name", "contact name", "complete name"], system: true },
  { key: "first_name",       label: "First Name",       type: "text", needles: ["first name", "firstname", "given name", "fname"], system: true },
  { key: "last_name",        label: "Last Name",        type: "text", needles: ["last name", "lastname", "surname", "family name", "lname"], system: true },
  { key: "email",            label: "Email",            type: "text", needles: ["email", "e mail", "email id", "email address", "work email", "mail id"], system: true },
  { key: "job_title",        label: "Job Title",        type: "text", needles: ["job title", "title", "position", "role", "designation"], system: true },
  { key: "contact_linkedin", label: "Contact LinkedIn", type: "url",  needles: ["contact linkedin", "lead linkedin", "personal linkedin", "linkedin profile", "linkedin url", "li url", "linkedin"], system: true },
  { key: "company_name",     label: "Company Name",     type: "text", needles: ["company name", "company", "organization", "organisation", "account", "employer"], system: true },
  { key: "website",          label: "Website",          type: "url",  needles: ["company website", "website", "url", "site", "web"], system: true },
  { key: "company_linkedin", label: "Company LinkedIn", type: "url",  needles: ["company linkedin", "company linkedin url", "company li", "org linkedin", "organisation linkedin", "organization linkedin"], system: true },
  { key: "domain",           label: "Domain",           type: "text", needles: ["domain", "website domain", "company domain", "email domain"], system: true },
];

export const LEAD_COLUMN_DISPLAY_ORDER: string[] = [
  "full_name",
  "first_name",
  "last_name",
  "email",
  "job_title",
  "contact_linkedin",
  "company_name",
  "website",
  "company_linkedin",
  "domain",
];

export function defaultLeadColumns(): LeadColumn[] {
  return DEFAULT_LEAD_COLUMNS.map((c) => ({ ...c }));
}

export function slugifyLeadKey(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || `col_${Date.now().toString(36)}`;
}

export function isDefaultLeadKey(key: string): boolean {
  return DEFAULT_LEAD_COLUMNS.some((c) => c.key === key);
}

export function mergeWithDefaults(stored: LeadColumn[]): LeadColumn[] {
  const storedByKey = new Map((stored || []).filter((c) => c && c.key).map((c) => [c.key, c] as const));
  const out: LeadColumn[] = defaultLeadColumns().map((d) => {
    const s = storedByKey.get(d.key);
    return { ...d, sourceHeader: s?.sourceHeader || "" };
  });
  const seen = new Set(out.map((c) => c.key));
  for (const c of stored || []) {
    if (!c || !c.key || seen.has(c.key)) continue;
    if (c.custom) {
      out.push({ ...c });
      seen.add(c.key);
    }
  }
  return out;
}

// Fold any column that matches a standard field (by its mapped header or label) into
// the canonical system key, deduping so we never keep a custom "Full Name" AND an
// unmapped default full_name. Returns a key remap (oldKey → canonicalKey) so callers
// can move the row data too. Immediate, re-sync-independent fix for the "N columns
// couldn't be auto-detected" banner.
export function canonicalizeLeadColumns(cols: LeadColumn[]): { columns: LeadColumn[]; remap: Record<string, string> } {
  const byKey = new Map<string, LeadColumn>();
  const remap: Record<string, string> = {};
  for (const c of cols) {
    if (!c || !c.key) continue;
    const sh = (c as { sourceHeader?: string }).sourceHeader || "";
    let col: LeadColumn = c;
    if (!isDefaultLeadKey(c.key)) {
      const cand = [sh, c.label].filter(Boolean) as string[];
      const def = DEFAULT_LEAD_COLUMNS.find((d) => detectLeadHeader(cand, d.needles || [], new Set()));
      if (def) {
        if (def.key !== c.key) remap[c.key] = def.key;
        col = { ...def, custom: false, system: true, sourceHeader: sh };
      }
    }
    const prev = byKey.get(col.key);
    if (!prev) byKey.set(col.key, col);
    else if (!((prev as { sourceHeader?: string }).sourceHeader) && sh) byKey.set(col.key, col);
  }
  return { columns: Array.from(byKey.values()), remap };
}

export function sortForDisplay(cols: LeadColumn[]): LeadColumn[] {
  const order = new Map(LEAD_COLUMN_DISPLAY_ORDER.map((k, i) => [k, i]));
  const sys = cols.filter((c) => order.has(c.key)).sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
  const rest = cols.filter((c) => !order.has(c.key));
  return [...sys, ...rest];
}

export function applyColumnOrder(cols: LeadColumn[], order?: string[] | null): LeadColumn[] {
  if (!order || order.length === 0) return cols;
  const idx = new Map(order.map((k, i) => [k, i] as const));
  return cols
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const ai = idx.has(a.c.key) ? (idx.get(a.c.key) as number) : Number.MAX_SAFE_INTEGER;
      const bi = idx.has(b.c.key) ? (idx.get(b.c.key) as number) : Number.MAX_SAFE_INTEGER;
      return ai !== bi ? ai - bi : a.i - b.i;
    })
    .map((x) => x.c);
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

export function detectLeadHeader(headers: string[], needles: string[], claimed: Set<string>): string | null {
  const tokenized = headers.map((h) => ({ raw: h, tokens: tokenize(h) }));

  for (const needle of needles) {
    const nTokens = tokenize(needle);
    if (nTokens.length === 0) continue;
    const idx = tokenized.findIndex((h) =>
      h.tokens.length === nTokens.length &&
      nTokens.every((t) => h.tokens.includes(t)) &&
      !claimed.has(h.raw)
    );
    if (idx >= 0) return tokenized[idx].raw;
  }

  for (const needle of needles) {
    const nTokens = tokenize(needle);
    if (nTokens.length === 0) continue;
    if (nTokens.length === 1 && nTokens[0].length < 5) continue;
    const idx = tokenized.findIndex((h) =>
      nTokens.every((t) => h.tokens.includes(t)) &&
      !claimed.has(h.raw)
    );
    if (idx >= 0) return tokenized[idx].raw;
  }

  for (const needle of needles) {
    const nTokens = tokenize(needle);
    if (nTokens.length !== 1) continue;
    const n = nTokens[0];
    if (n.length < 5) continue;
    const idx = tokenized.findIndex((h) =>
      h.tokens.some((t) => t.startsWith(n) || n.startsWith(t)) &&
      !claimed.has(h.raw)
    );
    if (idx >= 0) return tokenized[idx].raw;
  }
  return null;
}
