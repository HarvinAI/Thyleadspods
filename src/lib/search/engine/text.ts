const TOKEN = /[a-z0-9][a-z0-9.+#-]*/g;
const STOP = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "our", "that", "the", "their", "to", "we", "with", "you", "your", "us", "all", "more", "new", "best", "leading", "trusted", "innovative", "solutions", "services", "company", "companies", "platform", "customers", "clients", "global", "world", "help", "helps", "provide", "provides", "since", "founded", "team", "teams"]);
const LEGAL = /\b(private|pvt|limited|ltd|llp|llc|inc|incorporated|corp|corporation|co|gmbh|ag|sa|sas|srl|bv|plc|pty|pte|kk|oy|ab|as)\b\.?/g;

export const tokens = (s: string) => (String(s || "").toLowerCase().match(TOKEN) || []);
export const contentTokens = (s: string) => tokens(s).filter((t) => !STOP.has(t) && t.length > 1);

export function normName(s: string): string {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(LEGAL, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

export function levenshtein(a: string, b: string, cap = 99): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  if (Math.abs(m - n) > cap) return cap + 1;
  let prev = new Array<number>(n + 1), cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    let best = cur[0];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > cap) return cap + 1;
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

export function trigrams(s: string): string[] {
  const out = new Set<string>();
  const t = ` ${s} `;
  for (let i = 0; i + 3 <= t.length; i++) { const g = t.slice(i, i + 3); if (g.trim().length >= 2) out.add(g); }
  return [...out];
}

export function ftsPhrase(s: string): string {
  const clean = String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return clean ? `"${clean}"` : "";
}

export function ftsQuery(terms: string[]): string {
  return terms.map(ftsPhrase).filter(Boolean).join(" OR ");
}

export function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const SENIORITY: Array<[string, RegExp]> = [
  ["founder", /\b(co-?founder|founder|owner|proprietor)\b/i],
  ["c_level", /\b(ceo|cto|cfo|coo|cmo|cio|ciso|cpo|cro|chief|president|managing director|md)\b/i],
  ["vp", /\b(vp|vice president|svp|evp|avp)\b/i],
  ["head", /\b(head of|head,|head -|\bhead\b)\b/i],
  ["director", /\bdirector\b/i],
  ["manager", /\b(manager|lead|principal)\b/i],
];
export function seniorityOf(title: string): string {
  for (const [k, rx] of SENIORITY) if (rx.test(title || "")) return k;
  return title ? "staff" : "";
}
export const DECISION_MAKERS = ["founder", "c_level", "vp", "head", "director"];
