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

const MIN_PREFIX_LEN = 5;

type Groupable = { domain: string; company?: string; rootKey?: string };

function coreToken(item: Groupable): string {
  const stored = (item.rootKey || "").trim();
  return stored || rootKeyFor(item.domain) || normalizeDomain(item.domain);
}

export function groupAccountRows<T extends Groupable>(items: T[]): T[][] {
  const n = items.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    while (parent[x] !== r) { const nx = parent[x]; parent[x] = r; x = nx; }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const byCompany = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const c = normalizeCompanyName(items[i].company || "");
    if (!c) continue;
    const first = byCompany.get(c);
    if (first === undefined) byCompany.set(c, i);
    else union(i, first);
  }

  const byCore = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const c = coreToken(items[i]);
    if (!c) continue;
    const first = byCore.get(c);
    if (first === undefined) byCore.set(c, i);
    else union(i, first);
  }

  const sortedCores = [...byCore.keys()].sort();
  const stack: string[] = [];
  for (const core of sortedCores) {
    while (stack.length && !core.startsWith(stack[stack.length - 1])) stack.pop();
    const top = stack[stack.length - 1];
    if (top && top.length >= MIN_PREFIX_LEN) union(byCore.get(top)!, byCore.get(core)!);
    stack.push(core);
  }

  const buckets = new Map<number, T[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const arr = buckets.get(root);
    if (arr) arr.push(items[i]);
    else buckets.set(root, [items[i]]);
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
