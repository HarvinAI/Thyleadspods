import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import {
  meetingAccountKey, normMeetingDomain as normDomain, normMeetingCompany as normCompany,
  meetingDomainOf as domainOf, type MeetingKey,
} from "@/lib/meeting-account-key";

export { meetingAccountKey };
export type { MeetingKey };

/**
 * Which account a meeting belongs to.
 *
 * Meeting Details linked a row to its account by taking the domain off the contact's
 * email and looking for an account with exactly that domain. That is right most of the
 * time and silently wrong the rest, because the address someone replies from is not a
 * reliable statement of which company they are. It broke for Vitu: the account is
 * vitu.com, the contact is shartwell@dmvdesk.com — Vitu runs DMVdesk — so the domain was
 * never found and the company name simply rendered as dead text, with no indication that
 * anything had failed.
 *
 * The same shape of failure applies to anyone replying from a personal address, from a
 * subsidiary, or after a rebrand, and to any meeting recorded without a contact email.
 *
 * So resolution is a sequence, strongest evidence first, and every step is an equality
 * check against data the project already holds:
 *
 *   1. the email's domain IS an account domain            — the original rule
 *   2. a LEAD with that exact email is linked to an account — Vitu/DMVdesk
 *   3. some lead at that email domain is linked to an account — their colleagues
 *   4. the meeting's company name IS an account's company   — no usable email at all
 *
 * Nothing here guesses: it never matches on a substring or a similar-looking name, so a
 * wrong link is not traded for a missing one.
 */

/** The meeting keys, reduced to the lookups they need. */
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

/**
 * Resolve each meeting to an account domain.
 *
 * Returns a map keyed by `email|company` (both lowercased) so the caller can look a row up
 * without re-deriving anything. Absent means genuinely no account — which the caller
 * should say, rather than rendering an inert name.
 */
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

  // Last resort, and only for rows nothing else could place. Company names have to be
  // compared normalised — "ABC Corp." and "ABC Corp" are the same company — and Mongo
  // cannot normalise inside the query, so the comparison happens here over two small
  // fields. Read only when there is actually something left to resolve.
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
      // Two accounts sharing a company name is not a link, it is a coin toss.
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
