import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";

export type LeadRef = { id: string; name: string; title: string };

function hash36(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h * 33) ^ input.charCodeAt(i)) >>> 0;
  return h.toString(36).toUpperCase().padStart(6, "0");
}

export function accountIdFor(rootKey: string): string {
  return `ACC-${hash36(`acct:${rootKey}`)}`;
}

export function leadIdFor(uniqueKey: string): string {
  return `LD-${hash36(`lead:${uniqueKey}`)}`;
}

function pick(extras: Record<string, string>, keys: string[]): string {
  for (const k of keys) { const v = (extras[k] || "").trim(); if (v) return v; }
  return "";
}

export type BuildResult = {
  accounts: number;
  leads: number;
  links: number;
  accountIds: Record<string, string>;
  leadLinksByDomain: Record<string, LeadRef[]>;
};

export async function buildAccountLeadLinks(projectId: string): Promise<BuildResult> {
  const [acc, ls] = await Promise.all([
    AccountsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<{ domain: string; dnc?: boolean; rootKey?: string }> }>(),
    LeadsSheet.findOne({ projectId }).select("rows").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }> }>(),
  ]);

  const accountIdByDomain = new Map<string, string>();
  const accountIds: Record<string, string> = {};
  for (const r of acc?.rows || []) {
    if (r.dnc) continue;
    const domain = normalizeDomain(r.domain);
    if (!domain || accountIdByDomain.has(domain)) continue;
    const id = accountIdFor(r.rootKey || rootKeyFor(domain));
    accountIdByDomain.set(domain, id);
    accountIds[domain] = id;
  }

  const docs: Array<{ projectId: string; accountId: string; accountDomain: string; leadId: string; leadRowId: string; name: string; title: string }> = [];
  const leadLinksByDomain: Record<string, LeadRef[]> = {};
  const seenLead = new Set<string>();

  for (const lr of ls?.rows || []) {
    const extras = lr.extras || {};
    const domain = normalizeDomain(pick(extras, ["website", "domain", "company_website", "url"]));
    if (!domain) continue;
    const accountId = accountIdByDomain.get(domain);
    if (!accountId) continue;
    const name = pick(extras, ["full_name", "name"]) || `${pick(extras, ["first_name"])} ${pick(extras, ["last_name"])}`.trim() || domain;
    const title = pick(extras, ["job_title", "title", "designation"]);
    const linkedin = pick(extras, ["contact_linkedin", "linkedin", "linkedin_url"]);
    const leadId = leadIdFor(`${domain}|${(linkedin || `${name}|${lr.id}`).toLowerCase()}`);
    if (seenLead.has(leadId)) continue;
    seenLead.add(leadId);
    docs.push({ projectId, accountId, accountDomain: domain, leadId, leadRowId: lr.id, name, title });
    (leadLinksByDomain[domain] ||= []).push({ id: lr.id, name, title });
  }

  await AccountLeadLink.deleteMany({ projectId });
  if (docs.length > 0) await AccountLeadLink.insertMany(docs, { ordered: false });
  await AccountsSheet.updateOne(
    { projectId },
    { $set: { accountIds, leadLinks: leadLinksByDomain, leadsMappedAt: new Date() } },
    { upsert: true },
  );

  return { accounts: accountIdByDomain.size, leads: (ls?.rows || []).length, links: docs.length, accountIds, leadLinksByDomain };
}
