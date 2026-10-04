import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import Project from "@/lib/models/project";
import { normalizeDomain, normalizeCompanyName, accountKeyFor, rootKeyFor } from "@/lib/accounts-domain";

export type LeadRef = { id: string; code: string; name: string; title: string; email: string };

function pad(n: number): string {
  return String(n).padStart(3, "0");
}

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
  const rejectedDomains = new Set((acc?.rejectedRows || []).map((r) => normalizeDomain(r.domain)).filter(Boolean));
  const prevAccountIds = (acc?.accountIds || {}) as Record<string, string>;
  const prevLeadCodes = (acc?.leadCodes || {}) as Record<string, string>;
  const verifiedRowIds = new Set((acc?.verifiedLeadRowIds || []).map((r) => String(r)).filter(Boolean));
  const leadStages = (acc?.leadStages || {}) as Record<string, string>;
  const seqOf = (code: string): number => { const m = /(\d+)\s*$/.exec(code || ""); return m ? Number(m[1]) : 0; };
  let accountSeq = Number(acc?.accountSeq || 0) || Object.values(prevAccountIds).reduce((mx, c) => Math.max(mx, seqOf(c)), 0);
  let leadSeq = Number(acc?.leadSeq || 0) || Object.values(prevLeadCodes).reduce((mx, c) => Math.max(mx, seqOf(c)), 0);

  const accountIds: Record<string, string> = {};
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

  const leadsByAcctKey = new Map<string, Array<{ rowId: string; key: string; name: string; title: string; email: string }>>();
  const leadDerived = new Map<string, { domain: string; company: string }>();
  const seenKey = new Set<string>();
  for (const lr of ls?.rows || []) {
    const extras = lr.extras || {};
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

  const prevLinks = await AccountLeadLink.find({ projectId }).select("leadId campaignIds campaignNames inCampaignAt stage addedAt verified dnc").lean<{ leadId: string; campaignIds?: string[]; campaignNames?: Record<string, string>; inCampaignAt?: Date | null; stage?: string; addedAt?: Date | null; verified?: boolean; dnc?: boolean }[]>();
  const prevCampaignByCode = new Map(prevLinks.map((l) => [l.leadId, { campaignIds: l.campaignIds || [], campaignNames: l.campaignNames || {}, inCampaignAt: l.inCampaignAt || null, stage: l.stage || "icp_in_progress", addedAt: l.addedAt || null, verified: !!l.verified, dnc: !!l.dnc }]));
  const buildNow = new Date();

  const leadCodes: Record<string, string> = {};
  const docs: Array<{ projectId: string; accountId: string; accountDomain: string; leadId: string; leadRowId: string; name: string; title: string; email: string; campaignIds: string[]; campaignNames: Record<string, string>; inCampaignAt: Date | null; stage: string; addedAt: Date; verified: boolean; dnc: boolean }> = [];
  const leadLinksByDomain: Record<string, LeadRef[]> = {};
  for (const [acctKey, acct] of accountByKey) {
    for (const ld of leadsByAcctKey.get(acctKey) || []) {
      let code = prevLeadCodes[ld.key];
      if (!code || !/^LD-/.test(code)) { leadSeq += 1; code = `LD-${pad(leadSeq)}`; }
      leadCodes[ld.key] = code;
      const carry = prevCampaignByCode.get(code) || { campaignIds: [], campaignNames: {}, inCampaignAt: null, stage: "icp_in_progress", addedAt: null, verified: false, dnc: false };
      const stage = leadStages[ld.rowId] || carry.stage || "icp_in_progress";
      const inList = verifiedRowIds.has(ld.rowId);
      const verified = ((inList && stage === "final") || (carry.verified && !inList)) && !carry.dnc;
      docs.push({ projectId, accountId: acct.code, accountDomain: acct.domain, leadId: code, leadRowId: ld.rowId, name: ld.name, title: ld.title, email: ld.email, ...carry, verified, stage, addedAt: carry.addedAt || buildNow });
      (leadLinksByDomain[acctKey] ||= []).push({ id: ld.rowId, code, name: ld.name, title: ld.title, email: ld.email });
    }
  }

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
  const leadDerivedRows = [...leadDerived.values()].map((d) => ({ domain: d.domain, company: d.company, rootKey: rootKeyFor(d.domain), dnc: false }));
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { accountIds, leadCodes, leadLinks: leadLinksByDomain, leadDerivedRows, accountSeq, leadSeq, leadsMappedAt: new Date() } },
    { upsert: true },
  );

  return { accounts: accountByKey.size, leads: docs.length, links: docs.length, accountIds, leadLinksByDomain };
}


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
