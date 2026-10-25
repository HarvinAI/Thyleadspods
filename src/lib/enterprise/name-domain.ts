import { connectDB } from "@/lib/mongodb";
import NameDomain from "@/lib/models/name-domain";
import ProjectAccount from "@/lib/models/project-account";
import { normalizeDomain } from "@/lib/accounts-domain";
import { nameKey } from "@/lib/enterprise/exclusions";

const compact = (s: string) => nameKey(s).replace(/\s+/g, "");
const MISS_TTL = 7 * 86_400_000;

async function suggest(name: string): Promise<string> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(name)}`, { signal: ctrl.signal }).finally(() => clearTimeout(t));
    if (!r.ok) return "";
    const list = (await r.json().catch(() => [])) as Array<{ name?: string; domain?: string }>;
    const want = compact(name);
    const hit = list.find((x) => compact(x.name || "") === want)
      || list.find((x) => compact(x.domain?.split(".")[0] || "") === want)
      || list.find((x) => compact(x.name || "").startsWith(want))
      || list[0];
    return normalizeDomain(hit?.domain || "");
  } catch {
    return "";
  }
}

export async function domainsForNames(names: string[], projectIds: string[]): Promise<Map<string, string>> {
  await connectDB();
  const out = new Map<string, string>();
  const keys = Array.from(new Set(names.map((n) => nameKey(n)).filter(Boolean)));
  if (keys.length === 0) return out;
  const cached = await NameDomain.find({ key: { $in: keys } }).lean<Array<{ key: string; domain: string; updatedAt?: Date }>>();
  const fresh = new Set<string>();
  for (const c of cached) {
    if (c.domain) { out.set(c.key, c.domain); fresh.add(c.key); }
    else if (c.updatedAt && Date.now() - new Date(c.updatedAt).getTime() < MISS_TTL) fresh.add(c.key);
  }
  let todo = keys.filter((k) => !fresh.has(k));
  if (todo.length && projectIds.length) {
    const own = await ProjectAccount.find({ projectId: { $in: projectIds }, company: { $exists: true, $ne: "" } }).select("company domain").limit(50000).lean<Array<{ company?: string; domain?: string }>>();
    const byKey = new Map<string, string>();
    for (const a of own) { const k = nameKey(a.company || ""); if (k && a.domain && !byKey.has(k)) byKey.set(k, normalizeDomain(a.domain)); }
    for (const k of todo) { const d = byKey.get(k); if (d) { out.set(k, d); await NameDomain.updateOne({ key: k }, { $set: { domain: d, source: "accounts" } }, { upsert: true }); } }
    todo = todo.filter((k) => !out.has(k));
  }
  const original = new Map(names.map((n) => [nameKey(n), n]));
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (k) => {
      const d = await suggest(original.get(k) || k);
      if (d) out.set(k, d);
      await NameDomain.updateOne({ key: k }, { $set: { domain: d, source: d ? "lookup" : "" } }, { upsert: true });
    }));
  }
  return out;
}
