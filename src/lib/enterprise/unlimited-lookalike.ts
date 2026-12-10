import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { isDemoCompanyId } from "@/lib/enterprise/demo-company";

const UNLIMITED_LOOKALIKE_DOMAINS = new Set(["harvin.ai"]);
const TTL = 5 * 60_000;
const seen = new Map<string, { at: number; on: boolean }>();

export async function hasUnlimitedLookalikes(companyId: string | null | undefined): Promise<boolean> {
  const id = String(companyId || "");
  if (!id) return false;
  if (isDemoCompanyId(id)) return true;
  const hit = seen.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.on;
  await connectDB();
  const c = await EnterpriseCompany.findOne({ companyId: id }).select("domain").lean<{ domain?: string } | null>().catch(() => null);
  const domain = String(c?.domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  const on = UNLIMITED_LOOKALIKE_DOMAINS.has(domain);
  seen.set(id, { at: Date.now(), on });
  return on;
}
