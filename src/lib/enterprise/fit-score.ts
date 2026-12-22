import { rangeOf } from "@/lib/enterprise/account-filters";
import { buyerModelOf, businessModels, sellsToList, sellsToMismatch, withoutAny } from "@/lib/enterprise/data-building-rules";
import { expandIndustries } from "@/lib/enterprise/industries";
import model from "@/lib/enterprise/fit-model.json";

export type FitIcp = {
  industries?: string[]; categories?: string[]; locations?: string[]; excludeLocations?: string[];
  sizeMin?: number | null; sizeMax?: number | null; customerProfile?: string; description?: string;
  lookalike?: { name?: string; terms?: string[] } | null;
};
export type FitContext = { sellsTo?: string; clients?: string; won?: string; lost?: string; products?: string; overview?: string; pitch?: string; leadTargets?: string };
export type FitAccount = { input?: Record<string, string>; enriched?: Record<string, string>; estimated?: Record<string, string>; buyer?: string; hqCountry?: string };
export type Fit = { score: number; confidence: "high" | "medium" | "low"; reason: string; passed: boolean };

const BASE = new Map(Object.entries(model.base as Record<string, number>));
const WORDS = new Map(Object.entries(model.words as Record<string, number>));
const IDF = new Map(Object.entries(model.idf as Record<string, number>));
const IDF_MAX = model.idfMax as number;

