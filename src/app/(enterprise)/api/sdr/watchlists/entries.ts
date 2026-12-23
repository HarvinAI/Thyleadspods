import type { SdrIdentity } from "@/lib/enterprise/sdr-scope";
import ProjectAccount from "@/lib/models/project-account";
import { normalizeScanDomain } from "@/lib/techscan";
import { countryName } from "@/lib/enterprise/countries";
import { criteriaFrom } from "@/lib/search/harvest-criteria";
import { searchSolr, solrConfigured } from "@/lib/search/solr";
import { capturedOf, itemsOf, listTypeOf, type CapturedItem, type WlDoc, type WlItem, type WlType } from "./shared";

export const MAX_ADD = 2000;
const MAX_CAPTURED = 8000;

const cut = (v: unknown, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function liKey(url: string): string {
  const m = String(url || "").match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m) return "";
  try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
}

export function itemOf(type: WlType, raw: Record<string, unknown>): { key: string; data: Record<string, unknown> } | null {
  if (type === "people") {
    const li = liKey(String(raw.linkedin || ""));
    const domain = cut(raw.companyDomain, 200);
    const companyDomain = domain ? normalizeScanDomain(domain) : "";
    const name = cut(raw.name, 160);
    const key = li || cut(raw.email, 200).toLowerCase() || (name && companyDomain ? `${name.toLowerCase()}@${companyDomain}` : "");
    if (!key) return null;
    return {
      key,
      data: {
        linkedin: li ? `https://www.linkedin.com/in/${encodeURIComponent(li)}/` : "", name, headline: cut(raw.headline), title: cut(raw.title, 200),
        company: cut(raw.company, 200), companyDomain, companyLinkedin: cut(raw.companyLinkedin, 300),
        location: cut(raw.location, 200), email: cut(raw.email, 200), phone: cut(raw.phone, 60), photo: /^https:\/\//i.test(String(raw.photo || "")) ? cut(raw.photo, 600) : "",
      },
    };
  }
  const domain = raw.domain ? normalizeScanDomain(String(raw.domain)) : "";
  if (!domain || !domain.includes(".")) return null;
  const tech = Array.isArray(raw.tech) ? Array.from(new Set(raw.tech.map((t) => cut(t, 80)).filter(Boolean))).slice(0, 300) : [];
  return {
    key: domain,
    data: {
      name: cut(raw.name, 200), knownFor: cut(raw.knownFor, 600), category: cut(raw.category, 120), subCategory: cut(raw.subCategory, 120),
      businessModel: cut(raw.businessModel, 120), appPresence: cut(raw.appPresence, 120), offlineStores: cut(raw.offlineStores, 120), region: cut(raw.region, 120), tech,
    },
  };
}

export type Added = { items: WlItem[]; captured: CapturedItem[]; added: number } | { error: string };

const rowsOf = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);

async function companyEntries(raw: Array<Record<string, unknown>>, projects: string[], have: Set<string>): Promise<{ items: WlItem[]; captured: CapturedItem[] }> {
  const wanted = new Map<string, { key: string; data: Record<string, unknown> }>();
  for (const r of raw) { const it = itemOf("accounts", { domain: r.domain, name: r.name }); if (it && !have.has(it.key)) wanted.set(it.key, it); }
  const now = new Date();
  const items: WlItem[] = [];
  const known = await ProjectAccount.find({ projectId: { $in: projects }, domain: { $in: Array.from(wanted.keys()) } }).select("projectId acctKey domain").lean<Array<{ projectId: string; acctKey?: string; domain: string }>>();
  for (const a of known) { if (!wanted.delete(a.domain)) continue; items.push({ projectId: a.projectId, acctKey: a.acctKey || a.domain, addedAt: now }); }
  const left = Array.from(wanted.keys());
  const facts = left.length && solrConfigured() ? await searchSolr({ ...criteriaFrom({}), onlyDomains: left }, 0, left.length).then((o) => o.hits).catch(() => []) : [];
  const factOf = new Map(facts.map((h) => [normalizeScanDomain(h.domain), h]));
  const captured = Array.from(wanted.values()).map((w) => {
    const h = factOf.get(w.key);
    return { key: w.key, addedAt: now, data: { ...w.data, name: w.data.name || h?.name || w.key, industry: h?.industry || "", country: countryName(h?.country || ""), employees: h?.employees ? String(h.employees) : "", source: "Harvin AI" } };
  });
  return { items, captured };
}

export async function entriesFrom(me: SdrIdentity, w: WlDoc | null, type: WlType, body: { companies?: unknown; people?: unknown }): Promise<Added> {
  if (w && listTypeOf(w) !== type) return { error: type === "people" ? "This watchlist is for companies. Pick a people watchlist." : "This watchlist is for people. Pick a company watchlist." };
  const raw = rowsOf(type === "people" ? body.people : body.companies);
  if (raw.length > MAX_ADD) return { error: `Add up to ${MAX_ADD.toLocaleString("en-US")} at a time.` };
  const old = w ? capturedOf(w) : [];
  const mine = w ? itemsOf(w, me) : [];
  const have = new Set([...old.map((c) => c.key), ...mine.map((i) => i.acctKey)]);
  const fresh: { items: WlItem[]; captured: CapturedItem[] } = { items: [], captured: [] };
  if (type === "people") {
    for (const r of raw) { const it = itemOf("people", r); if (it && !have.has(it.key)) { have.add(it.key); fresh.captured.push({ ...it, addedAt: new Date() }); } }
  } else Object.assign(fresh, await companyEntries(raw, w && !w.companyId ? [w.projectId || ""] : me.projectIds, have));
  if (old.length + fresh.captured.length > MAX_CAPTURED) return { error: "This watchlist is full. Create a new one." };
  return { items: [...mine, ...fresh.items], captured: [...old, ...fresh.captured], added: fresh.items.length + fresh.captured.length };
}
