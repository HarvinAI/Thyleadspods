export type MoreField = { key: string; label: string; multi?: boolean };

export const LEAD_MORE_FIELDS: MoreField[] = [
  { key: "last_company", label: "Previous Company" },
  { key: "last_title", label: "Previous Title" },
  { key: "headline", label: "Headline" },
  { key: "job_change", label: "Recent Job Change" },
  { key: "current_role_since", label: "In Current Role Since" },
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

export function moreMatcher(get: (param: string) => string | null | undefined) {
  const wanted = LEAD_MORE_FIELDS.map((f) => ({ key: f.key, vals: splitVals(get(moreParam(f.key))) })).filter((w) => w.vals.length);
  if (!wanted.length) return null;
  return (value: (key: string) => string) => wanted.every((w) => {
    const have = String(value(w.key) || "").toLowerCase();
    return !!have && w.vals.some((x) => have.includes(x));
  });
}

export function moreOptions<T>(rows: T[], value: (row: T, key: string) => string, limit = 200): Record<string, Array<{ value: string; count: number }>> {
  const out: Record<string, Array<{ value: string; count: number }>> = {};
  for (const f of LEAD_MORE_FIELDS) {
    const counts = new Map<string, { value: string; count: number }>();
    for (const r of rows) {
      const raw = String(value(r, f.key) || "").trim();
      if (!raw) continue;
      for (const part of f.multi ? partsOf(raw) : [raw]) {
        const k = part.toLowerCase();
        const hit = counts.get(k);
        if (hit) hit.count += 1; else counts.set(k, { value: part, count: 1 });
      }
    }
    out[f.key] = Array.from(counts.values()).sort((a, b) => b.count - a.count).slice(0, limit);
  }
  return out;
}