const STOP = new Set("and the for with from that this our your their are who what which into over across also more than all its they them has have been will can such was were not but one two via using use used new best top leading largest based help helps helping offer offers provide provides providing including include world worlds global company companies business businesses service services solution solutions product products platform team teams india indian private limited ltd pvt inc llc".split(" "));
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|es|s|ing|ed|ment|ers|er|al|ly)$/, "") : w);
const toks = (s: unknown) => norm(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
const field = (a: FitAccount, k: string) => String(a.input?.[k] || a.enriched?.[k] || a.estimated?.[k] || "").trim();
const num = (x: string) => { const n = Number(String(x).replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : 0; };
const idf = (w: string) => IDF.get(w) ?? IDF_MAX;

type Vec = Map<string, number>;
function vec(ws: string[]): Vec {
  const m: Vec = new Map();
  for (const w of ws) m.set(w, (m.get(w) || 0) + 1);
  let n = 0;
  for (const [w, c] of m) { const v = (1 + Math.log(c)) * idf(w); m.set(w, v); n += v * v; }
  n = Math.sqrt(n) || 1;
  for (const [w, v] of m) m.set(w, v / n);
  return m;
}
function cos(x: Vec, y: Vec): number {
  let s = 0;
  for (const [w, v] of x) { const u = y.get(w); if (u) s += u * v; }
  return s;
}

type Profile = { ctx: FitContext; inds: string[]; exp: string[]; expTok: Set<string>; want: Vec; offer: Vec; won: Vec; lost: Vec; wantSet: Set<string>; offSet: Set<string>; b2bOnly: boolean };
const profiles = new WeakMap<object, Profile>();
function profileOf(icp: FitIcp, ctx: FitContext): Profile {
  const hit = profiles.get(icp);
  if (hit && hit.ctx === ctx) return hit;
  const inds = withoutAny(icp.industries || []);
  const exp = inds.length ? expandIndustries(inds).map(norm) : [];
  const wantT = toks([icp.customerProfile, icp.description, (icp.categories || []).join(" "), inds.join(" "), ctx.leadTargets].join(" "));
  const offT = toks([ctx.overview, ctx.products, ctx.pitch].join(" "));
  const sells = sellsToList(ctx.sellsTo);
  const p: Profile = {
    ctx, inds: inds.map(norm), exp, expTok: new Set(exp.flatMap(toks)),
    want: vec(wantT), offer: vec(offT), wantSet: new Set(wantT), offSet: new Set(offT),
    b2bOnly: sells.length > 0 && !sells.some((x) => /b2c|d2c|consumer/i.test(x)),
    won: vec(toks([ctx.won, ctx.clients].join(" "))),
    lost: vec(toks(ctx.lost || "")),
  };
  profiles.set(icp, p);
  return p;
}

export function rankTerms(icp: FitIcp, ctx: FitContext, max = 16): string[] {
  const best = new Map<string, { word: string; weight: number }>();
  const add = (texts: Array<string | undefined>, factor: number) => {
    const words = norm(texts.filter(Boolean).join(" ")).split(" ").filter((w) => w.length > 2 && !STOP.has(w));
    const v = vec(words.map(stem));
    for (const word of words) {
      const k = stem(word);
      const weight = (v.get(k) || 0) * factor + (WORDS.get(k) || 0) * 0.02;
      if (weight > 0 && weight > (best.get(k)?.weight || 0)) best.set(k, { word, weight });
    }
  };
  add([icp.customerProfile, icp.description, ...(icp.categories || []), ...(icp.industries || []), ctx.leadTargets], 1);
  add([ctx.overview, ctx.products, ctx.pitch], 0.5);
  return [...best.values()].sort((a, b) => b.weight - a.weight).slice(0, max).map((x) => x.word);
}

const B2B = /\b(b2b|enterprises?|businesses|saas|software|api|platform|corporates?|clients|workflow|automation|analytics|infrastructure|compliance|procurement|logistics)\b/;
const B2C = /\b(consumers?|shoppers?|students?|patients?|families|parents|personal loans?|home loans?|retail investors|shop|stores?|outlets?|restaurants?)\b/;
const AGENCY = /\b(agency|consult\w*|outsourc\w*|staffing|recruit\w*|freelanc\w*)\b/;

export function fitScore(icpIn: FitIcp, ctxIn: FitContext, a: FitAccount, passAt = 60): Fit {
  const icp = icpIn || {}, ctx = ctxIn || {};
  const p = profileOf(icp, ctx);
  const ind = norm(field(a, "industry"));
  const indAny = p.inds.length === 0 ? 1 : 0;
  const indExact = !indAny && ind && p.inds.some((t) => ind === t || ind.includes(t) || t.includes(ind)) ? 1 : 0;
  const indExp = !indAny && ind && p.exp.some((t) => ind === t || ind.includes(t) || t.includes(ind)) ? 1 : 0;
  const indTok = !indAny && ind ? toks(ind).filter((w) => p.expTok.has(w)).length / Math.max(1, new Set(toks(ind)).size) : 0;
  const sizeText = field(a, "employee_count");
  const rr = sizeText ? rangeOf(sizeText, "employees") : null;
  const hasSize = icp.sizeMin != null || icp.sizeMax != null;
  const inSize = hasSize && rr ? (rr.hi >= (icp.sizeMin ?? 0) && rr.lo <= (icp.sizeMax ?? Infinity) ? 1 : 0) : 0;
  const outSize = hasSize && rr && !inSize ? 1 : 0;
  const researched = businessModels(field(a, "business_type"));
  const buyer = researched.length ? buyerModelOf(researched.join(",")) : buyerModelOf(a.buyer);
  const restrict = sellsToList(ctx.sellsTo).length > 0;
  const mBad = restrict && buyer && sellsToMismatch(ctx.sellsTo, buyer) ? 1 : 0;
  const mGood = restrict && buyer && !mBad ? 1 : 0;
  const desc = [field(a, "description"), field(a, "specialties")].join(" ");
  const dv = vec(toks([desc, field(a, "industry"), field(a, "category")].join(" ")));
  const hasDesc = desc.trim() ? 1 : 0;
  const text = ` ${norm(desc)} `;
  const mid = rr ? (Number.isFinite(rr.hi) ? (rr.lo + rr.hi) / 2 : rr.lo) : 0;
  const emp = rr ? Math.log10(1 + mid) / 5 : 0.3;
  const edge = mid < (icp.sizeMin ?? 0) ? (icp.sizeMin ?? 0) : (icp.sizeMax ?? mid);
  const sizeDist = outSize ? Math.min(3, Math.abs(Math.log10(1 + mid) - Math.log10(1 + edge))) : 0;
  const words = new Set(toks([desc, field(a, "industry")].join(" ")));
  let ovWant = 0, ovOff = 0;
  for (const w of words) { if (p.wantSet.has(w)) ovWant += idf(w); if (p.offSet.has(w)) ovOff += idf(w); }
  const yr = num(field(a, "founded_year"));
  const ct = norm(field(a, "company_type"));
  const simWant = cos(dv, p.want), simOffer = cos(dv, p.offer), simWon = cos(dv, p.won), simLost = cos(dv, p.lost);
  const b2b = B2B.test(text) ? 1 : 0, b2c = B2C.test(text) ? 1 : 0;
  const x: Record<string, number> = {
    bias: 1, indAny, indExact, indExp, indTok, inSize, outSize, mGood, mBad, simWant, simOffer, simWon, simLost, hasDesc, b2b, b2c, emp, fol: Math.log10(1 + num(field(a, "linkedin_followers"))) / 7,
    public: /public/.test(ct) ? 1 : 0, selfEmp: /self|sole|partner/.test(ct) ? 1 : 0, age: yr > 1800 ? Math.min(60, 2026 - yr) / 60 : 0.25,
    agency: AGENCY.test(text) ? 1 : 0, noInd: ind ? 0 : 1, noSize: rr ? 0 : 1, ovWant: Math.min(2, ovWant / 20), ovOff: Math.min(2, ovOff / 20),
    simWant2: Math.sqrt(simWant), b2cXb2b: p.b2bOnly && b2c && !b2b ? 1 : 0, sizeDist,
  };
  let raw = 0;
  for (const [k, w] of BASE) raw += w * (x[k] || 0);
  for (const w of words) raw += WORDS.get(w) || 0;
  const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;

  const known = [ind, rr, buyer, hasDesc].filter(Boolean).length;
  const confidence = known >= 4 ? "high" : known >= 2 ? "medium" : "low";
  const good: string[] = [], bad: string[] = [];
  const indLabel = field(a, "industry");
  if (!indAny && indLabel) { if (indExact || indExp) good.push(`in ${indLabel}, a target industry`); else bad.push(`in ${indLabel}, outside your target industries`); }
  if (hasSize && rr) (inSize ? good : bad).push(`${sizeText} employees, ${inSize ? "inside" : "outside"} your size range`);
  if (mBad) bad.push(`a ${buyer} company while you sell to ${sellsToList(ctx.sellsTo).join(" and ")}`);
  else if (mGood) good.push(`sells ${buyer}, like your buyers`);
  if (simWant >= 0.12 || simOffer >= 0.12) good.push("what they do matches the customers you target");
  else if (hasDesc && simLost >= 0.15) bad.push("looks like deals you have lost");
  else if (!hasDesc) bad.push("little is known about what they do");
  const lead = score >= 80 ? "Strong fit" : score >= passAt ? "Good fit" : score >= 40 ? "Partial fit" : "Weak fit";
  const parts = score >= passAt ? [...good, ...bad] : [...bad, ...good];
  return { score, confidence, reason: `${lead}: ${parts.join("; ") || "little is known about this company yet"}.`, passed: score >= passAt };
}

export function profileSimilarity(icpA: FitIcp, ctxA: FitContext, icpB: FitIcp, ctxB: FitContext): number {
  const join = (p: Profile) => { const m: Vec = new Map(p.want); for (const [w, v] of p.offer) m.set(w, (m.get(w) || 0) + v); return m; };
  const a = join(profileOf(icpA || {}, ctxA || {})), b = join(profileOf(icpB || {}, ctxB || {}));
  const len = (m: Vec) => Math.sqrt(Array.from(m.values()).reduce((s, v) => s + v * v, 0)) || 1;
  return cos(a, b) / (len(a) * len(b));
}
