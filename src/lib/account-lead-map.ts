import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import Project from "@/lib/models/project";
import { normalizeDomain, normalizeCompanyName, accountKeyFor, rootKeyFor } from "@/lib/accounts-domain";

export type LeadRef = { id: string; code: string; name: string; title: string; email: string };

function pad(n: number): string {
  return String(n).padStart(3, "0");
}

// Short uppercase token derived from the client name, used in account codes:
// "Blackboard" -> "BL", "CleverTap" -> "CT", "Acme Corp" -> "AC".
export function clientToken(name: string): string {
  const words = (name || "").trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length === 0) return "CL";
  if (words.length === 1) {
    const caps = words[0].replace(/[^A-Z0-9]/g, "");
    if (caps.length >= 2) return caps.slice(0, 3).toUpperCase();
    return words[0].slice(0, 2).toUpperCase();
  }
  return words.map((w) => w[0]).join("").toUpperCase().slice(0, 3);
}

function pick(extras: Record<string, string>, keys: string[]): string {
  for (const k of keys) { const v = (extras[k] || "").trim(); if (v) return v; }
  return "";
}

function leadKeyFor(domain: string, extras: Record<string, string>, rowId: string): { key: string; name: string; title: string; email: string } {
  const name = pick(extras, ["full_name", "name"]) || `${pick(extras, ["first_name"])} ${pick(extras, ["last_name"])}`.trim() || domain;
  const title = pick(extras, ["job_title", "title", "designation"]);
  const email = pick(extras, ["email", "email_address", "work_email", "business_email", "personal_email"]).toLowerCase();
  const linkedin = pick(extras, ["contact_linkedin", "linkedin", "linkedin_url"]);
  const key = `${domain}|${(email || linkedin || `${name}|${rowId}`).toLowerCase()}`;
  return { key, name, title, email };
}

export type BuildResult = {
  accounts: number;
  leads: number;
  links: number;
  accountIds: Record<string, string>;
  leadLinksByDomain: Record<string, LeadRef[]>;
};

