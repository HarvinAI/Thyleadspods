import { connectDB } from "@/lib/mongodb";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { normalizeDomain } from "@/lib/accounts-domain";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import { leadRowIdentity } from "@/lib/leads-sync";

function group<T extends { projectId: string }>(me: SdrIdentity, items: T[]): Map<string, T[]> {
  const allowed = new Set(me.projectIds);
  const out = new Map<string, T[]>();
  for (const it of items) {
    if (!it.projectId || !allowed.has(it.projectId)) continue;
    const list = out.get(it.projectId) || [];
    list.push(it);
    out.set(it.projectId, list);
  }
  return out;
}

function variants(domains: string[]): string[] {
  const set = new Set<string>();
  for (const d of domains) {
    const raw = String(d || "").trim();
    if (!raw) continue;
    set.add(raw);
    set.add(raw.toLowerCase());
    const n = normalizeDomain(raw);
    if (n) set.add(n);
  }
  return Array.from(set);
}

async function removeLeadRows(projectId: string, rowIds: string[]): Promise<number> {
  if (rowIds.length === 0) return 0;
  const before = await LeadsSheet.findOne({ projectId }).select("rows.id rows.extras").lean<{ rows?: Array<{ id: string; extras?: Record<string, string> }> } | null>();
  const want = new Set(rowIds);
  const doomed = (before?.rows || []).filter((r) => want.has(String(r.id)));
  const hit = doomed.map((r) => String(r.id));
  if (hit.length === 0) return 0;
  const identities = doomed.map((r) => leadRowIdentity(r.extras || {})).filter((k) => k && !k.startsWith("h:"));
  await LeadsSheet.updateOne({ projectId }, {
    $pull: { rows: { id: { $in: hit } } }, $inc: { "totals.uploaded": -hit.length },
    ...(identities.length ? { $addToSet: { removedLeadIdentities: { $each: identities } } } : {}),
  });
  await AccountLeadLink.deleteMany({ projectId, leadRowId: { $in: hit } });
  await AccountsSheet.updateOne({ projectId }, { $pull: { verifiedLeadRowIds: { $in: hit } } }).catch(() => undefined);
  return hit.length;
}

async function relink(projectIds: string[]): Promise<void> {
  for (const pid of projectIds) {
    await buildAccountLeadLinks(pid).catch(() => undefined);
    await rebuildProjectAccounts(pid).catch(() => 0);
  }
}

export async function countLeadsOfAccounts(me: SdrIdentity, items: Array<{ projectId: string; domain: string }>): Promise<number> {
  await connectDB();
  let n = 0;
  for (const [pid, list] of group(me, items)) {
    n += await AccountLeadLink.countDocuments({ projectId: pid, accountDomain: { $in: variants(list.map((i) => i.domain)) }, leadRowId: { $ne: "" } });
  }
  return n;
}

export async function deleteAccounts(me: SdrIdentity, items: Array<{ projectId: string; domain: string }>, alsoLeads: boolean): Promise<{ accounts: number; leads: number }> {
  return deleteAccountsGrouped(group(me, items), alsoLeads);
}

export async function deleteProjectAccounts(projectId: string, domains: string[], alsoLeads: boolean): Promise<{ accounts: number; leads: number }> {
  return deleteAccountsGrouped(new Map([[projectId, domains.map((domain) => ({ projectId, domain }))]]), alsoLeads);
}

export async function deleteProjectLeads(projectId: string, rowIds: string[]): Promise<number> {
  await connectDB();
  const n = await removeLeadRows(projectId, rowIds);
  if (n > 0) await relink([projectId]);
  return n;
}

export async function countProjectAccountLeads(projectId: string, domains: string[]): Promise<number> {
  await connectDB();
  return AccountLeadLink.countDocuments({ projectId, accountDomain: { $in: variants(domains) }, leadRowId: { $ne: "" } });
}

async function deleteAccountsGrouped(groups: Map<string, Array<{ projectId: string; domain: string }>>, alsoLeads: boolean): Promise<{ accounts: number; leads: number }> {
  await connectDB();
  let accounts = 0;
  let leads = 0;
  const touched: string[] = [];
  for (const [pid, list] of groups) {
    const domains = variants(list.map((i) => i.domain));
    if (domains.length === 0) continue;
    touched.push(pid);
    if (alsoLeads) {
      const links = await AccountLeadLink.find({ projectId: pid, accountDomain: { $in: domains } }).select("leadRowId").lean<Array<{ leadRowId?: string }>>();
      leads += await removeLeadRows(pid, Array.from(new Set(links.map((l) => String(l.leadRowId || "")).filter(Boolean))));
    }
    await AccountsSheet.updateOne({ projectId: pid }, {
      $pull: { rows: { domain: { $in: domains } }, leadDerivedRows: { domain: { $in: domains } }, verifiedDomains: { $in: domains } },
      $addToSet: { removedDomains: { $each: domains } },
    });
    const sheet = await AccountsSheet.findOne({ projectId: pid }).select("rows.domain").lean<{ rows?: Array<{ domain: string }> } | null>();
    if (sheet) await AccountsSheet.updateOne({ projectId: pid }, { $set: { "totals.uploaded": sheet.rows?.length || 0, "totals.net": sheet.rows?.length || 0 } });
    const res = await ProjectAccount.deleteMany({ projectId: pid, domain: { $in: domains } });
    accounts += res.deletedCount || 0;
  }
  await relink(touched);
  return { accounts, leads };
}

export async function deleteLeads(me: SdrIdentity, items: Array<{ projectId: string; id: string }>): Promise<number> {
  await connectDB();
  let removed = 0;
  const touched: string[] = [];
  for (const [pid, list] of group(me, items)) {
    const ids = list.map((i) => {
      const raw = String(i.id || "");
      return raw.startsWith(`${pid}:`) ? raw.slice(pid.length + 1) : raw;
    }).filter(Boolean);
    const n = await removeLeadRows(pid, ids);
    if (n > 0) touched.push(pid);
    removed += n;
  }
  await relink(touched);
  return removed;
}
