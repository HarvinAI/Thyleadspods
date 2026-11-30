import type { SiteText } from "@/lib/techscan/detect-pool";

// Rule-based keyword enrichment for master companies (no AI, no cost).
//  1. candidatesFor(): split each self-description field (site title/meta/headings/menu/JSON-LD + Blitz
//     specialties/about) into phrases at stopwords and punctuation (RAKE-style), normalise them, drop generic
//     marketing and navigation words and the company's own name, and weight each phrase by where it appears.
//  2. finalKeywords(): multiply that weight by how rare the phrase is across all companies (IDF from the
//     keyword_df collection), drop phrases most companies use ("platform", "software"), remove redundant ones,
//     keep the best KEEP. Candidates are stored, so keywords can be rebuilt later as the corpus grows.

export const KW_VERSION = 1;
export const KEEP = 15;
const MAX_CANDIDATES = 40;

type Blitz = { name?: string; domain?: string; about?: string; specialties?: string[]; industry?: string };
export type Candidate = { p: string; w: number };

// Where a phrase appears says how much it describes the company.
const FIELD_W: Record<string, number> = {
  title: 3, description: 3, ogTitle: 2, ogDescription: 2.5, siteName: 0, ldDescription: 3, ldNames: 3, ldTopics: 3,
  metaKeywords: 1.5, h1: 3, h2: 2, h3: 1, nav: 1.5, specialties: 3, about: 1.2, industry: 1,
};
// Fields whose items are already short phrases (taken whole when 1-4 words) rather than sentences.
const LIST_FIELDS = new Set(["ldNames", "ldTopics", "metaKeywords", "nav", "specialties"]);
// Fields where a single word stands on its own (a label or keyword, not a word lifted from a sentence).
const STANDALONE = new Set(["title", "h1", "ldNames", "ldTopics", "metaKeywords", "nav", "specialties", "industry"]);

const STOP = new Set(`a about above across after again against all almost along already also although always am among an and another any anyone
anything are around as at away back be became because become becomes been before being below best better between both but by can cannot
could did do does doing done down during each either else enough etc even ever every few for from further get gets getting give given go
going got had has have having he her here hers him his how however i if in into is it its itself just keep least less like made make makes
making many may me more most much must my near need needs never new next no nor not now of off often on once one only onto or other our ours
out over own per please put rather really same see seem several she should since so some still such take than that the their theirs them
then there these they this those through thus to together too toward towards under until up upon us use used uses using very via want was
we well were what whatever when where whether which while who whom whose why will with within without would yet you your yours yourself
everything everyone something someone anywhere everywhere let lets s t re ve ll d m`.split(/\s+/));

// Marketing, web and filler words: a phrase is split at them ("india largest food" -> "india", "food").
const BREAK = new Set(`leading leader leaders best top trusted official website site home homepage welcome world worldwide global innovative
innovation smart simple easy fast faster quick quality premium professional expert experts experience experienced excellence great amazing
powerful modern future next generation next-gen new-age one-stop complete comprehensive end-to-end seamless unique reliable affordable perfect
ultimate world-class award winning award-winning fastest largest biggest number value values mission vision story journey learn more read
click here now today free trial demo request started get start sign signup login log contact touch call email phone subscribe newsletter
download privacy policy terms conditions cookie cookies copyright rights reserved menu search close open toggle navigation skip content main
page pages section view all see explore discover find browse overview introduction resources resource blog blogs news press media careers
career jobs job events event webinar webinars faq faqs help support pricing plans plan about info information inc ltd llc pvt private limited
corp corporation group gmbh llp plc srl year years day days time times way ways thing things lot lots kind kinds part
grow growing growth build built building builder perform run running organize discuss evolving work works working include includes including
help helps helping manage managing enable enables enabling power powered powering simplify simplifies automate automates automated streamline
streamlines deliver delivers delivering transform transforms boost boosts scale scaling drive drives driving create creates creating connect
connects connecting unlock unlocks empower empowers empowering thousand thousands million millions billion level crafted designed made ready
right better good everything anything nothing chapter reflection clarity try chat meet place choose entered line bring ship moving
answer save smarter possible list cover beyond trust entire provide provides providing popular convert rely agree outcome matter win elevate
success engage offer offers offering stage lifetime supercharge understanding unify process stay reveal shared type size online reimagine
think thinking ready-made idea ideas turn possible imagine love loved join joined trusted-by hundred hundreds dozen dozens latest`.split(/\s+/));
// Broad nouns that are filler at the edge of a phrase but meaningful inside one ("customer data platform").
const WEAK = new Set("solution service product company business customer client team people partner user brand".split(" "));
const GENERIC = (t: string) => BREAK.has(t) || WEAK.has(t);