// Assigns stable, human-readable IDs:
//   account -> AC-<CLIENT>-NNN   (sequential per project, persisted)
//   lead    -> LD-NNN            (globally unique per project, numbered
//                                 account-by-account so an account owns a
//                                 contiguous range, e.g. Blackboard = LD-001..003)
// Codes are persisted in AccountsSheet (accountIds / leadCodes + counters) and
// REUSED on every rebuild, so adding/removing rows never renumbers existing IDs.
async function buildAccountLeadLinksInner(projectId: string): Promise<BuildResult> {
  const [acc, ls, project] = await Promise.all([
    AccountsSheet.findOne({ projectId }).select("rows accountIds leadCodes accountSeq leadSeq verifiedLeadRowIds leadStages rejectedRows").lean<{
      rows?: Array<{ domain: string; company?: string; dnc?: boolean; rootKey?: string }>;
      accountIds?: Record<string, string>;
      leadCodes?: Record<string, string>;
      accountSeq?: number;
      leadSeq?: number;
      verifiedLeadRowIds?: string[];
      leadStages?: Record<string, string>;
      rejectedRows?: Array<{ domain: string }>;
    }>(),
    LeadsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }> }>(),
    Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string }>(),
  ]);

  const token = clientToken(project?.clientName || "");
  // Domains rejected for missing mandatory columns must never be resurrected as an
  // account off the back of their leads — they stay out of Data Building entirely.
  const rejectedDomains = new Set((acc?.rejectedRows || []).map((r) => normalizeDomain(r.domain)).filter(Boolean));
  const prevAccountIds = (acc?.accountIds || {}) as Record<string, string>;
  const prevLeadCodes = (acc?.leadCodes || {}) as Record<string, string>;
  const verifiedRowIds = new Set((acc?.verifiedLeadRowIds || []).map((r) => String(r)).filter(Boolean));
  const leadStages = (acc?.leadStages || {}) as Record<string, string>;
  const seqOf = (code: string): number => { const m = /(\d+)\s*$/.exec(code || ""); return m ? Number(m[1]) : 0; };
  let accountSeq = Number(acc?.accountSeq || 0) || Object.values(prevAccountIds).reduce((mx, c) => Math.max(mx, seqOf(c)), 0);
  let leadSeq = Number(acc?.leadSeq || 0) || Object.values(prevLeadCodes).reduce((mx, c) => Math.max(mx, seqOf(c)), 0);

  // Number accounts by their identity (domain + company) in sheet order.
  const accountIds: Record<string, string> = {};                       // acctKey -> code
  const accountByKey = new Map<string, { code: string; domain: string; companyKey: string }>();
  const accountsByDomain = new Map<string, Array<{ acctKey: string; companyKey: string }>>();
  for (const r of acc?.rows || []) {
    if (r.dnc) continue;
    const domain = normalizeDomain(r.domain);
    if (!domain) continue;
    const acctKey = accountKeyFor(domain, r.company || "");
    if (accountByKey.has(acctKey)) continue;
    let code = prevAccountIds[acctKey] || prevAccountIds[domain];
    if (!code || !/^AC-/.test(code)) { accountSeq += 1; code = `AC-${token}-${pad(accountSeq)}`; }
    const companyKey = normalizeCompanyName(r.company || "");
    accountByKey.set(acctKey, { code, domain, companyKey });
    accountIds[acctKey] = code;
    const arr = accountsByDomain.get(domain) || [];
    arr.push({ acctKey, companyKey });
    accountsByDomain.set(domain, arr);
  }

  // Group leads under their account, matched by domain and disambiguated by company
  // only when a domain has more than one account (e.g. abb.com ABB vs ABB India).
  const leadsByAcctKey = new Map<string, Array<{ rowId: string; key: string; name: string; title: string; email: string }>>();
  const leadDerived = new Map<string, { domain: string; company: string }>();   // acctKey -> account created from a lead
  const seenKey = new Set<string>();
  for (const lr of ls?.rows || []) {
    const extras = lr.extras || {};
    // Prefer an explicit website/domain column; fall back to the email's domain so
    // a lead with only an email still maps to its account.
    let domain = normalizeDomain(pick(extras, ["website", "domain", "company_website", "company_domain", "url", "site"]));
    if (!domain) {
      const em = pick(extras, ["email", "email_address", "work_email", "business_email"]);
      const at = em.indexOf("@");
      if (at >= 0) domain = normalizeDomain(em.slice(at + 1));
    }
    if (!domain) continue;
    const leadCompany = pick(extras, ["company", "company_name", "account", "organization", "organisation", "account_name"]);
    const leadCompanyKey = normalizeCompanyName(leadCompany);
    const candidates = accountsByDomain.get(domain) || [];
    let acctKey: string | undefined;
    if (candidates.length === 1) acctKey = candidates[0].acctKey;
    else if (candidates.length > 1) acctKey = candidates.find((c) => c.companyKey && c.companyKey === leadCompanyKey)?.acctKey;
    // No account matches this lead's (domain + company) — create one from the lead,
    // unless the domain was rejected (missing mandatory columns): skip it entirely.
    if (!acctKey) {
      if (rejectedDomains.has(domain)) continue;
      acctKey = accountKeyFor(domain, leadCompany);
      if (!accountByKey.has(acctKey)) {
        let code = prevAccountIds[acctKey];
        if (!code || !/^AC-/.test(code)) { accountSeq += 1; code = `AC-${token}-${pad(accountSeq)}`; }
        accountByKey.set(acctKey, { code, domain, companyKey: leadCompanyKey });
        accountIds[acctKey] = code;
        const c = accountsByDomain.get(domain) || [];
        c.push({ acctKey, companyKey: leadCompanyKey });
        accountsByDomain.set(domain, c);
        leadDerived.set(acctKey, { domain, company: leadCompany });
      }
    }
    const { key, name, title, email } = leadKeyFor(domain, extras, lr.id);
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    const arr = leadsByAcctKey.get(acctKey) || [];
    arr.push({ rowId: lr.id, key, name, title, email });
    leadsByAcctKey.set(acctKey, arr);
  }

  // Preserve campaign tracking across the delete+reinsert below, keyed by the
  // stable lead code (LD-NNN) so launching a campaign survives every re-sync.
  const prevLinks = await AccountLeadLink.find({ projectId }).select("leadId campaignIds campaignNames inCampaignAt stage addedAt verified dnc").lean<{ leadId: string; campaignIds?: string[]; campaignNames?: Record<string, string>; inCampaignAt?: Date | null; stage?: string; addedAt?: Date | null; verified?: boolean; dnc?: boolean }[]>();
  const prevCampaignByCode = new Map(prevLinks.map((l) => [l.leadId, { campaignIds: l.campaignIds || [], campaignNames: l.campaignNames || {}, inCampaignAt: l.inCampaignAt || null, stage: l.stage || "icp_in_progress", addedAt: l.addedAt || null, verified: !!l.verified, dnc: !!l.dnc }]));
  const buildNow = new Date();

  // Number leads account-by-account (account order = numbering order above).
  const leadCodes: Record<string, string> = {};
  const docs: Array<{ projectId: string; accountId: string; accountDomain: string; leadId: string; leadRowId: string; name: string; title: string; email: string; campaignIds: string[]; campaignNames: Record<string, string>; inCampaignAt: Date | null; stage: string; addedAt: Date; verified: boolean; dnc: boolean }> = [];
  // leadLinks is keyed by acctKey (rebuildProjectAccounts reads it by acctKey).
  const leadLinksByDomain: Record<string, LeadRef[]> = {};
  for (const [acctKey, acct] of accountByKey) {
    for (const ld of leadsByAcctKey.get(acctKey) || []) {
      let code = prevLeadCodes[ld.key];
      if (!code || !/^LD-/.test(code)) { leadSeq += 1; code = `LD-${pad(leadSeq)}`; }
      leadCodes[ld.key] = code;
      const carry = prevCampaignByCode.get(code) || { campaignIds: [], campaignNames: {}, inCampaignAt: null, stage: "icp_in_progress", addedAt: null, verified: false, dnc: false };
      // stage from the persistent source-of-truth map (immune to this remap); fall back
      // to the carried stage for leads moved before the map existed.
      const stage = leadStages[ld.rowId] || carry.stage || "icp_in_progress";
      // The Verified DB IS the Final Lead List: a lead pushed to it (in the list) only
      // counts while it's still at the "final" stage — if it leaves the Final Lead List
      // it drops out of the Verified DB. Legacy verified leads (verified before the list
      // existed, so not in it) are kept as-is for backward compatibility. DNC never verified.
      const inList = verifiedRowIds.has(ld.rowId);
      const verified = ((inList && stage === "final") || (carry.verified && !inList)) && !carry.dnc;
      docs.push({ projectId, accountId: acct.code, accountDomain: acct.domain, leadId: code, leadRowId: ld.rowId, name: ld.name, title: ld.title, email: ld.email, ...carry, verified, stage, addedAt: carry.addedAt || buildNow });
      (leadLinksByDomain[acctKey] ||= []).push({ id: ld.rowId, code, name: ld.name, title: ld.title, email: ld.email });
    }
  }

  // Never empty the collection to refill it.
  //
  // This used to be deleteMany + insertMany, which leaves a project with NO links for the
  // length of the insert. Anything reading the leads tab in that window — a client hitting
  // refresh, another tab polling — saw zero leads, or a half-written count, and the number
  // appeared to flicker between 0, something wrong, and something right. The data was
  // never lost; the window was just observable.
  //
  // So: upsert every lead by its stable key, then delete only the keys that are genuinely
  // no longer present. The set is always complete from a reader's point of view, and the
  // delete is by explicit key rather than "anything I did not just touch", which cannot
  // mistake a concurrent write for a stale row.
  if (docs.length > 0) {
    await AccountLeadLink.bulkWrite(
      docs.map((d) => ({
        updateOne: {
          filter: { projectId, leadId: d.leadId },
          update: { $set: d },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  const liveIds = new Set(docs.map((d) => d.leadId));
  const staleIds = prevLinks.map((l) => l.leadId).filter((id) => !liveIds.has(id));
  if (staleIds.length > 0) {
    await AccountLeadLink.deleteMany({ projectId, leadId: { $in: staleIds } });
  }
  // Accounts created from leads (no matching account row) — persisted separately so
  // rebuildProjectAccounts can materialize them and an accounts-sheet re-sync (which
  // overwrites `rows`) doesn't wipe them.
  const leadDerivedRows = [...leadDerived.values()].map((d) => ({ domain: d.domain, company: d.company, rootKey: rootKeyFor(d.domain), dnc: false }));
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { accountIds, leadCodes, leadLinks: leadLinksByDomain, leadDerivedRows, accountSeq, leadSeq, leadsMappedAt: new Date() } },
    { upsert: true },
  );

  return { accounts: accountByKey.size, leads: docs.length, links: docs.length, accountIds, leadLinksByDomain };
}


/**
 * One rebuild per project at a time.
 *
 * Six places kick this off — a sheet sync, an upload, an edit, a stage change, a verify,
 * and the leads tab itself — and most do it fire-and-forget, so two runs overlapping is
 * ordinary rather than exceptional. Interleaved, one run's "these leads are gone" is
 * computed from a snapshot the other has already moved past, and it deletes rows that are
 * currently correct.
 *
 * Chaining rather than dropping the second call: a rebuild triggered by somebody saving
 * an edit has to actually happen, so it waits its turn instead of being discarded. Mirrors
 * how account rebuilds are serialised, for the same reason and after the same bug.
 */
const linkRebuildLocks = new Map<string, Promise<BuildResult>>();

export function buildAccountLeadLinks(projectId: string): Promise<BuildResult> {
  const prev = linkRebuildLocks.get(projectId);
  const next = (prev ? prev.catch(() => undefined) : Promise.resolve())
    .then(() => buildAccountLeadLinksInner(projectId));
  linkRebuildLocks.set(projectId, next);
  void next.catch(() => {}).finally(() => {
    if (linkRebuildLocks.get(projectId) === next) linkRebuildLocks.delete(projectId);
  });
  return next;
}
