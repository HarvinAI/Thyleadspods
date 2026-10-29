import { sdrIdentity } from "@/lib/enterprise/sdr-scope";

export async function sdrDeniesProject(actor: string, projectId: string | null | undefined): Promise<boolean> {
  const a = String(actor || "").trim();
  if (!a) return false;
  const me = await sdrIdentity(a);
  if (!me) return false;
  return !me.projectIds.includes(String(projectId || ""));
}

export function sdrLinkedInCachePrefix(email: string): string {
  return `route:sdr-linkedin:v2:${String(email || "").toLowerCase()}:`;
}
