import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";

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

export type MeetingKey = { email?: string; companyName?: string };

const normDomain = (d: string): string =>
  (d || "").toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

const normCompany = (s: string): string =>
  (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const domainOf = (email: string): string => normDomain((email || "").split("@")[1] || "");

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

  const [accounts, linksByEmail, linksByDomain] = await Promise.all([
    // Accounts are fetched by domain AND by company so steps 1 and 4 share one read.
    ProjectAccount.find({
      projectId,
      $or: [
        ...(domains.length ? [{ domain: { $in: domains } }] : []),
        ...(companies.length ? [{ company: { $in: companies.map((c) => new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")) } }] : []),
      ],
    }).select("domain company").lean<Array<{ domain?: string; company?: string }>>(),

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
  const byCompany = new Map<string, string>();
  for (const a of accounts) {
    const c = normCompany(a.company || "");
    const d = normDomain(a.domain || "");
    if (c && d && !byCompany.has(c)) byCompany.set(c, d);
  }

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
      (company && byCompany.get(company)) ||
      "";

    if (resolved) out[key] = resolved;
  }

  return out;
}

/** The key a caller uses to read the map back. Kept here so both sides cannot drift. */
export function meetingAccountKey(row: MeetingKey): string {
  return `${(row.email || "").toLowerCase().trim()}|${normCompany(row.companyName || "")}`;
}