// Menu labels that every site has.
const GENERIC_NAV = new Set(["home", "about", "about us", "contact", "contact us", "blog", "careers", "login", "log in", "sign in", "sign up",
  "get started", "pricing", "resources", "partners", "support", "news", "press", "faq", "team", "our team", "events", "company", "solutions",
  "products", "services", "industries", "customers", "case studies", "request a demo", "book a demo", "demo", "learn more", "more", "menu",
  "investors", "leadership", "privacy", "terms", "help", "help center", "docs", "documentation", "community", "shop", "cart", "account", "english"]);

const KEEP_PLURAL = new Set(["saas", "paas", "iaas", "news", "analytics", "logistics", "sales", "payments", "ops", "devops", "mlops", "erp", "crm",
  "aws", "gps", "sms", "ads", "electronics", "pharmaceuticals", "cosmetics", "robotics", "telematics", "mechanics", "physics", "graphics",
  "economics", "genomics", "diagnostics", "biologics", "textiles", "chemicals", "metrics", "insights", "jeans", "glass", "gas", "class", "bus", "plus", "us"]);

function singular(w: string): string {
  if (w.length <= 3 || KEEP_PLURAL.has(w)) return w;
  if (/ies$/.test(w) && w.length > 4) return `${w.slice(0, -3)}y`;
  if (/(sses|shes|ches|xes)$/.test(w)) return w.slice(0, -2);
  if (/(ss|us|is|ics|ous)$/.test(w)) return w;
  return w.endsWith("s") ? w.slice(0, -1) : w;
}

// Lowercase tokens; "e-commerce" -> "ecommerce" (known short prefixes), other compounds stay hyphenated.
function tokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.'’-]*/gu) || []) {
    const t = raw.replace(/['’]s$/, "").replace(/[.'’-]+$/, "");
    if (!t) continue;
    if (/['’]/.test(t)) { out.push("'"); continue; } // contraction (we'll, don't): acts as a phrase break
    if (t.includes("-")) {
      // "e-commerce" -> "ecommerce"; other compounds stay one word ("usage-based", "real-time", "new-age")
      const parts = t.split("-").filter(Boolean);
      out.push(parts.length === 2 && /^(e|m|b2|i|x)$/.test(parts[0]) ? parts.join("") : parts.join("-"));
    } else out.push(t);
  }
  return out;
}

const LY_KEEP = new Set(["supply", "family", "italy", "assembly", "monopoly", "anomaly", "reply", "apply", "fly", "jewelry", "poultry", "pharmacy", "july"]);
const badToken = (t: string) => t.length < 2 || !/\p{L}/u.test(t) || (t.length > 4 && t.endsWith("ly") && !LY_KEEP.has(t)) || /^\d+([.,]\d+)?[kmb%]?$/.test(t) || /^(https?|www|com|net|org|io|in|co)$/.test(t) || t.includes("@") || /\.(com|net|org|io|in|co|ai|dev|app)$/.test(t);

// Text -> phrases of 1-3 words, split at punctuation, stopwords, marketing words and the company's own name.
// A run longer than 3 words is a sentence fragment: only high-weight fields (title, description, H1...) keep
// its 2-word windows, the rest drop it.
function phrases(text: string, whole: boolean, windows: boolean, breaks: (t: string) => boolean): string[][] {
  const out: string[][] = [];
  const chunks = String(text || "").split(/[|•·,;:!?()[\]{}"“”/\\]+|\s[-–—]\s|\.\s|\s&\s/);
  for (const chunk of chunks) {
    const toks = tokens(chunk);
    if (toks.length === 0) continue;
    if (whole && toks.length <= 3 && !toks.some((t) => badToken(t) || breaks(t)) && !STOP.has(toks[0]) && !STOP.has(toks[toks.length - 1])) { out.push(toks); continue; }
    let run: string[] = [];
    const flush = () => {
      if (run.length >= 1 && run.length <= 3) out.push(run);
      else if (run.length > 3 && windows) for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2));
      run = [];
    };
    for (const t of toks) {
      if (STOP.has(t) || badToken(t) || breaks(t)) flush();
      else run.push(t);
    }
    flush();
  }
  return out;
}

// A search term ("Payment Gateways", "E-commerce Platform") normalised the same way stored keywords are:
// lowercase, singular words, "e-commerce" -> "ecommerce", broad edge words trimmed ("payroll solution" -> "payroll").
// Returns the distinct forms to look up in keywords.list (the full phrase and its trimmed core).
export function keywordSearchKeys(term: string): string[] {
  const out = new Set<string>();
  const toks = tokens(term).filter((t) => t !== "'").map(singular);
  const full = toks.join(" ").trim();
  if (full.length >= 2) out.add(full);
  const core = [...toks];
  while (core.length && (WEAK.has(core[0]) || BREAK.has(core[0]))) core.shift();
  while (core.length && (WEAK.has(core[core.length - 1]) || BREAK.has(core[core.length - 1]))) core.pop();
  const c = core.join(" ").trim();
  if (c.length >= 2) out.add(c);
  return [...out];
}

function nameTokens(b: Blitz, site: SiteText | null): Set<string> {
  const s = new Set<string>();
  for (const src of [b.name || "", site?.siteName || "", (b.domain || "").split(".")[0]]) for (const t of tokens(src)) s.add(singular(t));
  return s;
}

