import { harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { normalizeCompanyName } from "@/lib/accounts-domain";
import { FREE_EMAIL_DOMAINS } from "@/lib/pipeline-leads";
import {
  meetingAccountKey, meetingDomainOf, normMeetingDomain, type MeetingKey,
} from "@/lib/meeting-account-key";

// Meetings whose company is not an account in the project are looked up in the Harvest DB (master_companies):
// by the contact's work email domain first, then by company name when exactly one company carries that name.
// Returns meetingAccountKey -> company domain. Only the domain is returned; the account page reads the rest.
export async function resolveMeetingHarvest(rows: MeetingKey[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (rows.length === 0 || !harvestDbConfigured()) return out;

  const workDomain = (r: MeetingKey) => {
    const d = meetingDomainOf(r.email || "");
    return d && !FREE_EMAIL_DOMAINS.has(d) ? d : "";
  };
  const domains = Array.from(new Set(rows.map(workDomain).filter(Boolean)));
  const names = Array.from(new Set(rows.map((r) => normalizeCompanyName(r.companyName || "")).filter((k) => k.length >= 3)));

  const MC = await masterCompanies();
  const byDomain = new Set<string>();
  if (domains.length) {
    const hits = await MC.find({ domain: { $in: domains } }).select("domain").lean<Array<{ domain?: string }>>();
    for (const h of hits) { const d = normMeetingDomain(h.domain || ""); if (d) byDomain.add(d); }
  }

  const needName = rows.some((r) => { const d = workDomain(r); return !(d && byDomain.has(d)); });
  const byName = new Map<string, string>();
  if (needName && names.length) {
    const hits = await MC.find({ "corp.nameKey": { $in: names }, domain: { $nin: ["", null] } })
      .select("domain corp.nameKey").limit(names.length * 5)
      .lean<Array<{ domain?: string; corp?: { nameKey?: string } }>>();
    const ambiguous = new Set<string>();
    for (const h of hits) {
      const k = h.corp?.nameKey || "";
      const d = normMeetingDomain(h.domain || "");
      if (!k || !d) continue;
      if (byName.has(k) && byName.get(k) !== d) ambiguous.add(k);
      else byName.set(k, d);
    }
    for (const k of ambiguous) byName.delete(k);
  }

  for (const r of rows) {
    const d = workDomain(r);
    const found = (d && byDomain.has(d) ? d : "") || byName.get(normalizeCompanyName(r.companyName || "")) || "";
    if (found) out[meetingAccountKey(r)] = found;
  }
  return out;
}
