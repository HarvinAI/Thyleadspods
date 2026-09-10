import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";
import { normalizeDomain } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

/**
 * Put domains on a project's do-not-contact list.
 *
 * Lifted out of the DNC route because a second caller needed it: a meeting that actually
 * happened means we are talking to that company now, so continuing to cold-email them is
 * a mistake nobody would make deliberately. Duplicating this would have meant a
 * hand-added DNC and an automatic one doing different amounts of work — the automatic one
 * quietly leaving the account verified and still campaignable.
 *
 * Adding to the list is four separate facts, and all of them have to move together:
 * the list itself, the account's own flag, its removal from the Verified DB, and its
 * leads' verification.
 */
export async function addDomainsToDnc(
  projectId: string,
  domains: string[],
  actor: string,
): Promise<{ added: string[]; total: number; manualDnc: string[] }> {
  const additions = Array.from(
    new Set(domains.map((d) => normalizeDomain(d)).filter(Boolean)),
  ).sort();
  if (additions.length === 0) {
    const doc = await AccountsSheet.findOne({ projectId }).select("manualDnc").lean<{ manualDnc?: string[] } | null>();
    const list = (doc?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean).sort();
    return { added: [], total: list.length, manualDnc: list };
  }

  const existingDoc = await AccountsSheet.findOne({ projectId })
    .select("manualDnc verifiedDomains verifiedLeadRowIds")
    .lean<{ manualDnc?: string[]; verifiedDomains?: string[]; verifiedLeadRowIds?: string[] } | null>();

  const already = new Set((existingDoc?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const fresh = additions.filter((d) => !already.has(d));
  // Nothing new to say. Returning early keeps a repeated save from rebuilding the whole
  // account collection every time somebody re-opens a meeting that is already done.
  if (fresh.length === 0) return { added: [], total: already.size, manualDnc: Array.from(already).sort() };

  const addSet = new Set(additions);
  const merged = Array.from(new Set([...already, ...additions])).sort();

  // A DNC account leaves the Verified DB: drop its domains from verifiedDomains and its
  // leads from verifiedLeadRowIds.
  const nextVerifiedDomains = (existingDoc?.verifiedDomains || [])
    .map((d) => normalizeDomain(d))
    .filter(Boolean)
    .filter((d) => !addSet.has(d));
  const dncLeadRows = new Set(
    (await AccountLeadLink.find({ projectId, accountDomain: { $in: additions } })
      .select("leadRowId")
      .lean<{ leadRowId?: string }[]>()).map((l) => String(l.leadRowId || "")),
  );
  const nextVerifiedLeadRowIds = (existingDoc?.verifiedLeadRowIds || [])
    .map((r) => String(r))
    .filter((r) => r && !dncLeadRows.has(r));

  await AccountsSheet.updateOne(
    { projectId },
    {
      $set: {
        manualDnc: merged,
        verifiedDomains: nextVerifiedDomains,
        verifiedLeadRowIds: nextVerifiedLeadRowIds,
        manualDncUpdatedAt: new Date(),
        manualDncUpdatedBy: String(actor || "").toLowerCase(),
      },
      $setOnInsert: { projectId, rows: [] },
    },
    { upsert: true },
  );

  // Immediate flags so the Verified DB reflects the change before the rebuild.
  await ProjectAccount.updateMany(
    { projectId, domain: { $in: additions } },
    { $set: { dnc: true, verified: false, verifiedAt: null, verifiedBy: "" } },
  ).catch(() => undefined);
  await AccountLeadLink.updateMany(
    { projectId, accountDomain: { $in: additions } },
    { $set: { verified: false } },
  ).catch(() => undefined);

  // A DNC'd domain that isn't already an account must still appear as one in Data
  // Building, so it is visible there rather than only on the DNC list.
  const existingDomains = new Set(
    (await ProjectAccount.find({ projectId, domain: { $in: additions } })
      .select("domain")
      .lean<{ domain?: string }[]>()).map((a) => normalizeDomain(a.domain || "")),
  );
  const toCreate = additions.filter((d) => d && !existingDomains.has(d));
  if (toCreate.length > 0) {
    const now = new Date();
    const companyFromDomain = (d: string) => {
      const base = d.replace(/^www\./, "").split(".")[0] || d;
      return base ? base.charAt(0).toUpperCase() + base.slice(1) : d;
    };
    await ProjectAccount.bulkWrite(
      toCreate.map((domain) => ({
        updateOne: {
          filter: { projectId, acctKey: domain },
          update: {
            $set: { projectId, domain, acctKey: domain, rootKey: domain, company: companyFromDomain(domain), dnc: true, verified: false, inSheet: false, syncedAt: now },
            $setOnInsert: { extras: {}, tags: [], leadCount: 0, leadList: [], score: 0, importedAt: now },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    ).catch(() => undefined);
  }

  void rebuildProjectAccounts(projectId).catch(() => {});
  return { added: fresh, total: merged.length, manualDnc: merged };
}
