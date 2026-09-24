import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import {
  meetingAccountKey, normMeetingDomain as normDomain, normMeetingCompany as normCompany,
  meetingDomainOf as domainOf, type MeetingKey,
} from "@/lib/meeting-account-key";

export { meetingAccountKey };
export type { MeetingKey };

function collect(rows: MeetingKey[]) {
  const emails = new Set<string>();
  const domains = new Set<string>();
  const companies = new Set<string>();
  for (const r of rows) {
    const e = (r.email || "").toLowerCase().trim();
    if (e) { emails.add(e); const d = domainOf(e); if (d) domains.add(d); }
    const c = normCompany(r.companyName || "");
    if (c) companies.add(c);
  }
  return { emails: [...emails], domains: [...domains], companies: [...companies] };
}

export async function resolveMeetingAccounts(projectId: string, rows: MeetingKey[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!projectId || rows.length === 0) return out;

  const { emails, domains, companies } = collect(rows);
  if (emails.length === 0 && companies.length === 0) return out;
  void companies;

  const [accounts, linksByEmail, linksByDomain] = await Promise.all([
    domains.length
      ? ProjectAccount.find({ projectId, domain: { $in: domains } }).select("domain company")
          .lean<Array<{ domain?: string; company?: string }>>()
      : Promise.resolve([] as Array<{ domain?: string; company?: string }>),

    emails.length
      ? AccountLeadLink.find({ projectId, email: { $in: emails } }).select("email accountDomain")
          .lean<Array<{ email?: string; accountDomain?: string }>>()
      : Promise.resolve([]),

    domains.length
      ? AccountLeadLink.find({ projectId, email: { $regex: `@(${domains.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, $options: "i" } })
          .select("email accountDomain").lean<Array<{ email?: string; accountDomain?: string }>>()
      : Promise.resolve([]),
  ]);

  const acctDomains = new Set(accounts.map((a) => normDomain(a.domain || "")).filter(Boolean));

  const byEmail = new Map<string, string>();
  for (const l of linksByEmail) {
    const e = (l.email || "").toLowerCase();
    const d = normDomain(l.accountDomain || "");
    if (e && d && !byEmail.has(e)) byEmail.set(e, d);
  }

  const byEmailDomain = new Map<string, string>();
  for (const l of linksByDomain) {
    const d = domainOf(l.email || "");
    const acct = normDomain(l.accountDomain || "");
    if (d && acct && !byEmailDomain.has(d)) byEmailDomain.set(d, acct);
  }

  const stillUnresolved: string[] = [];
  for (const r of rows) {
    const email = (r.email || "").toLowerCase().trim();
    const company = normCompany(r.companyName || "");
    const key = `${email}|${company}`;
    if (out[key]) continue;

    const d = domainOf(email);
    const resolved =
      (d && acctDomains.has(d) ? d : "") ||
      (email && byEmail.get(email)) ||
      (d && byEmailDomain.get(d)) ||
      "";

    if (resolved) out[key] = resolved;
    else if (company) stillUnresolved.push(company);
  }

  if (stillUnresolved.length > 0) {
    const want = new Set(stillUnresolved);
    const all = await ProjectAccount.find({ projectId }).select("domain company")
      .lean<Array<{ domain?: string; company?: string }>>();
    const byCompany = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const a of all) {
      const c = normCompany(a.company || "");
      const d = normDomain(a.domain || "");
      if (!c || !d || !want.has(c)) continue;
      if (byCompany.has(c) && byCompany.get(c) !== d) ambiguous.add(c);
      else byCompany.set(c, d);
    }
    for (const r of rows) {
      const email = (r.email || "").toLowerCase().trim();
      const company = normCompany(r.companyName || "");
      const key = `${email}|${company}`;
      if (out[key] || !company || ambiguous.has(company)) continue;
      const d = byCompany.get(company);
      if (d) out[key] = d;
    }
  }

  return out;
}