export function candidatesFor(site: SiteText | null, b: Blitz): { candidates: Candidate[]; sources: string[] } {
  const fields: Array<[string, string[]]> = [];
  const sources: string[] = [];
  if (site && !site.parked) {
    sources.push("site");
    fields.push(["title", [site.title]], ["description", [site.description]], ["ogTitle", [site.ogTitle]], ["ogDescription", [site.ogDescription]],
      ["ldDescription", [site.ldDescription]], ["ldNames", site.ldNames], ["ldTopics", site.ldTopics], ["metaKeywords", site.metaKeywords],
      ["h1", site.h1], ["h2", site.h2], ["h3", site.h3], ["nav", site.nav.filter((x) => !GENERIC_NAV.has(x.toLowerCase().trim()))]);
  }
  if (b.specialties?.length || b.about) sources.push("blitz");
  fields.push(["specialties", b.specialties || []], ["about", [b.about || ""]], ["industry", [b.industry || ""]]);

  const own = nameTokens(b, site);
  const breaks = (t: string) => BREAK.has(t) || BREAK.has(singular(t)) || own.has(singular(t));
  const weight = new Map<string, number>();
  const fieldsSeen = new Map<string, number>();
  const strong = new Set<string>();
  for (const [field, values] of fields) {
    const w = FIELD_W[field] || 0;
    if (!w) continue;
    const inField = new Set<string>();
    for (const v of values) {
      for (const toks of phrases(v, LIST_FIELDS.has(field), w >= 2.5, breaks)) {
        const norm = toks.map(singular);
        // trim broad nouns at the edges ("payroll solution" -> "payroll"); drop if nothing is left
        while (norm.length && (WEAK.has(norm[0]) || BREAK.has(norm[0]))) norm.shift();
        while (norm.length && (WEAK.has(norm[norm.length - 1]) || BREAK.has(norm[norm.length - 1]))) norm.pop();
        if (norm.length === 0 || norm.every((t) => GENERIC(t) || own.has(t))) continue;
        if (new Set(norm).size < norm.length) continue; // "video video"
        const p = norm.join(" ");
        if (p.length < 3 || p.length > 40 || own.has(p)) continue;
        inField.add(p);
      }
    }
    for (const p of inField) {
      if (STANDALONE.has(field)) strong.add(p);
      weight.set(p, (weight.get(p) || 0) + w);
      fieldsSeen.set(p, (fieldsSeen.get(p) || 0) + 1);
    }
  }
  // A lone word lifted from a sentence is usually noise ("matter", "outcome"); keep it only when it stands on
  // its own somewhere (title, H1, a menu label, a specialty, a meta/JSON-LD keyword) or shows up in 2+ fields.
  for (const p of Array.from(weight.keys())) {
    if (p.includes(" ") || (fieldsSeen.get(p) || 0) >= 2 || strong.has(p)) continue;
    weight.delete(p);
  }
  const candidates = Array.from(weight, ([p, w]) => {
    const words = p.split(" ").length;
    // Specific multi-word phrases and phrases repeated across fields describe the company best.
    const score = w * (words >= 2 ? 1.25 : 1) * (1 + 0.15 * ((fieldsSeen.get(p) || 1) - 1));
    return { p, w: Math.round(score * 100) / 100 };
  }).sort((a, b) => b.w - a.w).slice(0, MAX_CANDIDATES);
  return { candidates, sources };
}

// df: in how many companies each phrase is a candidate; n: companies counted. Rare phrases are capped at
// MIN_DF so a one-off typo can't outrank a real keyword; phrases in more than COMMON of companies are dropped
// (once the corpus is big enough to tell) unless the company has too few others.
const MIN_DF = 3;
const COMMON = 0.04;
const MIN_CORPUS = 2000;

export function finalKeywords(cands: Candidate[], df: Map<string, number>, n: number): string[] {
  const corpus = Math.max(n, 1);
  const scored = cands.map((c) => {
    const d = df.get(c.p) || 1;
    const idf = Math.log(1 + corpus / Math.max(d, MIN_DF));
    return { p: c.p, s: c.w * idf, common: n >= MIN_CORPUS && d / corpus > COMMON };
  }).sort((a, b) => b.s - a.s);
  const pick = (allowCommon: boolean, out: string[], sets: Array<Set<string>>) => {
    for (const c of scored) {
      if (out.length >= KEEP) break;
      if (out.includes(c.p) || (c.common && !allowCommon)) continue;
      const toks = new Set(c.p.split(" "));
      // Skip a phrase whose words are all inside one already kept ("payroll" after "payroll software").
      if (sets.some((s) => [...toks].every((t) => s.has(t)))) continue;
      out.push(c.p);
      sets.push(toks);
    }
  };
  const out: string[] = [];
  const sets: Array<Set<string>> = [];
  pick(false, out, sets);
  if (out.length < 5) pick(true, out, sets);
  return out;
}
