export type MoreField = { key: string; label: string; multi?: boolean; from?: string[]; buckets?: string[] };

export const TENURE_BUCKETS = ["Less than 3 months", "3 to 6 months", "6 to 12 months", "1 to 2 years", "3 to 5 years", "6 to 10 years", "More than 10 years"];

export function tenureBucket(since: string, now = Date.now()): string {
  const t = Date.parse(String(since || "").trim());
  if (!Number.isFinite(t) || t > now) return "";
  const months = (now - t) / (30.4375 * 86_400_000);
  const years = Math.floor(months / 12);
  if (months < 3) return TENURE_BUCKETS[0];
  if (months < 6) return TENURE_BUCKETS[1];
  if (months < 12) return TENURE_BUCKETS[2];
  if (years <= 2) return TENURE_BUCKETS[3];
  if (years <= 5) return TENURE_BUCKETS[4];
  if (years <= 10) return TENURE_BUCKETS[5];
  return TENURE_BUCKETS[6];
}

export const LEAD_MORE_FIELDS: MoreField[] = [
  { key: "last_company", label: "Previous Company" },
  { key: "last_title", label: "Previous Title" },
  { key: "headline", label: "Headline" },
  { key: "years_in_company", label: "Years in current company", from: ["company_since", "current_role_since"], buckets: TENURE_BUCKETS },
  { key: "years_in_role", label: "Years in current role", from: ["current_role_since"], buckets: TENURE_BUCKETS },
  { key: "person_city", label: "Lead City" },
  { key: "person_state", label: "Lead State" },
  { key: "person_country", label: "Lead Country" },
  { key: "education", label: "Education", multi: true },
  { key: "skills", label: "Skills", multi: true },
  { key: "certifications", label: "Certifications", multi: true },
];

export const MORE_PREFIX = "x_";
export const moreParam = (key: string) => `${MORE_PREFIX}${key}`;

const splitVals = (v: string | null | undefined) => String(v || "").split("|").map((x) => x.trim().toLowerCase()).filter(Boolean);
const partsOf = (v: string) => v.split(/[,;|•\n]+/).map((x) => x.trim()).filter(Boolean);

export function activeMoreFields(get: (param: string) => string | null | undefined): MoreField[] {
  return LEAD_MORE_FIELDS.filter((f) => splitVals(get(moreParam(f.key))).length > 0);
}

export function moreValue(f: MoreField, value: (key: string) => string): string {
  if (!f.from) return String(value(f.key) || "");
  const src = f.from.map((k) => String(value(k) || "").trim()).find(Boolean) || "";
  return f.buckets ? tenureBucket(src) : src;
}

export function moreMatcher(get: (param: string) => string | null | undefined) {
  const wanted = LEAD_MORE_FIELDS.map((f) => ({ f, vals: splitVals(get(moreParam(f.key))) })).filter((w) => w.vals.length);
  if (!wanted.length) return null;
  return (value: (key: string) => string) => wanted.every((w) => {
    const have = moreValue(w.f, value).toLowerCase();
    return !!have && w.vals.some((x) => (w.f.buckets ? have === x : have.includes(x)));
  });
}

export function moreOptions<T>(rows: T[], value: (row: T, key: string) => string, limit = 200): Record<string, Array<{ value: string; count: number }>> {
  const out: Record<string, Array<{ value: string; count: number }>> = {};
  for (const f of LEAD_MORE_FIELDS) {
    const counts = new Map<string, { value: string; count: number }>();
    for (const r of rows) {
      const raw = moreValue(f, (k) => value(r, k)).trim();
      if (!raw) continue;
      for (const part of f.multi ? partsOf(raw) : [raw]) {
        const k = part.toLowerCase();
        const hit = counts.get(k);
        if (hit) hit.count += 1; else counts.set(k, { value: part, count: 1 });
      }
    }
    const list = Array.from(counts.values());
    out[f.key] = f.buckets
      ? f.buckets.map((b) => ({ value: b, count: counts.get(b.toLowerCase())?.count || 0 }))
      : list.sort((a, b) => b.count - a.count).slice(0, limit);
  }
  return out;
}
