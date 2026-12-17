import { RevealRecord } from "@/lib/models/reveal-credits";
import { contactKeyOf } from "@/lib/enterprise/reveal-rules";

type LeadLike = { accountDomain: string; input?: Record<string, string>; enriched?: Record<string, string> };

export async function fillRevealed<T extends LeadLike>(companyId: string, leads: T[]): Promise<T[]> {
  if (!companyId || leads.length === 0) return leads;
  const val = (l: LeadLike, k: string) => String(l.input?.[k] || l.enriched?.[k] || "").trim();
  const keyOf = (l: LeadLike) => contactKeyOf({
    name: val(l, "full_name") || `${val(l, "first_name")} ${val(l, "last_name")}`.trim(),
    linkedin: val(l, "linkedin_url"),
    domain: l.accountDomain,
  });
  const keys = Array.from(new Set(leads.filter((l) => !val(l, "email") || !val(l, "phone")).map(keyOf).filter(Boolean)));
  if (keys.length === 0) return leads;
  const recs = await RevealRecord.find({ companyId, contactKey: { $in: keys }, status: "revealed", value: { $nin: ["", null] } })
    .select("contactKey kind value").lean<Array<{ contactKey: string; kind: string; value: string }>>().catch(() => []);
  if (recs.length === 0) return leads;
  const got = new Map(recs.map((r) => [`${r.contactKey}|${r.kind}`, r.value]));
  for (const l of leads) {
    const key = keyOf(l);
    if (!key) continue;
    const email = !val(l, "email") ? got.get(`${key}|email`) : undefined;
    const phone = !val(l, "phone") ? got.get(`${key}|phone`) : undefined;
    if (email || phone) l.enriched = { ...(l.enriched || {}), ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
  }
  return leads;
}
