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

/**
 * Second-level labels that are part of the suffix, not the brand: the "co" in co.uk,
 * the "bank" in bank.in. Only consulted under a two-letter country code, so google.com
 * is never mistaken for one.
 */
const SUFFIX_SECOND_LEVEL = new Set([
  "com", "net", "org", "gov", "edu", "ac", "co", "mil", "res", "gen", "ind", "firm",
  "nic", "bank", "me", "sch", "ltd", "plc", "asn", "id", "or", "ne",
]);

/**
 * The brand label in a domain — the one next to the public suffix.
 *
 * This used to take the FIRST label, which is the same thing right up until a domain
 * has a subdomain, and then it is somebody else's name entirely: `in.puma.com` read as
 * "in", and because a client's do-not-contact list is matched on this key, Puma was
 * silently marked Do-Not-Contact by a list entry meaning something else. The same slip
 * grouped `careers.a.com` and `careers.b.com` into one account.
 *
 * The intent is unchanged and still works: adani.com + adani.ae + adani.au are one brand,
 * while adani.com and adanipower.com stay apart.
 */
export function rootKeyFor(domain: string): string {
  const d = normalizeDomain(domain);
  if (!d) return "";
  const parts = d.split(".").filter(Boolean);
  if (parts.length === 0) return d;
  if (parts.length <= 2) return parts[0];
  const last = parts[parts.length - 1];
  const prev = parts[parts.length - 2];
  const twoLabelSuffix = last.length === 2 && SUFFIX_SECOND_LEVEL.has(prev);
  return (twoLabelSuffix ? parts[parts.length - 3] : prev) || parts[0];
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

// The identity of an account is its DOMAIN. Same website = same account, so the
// many subsidiary rows that share a domain (tatasteel.com "Tata Steel" / "Tata
// Steel BSL" / "Tata Steel Mining") collapse into ONE account instead of looking
// like duplicates. Different domains = different accounts (e.g. abb.com vs
// social.abb). (`company` is accepted but ignored, kept for call-site stability.)
export function accountKeyFor(domain: string, _company?: string): string {
  return normalizeDomain(domain);
}

type Groupable = { domain: string; company?: string; rootKey?: string };

function coreToken(item: Groupable): string {
  // Derived from the domain, not from the stored key: rows written before the brand
  // label was read correctly still carry the old first-label value, and trusting it
  // would keep them grouped the wrong way forever.
  return rootKeyFor(item.domain) || (item.rootKey || "").trim() || normalizeDomain(item.domain);
}

// Group accounts by their exact second-level domain label so different TLDs of the
// same brand share one row: adani.com + adani.ae + adani.au → one. adani.com vs
// adanidefence.com vs adanipower.com → separate (different labels). We do NOT merge
// by shared prefix or by company name.
export function groupAccountRows<T extends Groupable>(items: T[]): T[][] {
  const buckets = new Map<string, T[]>();
  for (let i = 0; i < items.length; i++) {
    const key = coreToken(items[i]) || `__row_${i}`;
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
