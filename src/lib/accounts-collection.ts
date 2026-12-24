import AccountsSheet from "@/lib/models/accounts-sheet";
import ProjectAccount from "@/lib/models/project-account";
import { normalizeDomain, rootKeyFor, accountKeyFor } from "@/lib/accounts-domain";

type StoredRow = { domain: string; company: string; dnc: boolean; rootKey: string; extras?: Record<string, string> };
type LeadRef = { id: string; name: string; title: string };
type ColumnConfig = { key: string; label: string };

type ScoreKeys = {
  finalScore?: string;
  mau?: string;
  category?: string;
  subCategory?: string;
  addedOn?: string;
};

function detectScoreKeys(columns: ColumnConfig[], sampleExtras: Record<string, string>): ScoreKeys {
  const keys = new Set<string>([...columns.map((c) => c.key), ...Object.keys(sampleExtras || {})]);
  const labels = new Map<string, string>(columns.map((c) => [c.key, c.label]));
  const find = (patterns: RegExp[]): string | undefined => {
    for (const k of keys) {
      const label = labels.get(k) || "";
      for (const p of patterns) if (p.test(k) || p.test(label)) return k;
    }
    return undefined;
  };
  return {
    finalScore: find([/^final.?score$/i, /^total.?score$/i, /^score$/i]),
    mau: find([/\bmau\b/i, /monthly.?active/i, /active.?users/i, /website.?traffic/i, /monthly.?(website.?)?visits/i]),
    category: find([/^category$/i]),
    subCategory: find([/sub.?categor/i]),
    addedOn: find([/added.?on/i, /added.?date/i, /^added$/i, /created.?at/i]),
  };
}

const COMPARED = ["domain", "company", "rootKey", "dnc", "extras", "tags", "leadCount", "leadList", "verified", "junk", "inSheet", "leadDerived", "addedOn"] as const;

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.keys(v as Record<string, unknown>).filter((k) => k !== "_id").sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}

function fingerprint(d: Record<string, unknown>): string {
  return JSON.stringify({
    domain: String(d.domain || ""), company: String(d.company || ""), rootKey: String(d.rootKey || ""),
    dnc: !!d.dnc, verified: !!d.verified, junk: !!d.junk, inSheet: !!d.inSheet, leadDerived: !!d.leadDerived,
    leadCount: Number(d.leadCount) || 0, addedOn: String(d.addedOn || ""),
    tags: stable(Array.isArray(d.tags) ? d.tags : []), leadList: stable(Array.isArray(d.leadList) ? d.leadList : []), extras: stable(d.extras || {}),
  });
}

