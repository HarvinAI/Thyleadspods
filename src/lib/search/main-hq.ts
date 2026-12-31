import { sharedResult } from "@/lib/enterprise/shared-result";

type Page = { domain: string; name: string; country: string };
type Select = (p: URLSearchParams, timeoutMs: number) => Promise<Array<Record<string, unknown>>>;

const HOUR = 3600_000;
const GENERIC = new Set("the and for of inc llc llp ltd limited pvt private corp corporation company co group global international worldwide india indian usa uk technologies technology tech solutions solution services service software systems system digital labs lab consulting consultancy consultants business bank india online network networks media data cloud info center centre".split(" "));

const NOT_LOCAL = new Set(["ai", "co", "io", "me", "tv", "cc", "ws", "fm", "gg", "ly", "to", "sh", "vc", "ag", "la", "im", "st", "gl"]);

function localTo(domain: string, codes: string[]): boolean {
  const end = domain.toLowerCase().split(".").pop() || "";
  return end.length === 2 && !NOT_LOCAL.has(end) && codes.includes(end === "uk" ? "GB" : end.toUpperCase());
}

const plain = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

export function nameFitsDomain(name: string, domain: string): boolean {
  const labels = plain(domain).split(".");
  const host = labels.join("").replace(/[^a-z0-9]/g, "");
  const first = labels[0].replace(/[^a-z0-9]/g, "");
  const words = plain(name).replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length || !first) return false;
  const joined = words.join("");
  if (first.length >= 3 && joined.includes(first)) return true;
  if (joined.length >= 3 && host.includes(joined)) return true;
  if (words.some((w) => !GENERIC.has(w) && (w.length >= 3 ? host.includes(w) : w.length === 2 && first.startsWith(w)))) return true;
  const initials = words.map((w) => w[0]).join("");
  return [initials, words.filter((w) => !["and", "of", "the", "for"].includes(w)).map((w) => w[0]).join("")].some((x) => x.length >= 2 && (first === x || (x.length >= 3 && first.startsWith(x))));
}

const pageOf = (d: Record<string, unknown>): Page => ({ domain: String(d.domain_s || ""), name: String(d.name_s || ""), country: String(d.hq_country_s || "") });

export async function findElsewhere(codes: string[], select: Select): Promise<string[]> {
  const inside = codes.map((c) => `termfreq(hq_country_s,'${c}')`).join(",");
  const p = new URLSearchParams({ q: "*:*", fl: "domain_s,name_s,hq_country_s", rows: "300000", sort: "id asc", wt: "json", best: `emp_eff_i desc, if(or(${inside},0),1,0) desc`, here: `{!terms f=hq_country_s}${codes.join(",")}` });
  p.append("fq", "{!join from=domain_s to=domain_s v=$here cache=false}");
  p.append("fq", "{!collapse field=domain_s nullPolicy=ignore sort=$best cost=100}");
  p.append("fq", `{!frange l=1 u=1 cache=false cost=200}if(or(not(exists(hq_country_s)),${inside}),0,1)`);
  const largest = (await select(p, 60_000)).map(pageOf).filter((x) => x.domain && x.country && !localTo(x.domain, codes));
  const out = new Set(largest.filter((x) => nameFitsDomain(x.name, x.domain)).map((x) => x.domain));
  const unsure = largest.filter((x) => !out.has(x.domain)).map((x) => x.domain);
  const parts: string[][] = [];
  for (let i = 0; i < unsure.length; i += 1000) parts.push(unsure.slice(i, i + 1000));
  const settle = async (part: string[]) => {
    const q = new URLSearchParams({ q: "*:*", fl: "domain_s,name_s,hq_country_s", rows: "100000", sort: "emp_eff_i desc, id asc", wt: "json" });
    q.append("fq", `{!terms f=domain_s cache=false}${part.join(",")}`);
    const main = new Map<string, Page>();
    for (const x of (await select(q, 30_000)).map(pageOf)) if (x.country && !main.has(x.domain) && nameFitsDomain(x.name, x.domain)) main.set(x.domain, x);
    for (const x of main.values()) if (!codes.includes(x.country)) out.add(x.domain);
  };
  for (let i = 0; i < parts.length; i += 4) await Promise.all(parts.slice(i, i + 4).map(settle));
  return Array.from(out).sort();
}

export function elsewhereFor(countries: string[], places: Array<{ cc: string }>, select: Select): Promise<string[]> {
  const codes = Array.from(new Set([...countries, ...places.map((x) => x.cc)])).filter((x) => /^[A-Z]{2}$/.test(x)).sort();
  if (!codes.length) return Promise.resolve([]);
  return sharedResult(`xelsewhere1:${codes.join(",")}`, 24 * HOUR, 14 * 24 * HOUR, () => findElsewhere(codes, select));
}
