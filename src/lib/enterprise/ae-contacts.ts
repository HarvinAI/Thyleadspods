import { connectDB } from "@/lib/mongodb";
import Opportunity from "@/lib/models/opportunity";
import { loadAeMeetings, type AeMeeting } from "@/lib/enterprise/ae-meetings";
import type { AeIdentity } from "@/lib/enterprise/ae-scope";

export type AeKnownContact = {
  name: string; title: string; company: string; domain: string; email: string; phone: string;
  linkedin: string; industry: string; location: string; opportunityId: string;
};

export function normUrl(u: string): string {
  return String(u || "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "").replace(/\?.*$/, "");
}

export function normName(n: string): string {
  return String(n || "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
}

export function contactKeyOf(c: { email?: string; linkedin?: string; name?: string }): string {
  const email = String(c.email || "").toLowerCase().trim();
  if (email) return `email:${email}`;
  const url = normUrl(c.linkedin || "");
  if (url) return `li:${url}`;
  const name = normName(c.name || "");
  return name ? `name:${name}` : "";
}

export async function aeKnownContacts(me: AeIdentity, meetings?: AeMeeting[]): Promise<AeKnownContact[]> {
  await connectDB();
  const list = meetings || await loadAeMeetings(me);
  const opps = await Opportunity.find({ companyId: me.companyId, ownerEmail: me.email })
    .select("id company domain industry location contacts")
    .lean<Array<{ id: string; company?: string; domain?: string; industry?: string; location?: string; contacts?: Array<Record<string, string>> }>>();
  const out: AeKnownContact[] = [];
  for (const m of list) {
    if (!m.prospect && !m.email) continue;
    out.push({
      name: m.prospect, title: m.prospectTitle, company: m.company, domain: m.domain, email: m.email.toLowerCase(),
      phone: m.phone, linkedin: m.linkedin, industry: m.industry, location: m.location, opportunityId: m.opportunityId,
    });
  }
  for (const o of opps) {
    for (const c of o.contacts || []) {
      out.push({
        name: c.name || "", title: c.title || "", company: o.company || "", domain: o.domain || "", email: (c.email || "").toLowerCase(),
        phone: c.phone || "", linkedin: c.linkedin || "", industry: o.industry || "", location: o.location || "", opportunityId: o.id,
      });
    }
  }
  return out;
}

export function matchContact(known: AeKnownContact[], probe: { email?: string; linkedin?: string; name?: string; company?: string }): AeKnownContact | null {
  const email = String(probe.email || "").toLowerCase().trim();
  if (email) {
    const hit = known.find((k) => k.email && k.email === email);
    if (hit) return hit;
  }
  const url = normUrl(probe.linkedin || "");
  if (url) {
    const hit = known.find((k) => k.linkedin && normUrl(k.linkedin) === url);
    if (hit) return hit;
  }
  const name = normName(probe.name || "");
  if (name) {
    const company = normName(probe.company || "");
    const same = known.filter((k) => k.name && normName(k.name) === name);
    if (same.length === 1) return same[0];
    if (company) {
      const hit = same.find((k) => k.company && (normName(k.company).includes(company) || company.includes(normName(k.company))));
      if (hit) return hit;
    }
    if (same.length) return same[0];
  }
  return null;
}