async function rebuildProjectAccountsInner(projectId: string): Promise<number> {
  const snapshot = await AccountsSheet.findOne({ projectId }).lean<{
    rows?: StoredRow[];
    leadDerivedRows?: StoredRow[];
    columns?: ColumnConfig[];
    accountTags?: Record<string, string[]>;
    leadLinks?: Record<string, LeadRef[]>;
    manualDnc?: string[];
    verifiedDomains?: string[];
    junkDomains?: string[];
    mandatoryColumns?: string[];
    rejectedRows?: Array<{ company?: string; domain: string; missing?: string[]; extras?: Record<string, string> }>;
    removedDomains?: string[];
  }>();
  if (!snapshot) {
    return 0;
  }

  const sheetRows = snapshot.rows || [];
  const sheetKeys = new Set(sheetRows.map((r) => accountKeyFor(r.domain, r.company)));
  const removed = new Set((snapshot.removedDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const derived = (snapshot.leadDerivedRows || []).filter((r) => !sheetKeys.has(accountKeyFor(r.domain, r.company)) && !removed.has(normalizeDomain(r.domain)));
  const derivedKeys = new Set(derived.map((r) => accountKeyFor(r.domain, r.company)));

  const valueForRow = (r: StoredRow, k: string): string =>
    k === "domain" ? (r.domain || "") : k === "company" ? (r.company || "") : String(r.extras?.[k] ?? "").trim();
  const mandatoryKeys = (snapshot.mandatoryColumns || []).map(String).filter(Boolean);
  const enforceKeys = mandatoryKeys.filter((k) => sheetRows.some((r) => valueForRow(r, k)));
  const hasMandatory = enforceKeys.length > 0;
  const meetsMandatory = (r: StoredRow): boolean => enforceKeys.every((k) => valueForRow(r, k));

  const rejectedSet = new Set((snapshot.rejectedRows || []).map((r) => normalizeDomain(r.domain)).filter(Boolean));
  const notRejected = (r: StoredRow): boolean => !rejectedSet.has(normalizeDomain(r.domain));

  const rows = [
    ...(hasMandatory ? sheetRows.filter(meetsMandatory) : sheetRows),
    ...derived,
  ].filter(notRejected);
  const columns = snapshot.columns || [];
  const tagsMap = snapshot.accountTags || {};
  const linksMap = snapshot.leadLinks || {};
  const manualDnc = new Set((snapshot.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const manualRoots = new Set(Array.from(manualDnc).map(rootKeyFor).filter(Boolean));
  const verified = new Set((snapshot.verifiedDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const junkSet = new Set((snapshot.junkDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));

  const keys = detectScoreKeys(columns, rows[0]?.extras || {});

  const leadsFor = (acctKey: string, domain: string): LeadRef[] => {
    const refs = linksMap[acctKey] || linksMap[domain] || linksMap[normalizeDomain(domain)];
    return Array.isArray(refs) ? refs : [];
  };
  const tagsFor = (domain: string): string[] => {
    const t = tagsMap[domain] || tagsMap[normalizeDomain(domain)];
    return Array.isArray(t) ? t : [];
  };

  const now = new Date();
  const ops = rows.map((r) => {
    const extras = r.extras || {};
    const acctKey = accountKeyFor(r.domain, r.company);
    const leadList = leadsFor(acctKey, r.domain);
    const leadCount = leadList.length;
    const root = rootKeyFor(r.domain) || (r.rootKey || "");
    const dnc = r.dnc
      || manualDnc.has(r.domain)
      || manualDnc.has(normalizeDomain(r.domain))
      || manualRoots.has(root);
    return {
      updateOne: {
        filter: { projectId, acctKey },
        update: {
          $set: {
            projectId,
            domain: r.domain,
            acctKey,
            company: r.company || "",
            rootKey: root || r.domain,
            dnc,
            extras,
            tags: tagsFor(r.domain),
            leadCount,
            leadList,
            verified: (verified.has(r.domain) || verified.has(normalizeDomain(r.domain))) && !dnc,
            junk: junkSet.has(r.domain) || junkSet.has(normalizeDomain(r.domain)),
            inSheet: sheetKeys.has(acctKey),
            leadDerived: derivedKeys.has(acctKey),
            addedOn: keys.addedOn ? String(extras[keys.addedOn] || "") : "",
            syncedAt: now,
          },
          $setOnInsert: { score: 0, importedAt: now },
        },
        upsert: true,
      },
    };
  });

  const existing = await ProjectAccount.find({ projectId }).select(`acctKey ${COMPARED.join(" ")}`).lean<Array<Record<string, unknown> & { acctKey?: string }>>();
  const stored = new Map(existing.map((e) => [String(e.acctKey || ""), fingerprint(e)]));
  const changed = ops.filter((o) => stored.get(o.updateOne.filter.acctKey) !== fingerprint(o.updateOne.update.$set));
  if (changed.length > 0) {
    const BATCH = 1000;
    for (let i = 0; i < changed.length; i += BATCH) {
      await ProjectAccount.bulkWrite(changed.slice(i, i + BATCH), { ordered: false });
    }
  }
  const currentKeys = new Set<string>(rows.map((r) => accountKeyFor(r.domain, r.company)));
  const stale = existing.map((e) => e.acctKey || "").filter((k) => k && !currentKeys.has(k));
  if (stale.length > 0) {
    if (hasMandatory) {
      await ProjectAccount.deleteMany({ projectId, acctKey: { $in: stale } });
    } else {
      await ProjectAccount.updateMany({ projectId, acctKey: { $in: stale } }, { $set: { inSheet: false } });
    }
  }
  if (rejectedSet.size > 0) {
    await ProjectAccount.deleteMany({ projectId, domain: { $in: Array.from(rejectedSet) } });
  }

  if (hasMandatory) {
    const incomplete = sheetRows.filter((r) => !meetsMandatory(r));
    const keptDomains = new Set(rows.map((r) => r.domain));
    const labelByKey = new Map(columns.map((c) => [c.key, c.label]));
    const rejectedMerged = new Map<string, { company: string; domain: string; missing: string[]; extras: Record<string, string> }>();
    for (const r of snapshot.rejectedRows || []) {
      if (r?.domain && !keptDomains.has(r.domain)) rejectedMerged.set(r.domain, { company: r.company || r.domain, domain: r.domain, missing: Array.isArray(r.missing) ? r.missing : [], extras: r.extras || {} });
    }
    for (const r of incomplete) {
      const missing = enforceKeys.filter((k) => !valueForRow(r, k)).map((k) => labelByKey.get(k) || k);
      rejectedMerged.set(r.domain, { company: r.company || r.domain, domain: r.domain, missing, extras: r.extras || {} });
    }
    const rejectedRows = Array.from(rejectedMerged.values());
    const needsRowRewrite = incomplete.length > 0;
    if (needsRowRewrite || rejectedRows.length !== (snapshot.rejectedRows || []).length) {
      const uniqueDomains = new Set(rows.map((r) => r.rootKey || rootKeyFor(r.domain) || r.domain)).size;
      const set: Record<string, unknown> = { rejectedRows };
      if (needsRowRewrite) {
        set.rows = rows;
        set["totals.uploaded"] = rows.length;
        set["totals.net"] = rows.length;
        set["totals.uniqueDomains"] = uniqueDomains;
      }
      await AccountsSheet.updateOne({ projectId }, { $set: set });
    }
  }
  return ops.length;
}

const rebuildLocks = new Map<string, Promise<number>>();

export function rebuildProjectAccounts(projectId: string): Promise<number> {
  const prev = rebuildLocks.get(projectId) || Promise.resolve(0);
  const next = prev.catch(() => 0).then(() => rebuildProjectAccountsInner(projectId));
  rebuildLocks.set(projectId, next);
  void next.catch(() => {}).finally(() => { if (rebuildLocks.get(projectId) === next) rebuildLocks.delete(projectId); });
  return next;
}

export async function ensureProjectAccounts(projectId: string): Promise<void> {
  const count = await ProjectAccount.estimatedDocumentCount();
  if (count === 0) {
    await rebuildProjectAccounts(projectId);
    return;
  }
  const has = await ProjectAccount.exists({ projectId });
  if (!has) await rebuildProjectAccounts(projectId);
}
