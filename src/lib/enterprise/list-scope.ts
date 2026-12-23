import { connectDB } from "@/lib/mongodb";
import { normalizeDomain } from "@/lib/accounts-domain";
import { BuildAccount, BuildRun } from "@/lib/models/build-run";

export async function openListIds(companyId: string, projects: string[], raw: unknown): Promise<string[]> {
  const asked = String(raw || "").split(",").map((s) => s.trim().slice(0, 80)).filter(Boolean).slice(0, 100);
  if (!asked.length) return [];
  await connectDB();
  const ids = (await BuildRun.distinct("id", { id: { $in: asked }, companyId, projectId: { $in: projects } })).map(String).sort();
  return ids.length ? ids : ["none"];
}

export async function listDomains(companyId: string, projects: string[], ids: unknown): Promise<Set<string> | null> {
  const picked = await openListIds(companyId, projects, ids);
  if (!picked.length) return null;
  const domains = await BuildAccount.distinct("domain", { companyId, runId: { $in: picked }, excluded: { $in: ["", null] } });
  return new Set(domains.map((d) => normalizeDomain(String(d || ""))).filter(Boolean));
}
