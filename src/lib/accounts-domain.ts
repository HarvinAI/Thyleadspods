export function normalizeDomain(input: string): string {
  let d = (input || "").trim().toLowerCase();
  if (!d) return "";
  d = d.replace(/^https?:\/\//, "");
  d = d.split("/")[0];
  d = d.split("?")[0];
  d = d.split("#")[0];
  d = d.replace(/^www\./, "");
  d = d.replace(/[.,;]+$/, "");
  return d;
}

export function rootKeyFor(domain: string): string {
  const d = normalizeDomain(domain);
  if (!d) return "";
  const first = d.split(".")[0];
  return first || d;
}

const COMPANY_STOPWORDS = new Set([
  "inc", "incorporated", "llc", "llp", "ltd", "limited", "pvt", "private", "corp",
  "corporation", "co", "company", "gmbh", "plc", "sa", "ag", "nv", "bv", "srl",
  "spa", "pte", "group", "holding", "holdings", "the", "and", "of",
]);

export function normalizeCompanyName(name: string): string {
  const base = (name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  if (!base) return "";
  const kept = base.split(" ").filter((w) => w && !COMPANY_STOPWORDS.has(w));
  return (kept.length > 0 ? kept : base.split(" ")).join("");
}

// The identity of an account = its domain AND its company. Two rows at the same
// domain but different company are DIFFERENT accounts (e.g. abb.com "ABB India" vs
// abb.com "ABB"). Used everywhere an account is keyed (sync dedup, ProjectAccount
// identity, lead↔account links).
export function accountKeyFor(domain: string, company?: string): string {
  const d = normalizeDomain(domain);
  const c = normalizeCompanyName(company || "");
  return c ? `${d}#${c}` : d;
}

type Groupable = { domain: string; company?: string; rootKey?: string };

function coreToken(item: Groupable): string {
  const stored = (item.rootKey || "").trim();
  return stored || rootKeyFor(item.domain) || normalizeDomain(item.domain);
}

// Group accounts by BOTH the second-level domain label AND the company name — two
// accounts merge only when both match:
//   adani.com + adani.ae + adani.au, all company "Adani" → one account (same brand,
//     different TLD).
//   adani.com vs adanidefence.com vs adanipower.com → different labels → separate.
//   abb.com "ABB India" vs abb.com "ABB" → same label but different company → SEPARATE.
// We deliberately do NOT merge by shared prefix (that collapsed distinct brands).
export function groupAccountRows<T extends Groupable>(items: T[]): T[][] {
  const buckets = new Map<string, T[]>();
  for (let i = 0; i < items.length; i++) {
    const sld = coreToken(items[i]);
    const company = normalizeCompanyName(items[i].company || "");
    const key = sld && company ? `${sld}|${company}` : sld || company || `__row_${i}`;
    const arr = buckets.get(key);
    if (arr) arr.push(items[i]);
    else buckets.set(key, [items[i]]);
  }
  return [...buckets.values()];
}

const TLD_PRIORITY = [
  ".com", ".io", ".co", ".ai", ".org", ".net",
  ".bank.in", ".gov.in", ".co.in", ".net.in", ".org.in", ".ind.in", ".firm.in", ".gen.in", ".in",
  ".co.uk", ".com.au",
];

function tldRank(domain: string): number {
  for (let i = 0; i < TLD_PRIORITY.length; i++) {
    if (domain.endsWith(TLD_PRIORITY[i])) return i;
  }
  return TLD_PRIORITY.length;
}

export function pickDisplayDomain(domains: string[], pinned?: Set<string>): string {
  if (domains.length === 0) return "";
  if (pinned && pinned.size > 0) {
    const hit = [...domains].sort().find((d) => pinned.has(d));
    if (hit) return hit;
  }
  return [...domains].sort((a, b) => {
    const ca = rootKeyFor(a).length, cb = rootKeyFor(b).length;
    if (ca !== cb) return ca - cb;
    const ra = tldRank(a), rb = tldRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  })[0];
}

const DNC_NEGATIVES = new Set([
  "n", "no", "false", "0", "-", "—", "–", "na", "n/a", "none", "null", "off", "active", "ok",
]);

export function parseDncFlag(value: unknown): boolean {
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === "number") return value !== 0;
  const s = String(value ?? "").trim().toLowerCase();
  if (!s) return false;
  if (DNC_NEGATIVES.has(s)) return false;
  return true;
}
