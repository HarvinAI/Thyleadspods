import ProjectAccount from "@/lib/models/project-account";
import AccountLeadLink from "@/lib/models/account-lead-link";

export type LegacyUpload = { batchId: string; uploadedAt: Date; added: number };

const PREFIX = "legacy_";

export function legacyBatchId(projectId: string, at: Date): string {
  return `${PREFIX}${projectId}_${at.getTime()}`;
}

export function parseLegacyBatchId(batchId: string): { projectId: string; at: Date } | null {
  if (!batchId.startsWith(PREFIX)) return null;
  const rest = batchId.slice(PREFIX.length);
  const cut = rest.lastIndexOf("_");
  if (cut <= 0) return null;
  const ms = Number(rest.slice(cut + 1));
  if (!Number.isFinite(ms)) return null;
  return { projectId: rest.slice(0, cut), at: new Date(ms) };
}

export async function legacyAccountUploads(projectId: string, before: Date | null, limit: number): Promise<LegacyUpload[]> {
  const importedAt: Record<string, unknown> = { $ne: null };
  if (before) importedAt.$lt = before;
  const groups = await ProjectAccount.aggregate<{ _id: Date; n: number }>([
    { $match: { projectId, leadDerived: { $ne: true }, importedAt } },
    { $group: { _id: "$importedAt", n: { $sum: 1 } } },
    { $sort: { _id: -1 } },
    { $limit: limit },
  ]);
  return groups.map((g) => ({ batchId: legacyBatchId(projectId, g._id), uploadedAt: g._id, added: g.n }));
}

export async function legacyAddedKeys(projectId: string, at: Date): Promise<string[]> {
  const rows = await ProjectAccount.find({ projectId, importedAt: at, leadDerived: { $ne: true } })
    .select("acctKey").lean<{ acctKey?: string }[]>();
  return rows.map((r) => r.acctKey || "").filter(Boolean);
}

const LEADS_PREFIX = "legacyleads_";

export function parseLegacyLeadsBatchId(batchId: string): { projectId: string; at: Date } | null {
  if (!batchId.startsWith(LEADS_PREFIX)) return null;
  const rest = batchId.slice(LEADS_PREFIX.length);
  const cut = rest.lastIndexOf("_");
  if (cut <= 0) return null;
  const ms = Number(rest.slice(cut + 1));
  if (!Number.isFinite(ms)) return null;
  return { projectId: rest.slice(0, cut), at: new Date(ms) };
}

export async function legacyLeadUploads(projectId: string, before: Date | null, limit: number): Promise<LegacyUpload[]> {
  const addedAt: Record<string, unknown> = { $ne: null };
  if (before) addedAt.$lt = before;
  const groups = await AccountLeadLink.aggregate<{ _id: Date; n: number }>([
    { $match: { projectId, addedAt } },
    { $group: { _id: "$addedAt", n: { $sum: 1 } } },
    { $sort: { _id: -1 } },
    { $limit: limit },
  ]);
  return groups.map((g) => ({ batchId: `${LEADS_PREFIX}${projectId}_${new Date(g._id).getTime()}`, uploadedAt: g._id, added: g.n }));
}

export async function legacyLeadRowIds(projectId: string, at: Date): Promise<string[]> {
  const rows = await AccountLeadLink.find({ projectId, addedAt: at }).select("leadRowId").lean<{ leadRowId?: string }[]>();
  return rows.map((r) => r.leadRowId || "").filter(Boolean);
}
