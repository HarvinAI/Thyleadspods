export type AccountColumnType = "text" | "number" | "url";

export type AccountColumn = {
  key: string;
  label: string;
  type: AccountColumnType;
  needles: string[];
  system?: boolean;
  custom?: boolean;
};

export const SYSTEM_COLUMNS: AccountColumn[] = [
  { key: "domain", label: "Domain", type: "text", needles: ["domain", "website", "url", "site"], system: true },
  { key: "company", label: "Company", type: "text", needles: ["company", "account", "organization", "organisation", "brand", "client", "name"], system: true },
];

export const CATALOG_COLUMNS: AccountColumn[] = [
  { key: "category", label: "Category", type: "text", needles: ["category", "cat", "primary category"] },
  { key: "sub_category", label: "Sub Category", type: "text", needles: ["sub category", "sub-category", "subcategory", "sub_category", "secondary category"] },
  { key: "geography", label: "Geography", type: "text", needles: ["geography", "geo", "region", "country", "location", "market"] },
  { key: "company_linkedin", label: "Company LinkedIn", type: "url", needles: ["linkedin", "li url", "company linkedin", "linkedin url"] },
  { key: "mau", label: "Website traffic", type: "number", needles: ["website traffic", "monthly visits", "mau", "monthly active users", "active users"] },
  { key: "employee_size", label: "Employee Size", type: "text", needles: ["employee size", "employees", "employee count", "headcount", "company size", "size"] },
  { key: "industry", label: "Industry", type: "text", needles: ["industry", "sector", "vertical"] },
  { key: "sub_industry", label: "Sub-Industry", type: "text", needles: ["sub industry", "sub-industry", "subindustry", "sub_industry", "sub sector"] },
  { key: "store_count", label: "Store Count", type: "number", needles: ["store count", "stores", "outlets", "locations", "retail stores"] },
];

export function defaultColumnsForNewProject(): AccountColumn[] {
  return SYSTEM_COLUMNS.map((c) => ({ ...c }));
}

export function findCatalogByKey(key: string): AccountColumn | null {
  return CATALOG_COLUMNS.find((c) => c.key === key) || null;
}

const isTraffic = (s: string): boolean => /\b(traffic|visits?)\b/.test(s);

export function detectHeader(headers: string[], needles: string[]): string | null {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const needle of needles) {
    const n = needle.toLowerCase();
    const idx = lower.indexOf(n);
    if (idx >= 0) return headers[idx];
  }
  for (const needle of needles) {
    const n = needle.toLowerCase();
    const idx = lower.findIndex((h) => h.includes(n) && isTraffic(h) === isTraffic(n));
    if (idx >= 0) return headers[idx];
  }
  return null;
}

export function slugifyColumnKey(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || `col_${Date.now().toString(36)}`;
}

export function isReservedKey(key: string): boolean {
  return SYSTEM_COLUMNS.some((c) => c.key === key);
}
