const GROUPS: string[][] = [
  ["domain", "website", "web site", "url", "site", "company website", "company domain", "company url", "web address", "homepage"],
  ["company name", "company", "organization", "organisation", "org", "account", "account name", "business name", "firm"],
  ["full name", "name", "contact name", "person name", "lead name", "prospect name", "contact"],
  ["first name", "firstname", "given name", "fname", "forename"],
  ["last name", "lastname", "surname", "lname", "family name"],
  ["email", "email address", "e mail", "work email", "business email", "mail", "email id"],
  ["secondary email", "personal email", "alternate email", "other email"],
  ["job title", "title", "designation", "position", "role", "job role"],
  ["phone number", "phone", "mobile", "mobile number", "contact number", "cell", "telephone", "direct dial", "phone no"],
  ["contact linkedin", "linkedin", "linkedin url", "linkedin profile", "profile url", "person linkedin"],
  ["company linkedin", "company linkedin url", "organization linkedin"],
  ["country", "company country", "hq country"],
  ["city", "company city", "hq city"],
  ["state", "company state", "region"],
  ["industry", "category", "category or segment", "segment", "vertical", "sector"],
  ["employee count", "employees", "employee size", "headcount", "company size", "no of employees", "number of employees"],
  ["annual revenue", "revenue", "turnover", "arr"],
  ["mau monthly active users", "mau", "monthly active users", "website traffic", "monthly visits", "monthly website visits"],
];

export function normHeader(s: string): string {
  return String(s || "").toLowerCase().replace(/\(optional\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const isTraffic = (s: string) => /\b(traffic|visits?)\b/.test(s);

function groupOf(n: string): number {
  return GROUPS.findIndex((g) => g.includes(n));
}

export function autoMatch(allTargets: string[], headers: string[], required: string[] = []): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  const req = new Set(required);
  const hn = headers.map((h) => ({ h, n: normHeader(h) }));
  const pick = (label: string, test: (n: string) => boolean) => {
    const hit = hn.find((x) => !used.has(x.h) && test(x.n));
    if (hit) { out[label] = hit.h; used.add(hit.h); }
    return !!hit;
  };
  for (const tier of [allTargets.filter((t) => req.has(t)), allTargets.filter((t) => !req.has(t))]) matchTier(tier);
  return out;

  function matchTier(targets: string[]) {
  for (const t of targets) {
    const n = normHeader(t);
    pick(t, (x) => x === n);
  }
  for (const t of targets) {
    if (out[t]) continue;
    const g = groupOf(normHeader(t));
    if (g >= 0) pick(t, (x) => groupOf(x) === g);
  }
  for (const t of targets) {
    if (out[t]) continue;
    const n = normHeader(t);
    if (n.length < 4) continue;
    pick(t, (x) => x.length >= 4 && isTraffic(x) === isTraffic(n) && (x.includes(n) || n.includes(x)));
  }
  }
}

export function applyHeaderMapping(rows: Record<string, unknown>[], mapping: Record<string, string>): Record<string, unknown>[] {
  const pairs = Object.entries(mapping || {}).filter(([to, from]) => to && from && to !== from);
  if (pairs.length === 0) return rows;
  return rows.map((r) => {
    const next: Record<string, unknown> = { ...r };
    for (const [to, from] of pairs) {
      if (!(from in r)) continue;
      next[to] = r[from];
      if (!pairs.some(([t]) => t === from)) delete next[from];
    }
    return next;
  });
}
