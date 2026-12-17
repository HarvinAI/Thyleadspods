import { rangeOf } from "@/lib/enterprise/account-filters";
import { buyerModelOf, businessModels, sellsToList, sellsToMismatch } from "@/lib/enterprise/data-building-rules";
import { countryCode } from "@/lib/enterprise/countries";
import { geographyOf } from "@/lib/search/harvest-criteria";

export type FitIcp = {
  industries?: string[]; categories?: string[]; locations?: string[]; excludeLocations?: string[];
  sizeMin?: number | null; sizeMax?: number | null; customerProfile?: string; description?: string;
  lookalike?: { name?: string; terms?: string[] } | null;
};
export type FitContext = { sellsTo?: string; clients?: string; won?: string; products?: string; overview?: string; pitch?: string; leadTargets?: string };
export type FitAccount = { input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string>; buyer?: string; hqCountry?: string };
export type Fit = { score: number; confidence: "high" | "medium" | "low"; reason: string; passed: boolean };

const STOP = new Set(["and", "the", "for", "with", "from", "that", "this", "our", "your", "their", "are", "who", "what", "which", "into", "over", "across", "company", "companies", "services", "service", "solutions", "solution", "business", "businesses", "india", "global", "other", "based", "provider", "providers", "platform", "brands", "brand", "products", "product", "industry", "sector", "teams", "team", "large", "small", "mid", "size", "sized"]);
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|es|s|ing|ed)$/, "") : w);
const words = (s: unknown) => norm(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
const field = (a: FitAccount, k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();

function overlap(a: string[], b: Set<string>): number {
  if (a.length === 0 || b.size === 0) return 0;
  const uniq = Array.from(new Set(a));
  return uniq.filter((w) => b.has(w)).length / uniq.length;
}

function industryFit(icp: FitIcp, a: FitAccount): { pts: number; known: boolean; note: string } {
  const targets = [...(icp.industries || []), ...(icp.categories || [])].map(norm).filter(Boolean);
  const mine = [field(a, "industry"), field(a, "category")].map(norm).filter(Boolean);
  if (targets.length === 0) return { pts: 26, known: mine.length > 0, note: "" };
  if (mine.length === 0) return { pts: 14, known: false, note: "industry unknown" };
  if (mine.some((m) => targets.some((t) => m === t || m.includes(t) || t.includes(m)))) return { pts: 35, known: true, note: `in ${field(a, "industry") || field(a, "category")}, a target industry` };
  const tw = new Set(targets.flatMap(words));
  const share = Math.max(...mine.map((m) => overlap(words(m), tw)));
  if (share >= 0.5) return { pts: 28, known: true, note: `in ${field(a, "industry") || field(a, "category")}, close to your target industries` };
  if (share > 0) return { pts: 18, known: true, note: `in ${field(a, "industry") || field(a, "category")}, loosely related to your target industries` };
  return { pts: 4, known: true, note: `in ${field(a, "industry") || field(a, "category")}, outside your target industries` };
}

function sizeFit(icp: FitIcp, a: FitAccount): { pts: number; known: boolean; note: string } {
  const min = icp.sizeMin ?? null, max = icp.sizeMax ?? null;
  const text = field(a, "employee_count");
  const r = text ? rangeOf(text, "employees") : null;
  if (min == null && max == null) return { pts: 16, known: !!r, note: "" };
  if (!r) return { pts: 10, known: false, note: "size unknown" };
  const lo = min ?? 0, hi = max ?? Infinity, mid = (r.lo + r.hi) / 2;
  if (r.hi >= lo && r.lo <= hi) return { pts: 20, known: true, note: `${text} employees, inside your size range` };
  const off = mid < lo ? lo / Math.max(1, mid) : mid / Math.max(1, hi);
  if (off <= 2) return { pts: 10, known: true, note: `${text} employees, just outside your size range` };
  return { pts: 0, known: true, note: `${text} employees, outside your size range` };
}

function placeFit(icp: FitIcp, a: FitAccount): { pts: number; known: boolean; note: string } {
  const inc = (icp.locations || []).filter((l) => !/^any(where)?$/i.test(String(l).trim()));
  const exc = icp.excludeLocations || [];
  const loc = field(a, "location"), country = field(a, "country");
  const where = country && !norm(loc).includes(norm(country)) ? [loc, country].filter(Boolean).join(", ") : loc || country;
  const cc = a.hqCountry || countryCode(field(a, "country")) || countryCode(where.split(",").pop()?.trim() || "");
  const text = ` ${norm(where)} `;
  const hit = (names: string[]) => {
    if (names.length === 0) return false;
    const g = geographyOf(names);
    if (cc && g.countries.includes(cc)) return true;
    return g.places.some((p) => (p.cities || []).some((c) => norm(c) && text.includes(` ${norm(c)} `))) || names.some((n) => norm(n) && text.includes(` ${norm(n)} `));
  };
  if (!where && !cc) return { pts: inc.length ? 7 : 12, known: false, note: inc.length ? "location unknown" : "" };
  if (hit(exc)) return { pts: 0, known: true, note: `based in ${where || cc}, which you exclude` };
  if (inc.length === 0) return { pts: 12, known: true, note: "" };
  if (hit(inc)) return { pts: 15, known: true, note: `based in ${where || cc}` };
  return { pts: 2, known: true, note: `based in ${where || cc}, outside your target locations` };
}

function modelFit(ctx: FitContext, a: FitAccount): { pts: number; known: boolean; note: string } {
  const wanted = sellsToList(ctx.sellsTo);
  const researched = businessModels(field(a, "business_type"));
  const model = researched.length ? buyerModelOf(researched.join(",")) : buyerModelOf(a.buyer);
  if (wanted.length === 0) return { pts: 12, known: !!model, note: "" };
  if (!model) return { pts: 8, known: false, note: "" };
  if (sellsToMismatch(ctx.sellsTo, model)) return { pts: 0, known: true, note: `a ${model} company while you sell to ${wanted.join(" and ")}` };
  return { pts: 15, known: true, note: `sells ${model}, like your buyers` };
}

const B2B_WORDS = /\b(b2b|enterprises?|businesses|saas|software|api|platform|corporates?|clients|teams|workflow|automation|analytics|infrastructure|compliance|payroll|procurement|logistics|manufactur\w*|distribut\w*|wholesale)\b/;
const B2C_WORDS = /\b(consumers?|shoppers?|students?|patients?|families|parents|personal loans?|home loans?|gold loans?|insurance policies|retail investors|buy now|shop now|our stores?|outlets?|restaurants?)\b/;

function textFit(icp: FitIcp, ctx: FitContext, a: FitAccount): { pts: number; known: boolean; note: string } {
  const desc = [field(a, "description"), field(a, "specialties"), field(a, "category")].join(" ");
  const about = new Set(words([desc, field(a, "industry")].join(" ")));
  if (!desc.trim()) return { pts: 8, known: false, note: "" };
  const buyers = new Set([icp.customerProfile, icp.description, ...(icp.lookalike?.terms || []), ctx.leadTargets, ctx.clients, ctx.won].flatMap(words));
  const offer = new Set([ctx.overview, ctx.products, ctx.pitch].flatMap(words));
  const hitBuyers = Array.from(about).filter((w) => buyers.has(w)).length;
  const hitOffer = Array.from(about).filter((w) => offer.has(w)).length;
  const text = ` ${norm(desc)} `;
  const wantsB2B = sellsToList(ctx.sellsTo).includes("B2B");
  const b2b = B2B_WORDS.test(text), b2c = B2C_WORDS.test(text);
  let pts = 6 + Math.min(10, hitBuyers * 2.5) + Math.min(6, hitOffer * 1.5);
  if (wantsB2B) pts += b2b && !b2c ? 8 : b2c && !b2b ? -6 : 2;
  const note = hitBuyers >= 2 ? "what they do matches the customers you target" : "";
  return { pts: Math.max(0, Math.min(30, Math.round(pts))), known: true, note };
}

export function fitScore(icp: FitIcp, ctx: FitContext, a: FitAccount, passAt = 60): Fit {
  const parts = [industryFit(icp, a), sizeFit(icp, a), placeFit(icp, a), modelFit(ctx, a), textFit(icp, ctx, a)];
  const raw = parts.reduce((n, p) => n + p.pts, 0);
  const score = Math.max(0, Math.min(100, Math.round((raw * (100 / 115) - 64) * 2 + passAt)));
  const known = parts.filter((p) => p.known).length;
  const confidence = known >= 5 ? "high" : known >= 3 ? "medium" : "low";
  const good = parts.filter((p) => p.note && p.pts >= 15).map((p) => p.note);
  const bad = parts.filter((p) => p.note && p.pts < 15).map((p) => p.note);
  const lead = score >= 80 ? "Strong fit" : score >= passAt ? "Good fit" : score >= 40 ? "Partial fit" : "Weak fit";
  const ordered = score >= passAt ? [...good, ...bad] : [...bad, ...good];
  const reason = [`${lead}:`, ordered.join("; ") || "little is known about this company yet"].join(" ").replace(/\s+/g, " ").trim();
  return { score, confidence, reason: reason.endsWith(".") ? reason : `${reason}.`, passed: score >= passAt };
}
