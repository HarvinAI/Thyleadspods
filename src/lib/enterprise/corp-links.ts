import { Types } from "mongoose";
import { connectHarvestDB, harvestDbConfigured } from "@/lib/harvest-db";
import { masterCompanies } from "@/lib/models/master-company";
import { normalizeCompanyName, normalizeDomain } from "@/lib/accounts-domain";
import { RESCAN, SITE_V } from "@/lib/enterprise/tech-finder";

// Parent company finder: maps harvested companies (harvest DB, master_companies) to their parent company.
// Rule-based, no network: it reads what the tech finder already stored (site.*) plus Blitz's about text and the
// other harvested companies. Signals, each with a confidence:
//   redirect / meta refresh  the homepage ends up on another domain (acme-labs.com -> acme.com)
//   canonical / og:url       the page declares another domain as its real address
//   parentOrganization       schema.org JSON-LD on the page (and subOrganization on the parent's page)
//   text                     "a subsidiary of X", "part of the X Group", "a division of X", "an X company",
//                            "acquired by X" in the about text, meta/JSON-LD description or footer copyright
//   copyright owner          "© 2025 Infosys Limited" on a site whose company is called something else
//   shared domain            several LinkedIn pages with the same website: the biggest is the parent of the rest
// Signals pointing at the same company are combined (1 - Π(1 - c)). The target is matched to a harvested company
// by domain, then by normalised name. linked: matched and score >= LINK_MIN · external: not harvested but score >=
// EXTERNAL_MIN (name/domain kept) · candidate: weaker hints, kept separately · none.
// Phases per loop: key names/domains -> check companies -> roll up ultimate parents and child counts.
// A parent harvested later is picked up automatically (corp.lookup). Control lives in harvest_meta "corp_links".
// CORP_LINKS=off on the server switches it off.

const META = "harvest_meta";
const META_ID = "corp_links";
export const CORP_V = 1;
const KEY_BATCH = 1000;
const BATCH = 200;
const RECHECK_BATCH = 5000;
const LINK_MIN = 0.6;
const EXTERNAL_MIN = 0.7;
const ROLLUP_EVERY_MS = 3600_000;
const MAX_SHARED = 25; // more pages than this on one domain = a generic domain, not a company group

export type CorpRelation = "subsidiary" | "division" | "group" | "acquired" | "regional" | "brand" | "duplicate" | "redirect" | "owner";
type State = {
  status: "idle" | "running" | "paused";
  waiting: boolean;
  checked: number;
  keyed: number;
  linkedSinceRollup: number;
  lastBatchAt: Date | null;
  updatedBy: string;
  error: string;
  rollup: { at: Date | null; parents: number; linked: number; cycles: number } | null;
  recheck: { status: "running" | "done"; lastId: unknown; done: number; startedAt: Date; finishedAt: Date | null; startedBy: string } | null;
};
const EMPTY: State = { status: "idle", waiting: false, checked: 0, keyed: 0, linkedSinceRollup: 0, lastBatchAt: null, updatedBy: "", error: "", rollup: null, recheck: null };

export const corpLinksEnabled = () => (process.env.CORP_LINKS || "on").toLowerCase() !== "off";

async function meta() {
  const conn = await connectHarvestDB();
  if (!conn.db) throw new Error("Harvest database not connected");
  return conn.db.collection<State & { _id: string }>(META);
}

// ---------- names and domains ----------

const SLD = new Set(["com", "net", "org", "gov", "edu", "ac", "co", "mil", "ltd", "plc", "or", "ne", "go", "gob", "nic", "res", "gen", "ind", "firm", "biz", "info"]);
// Free hosting platforms: each subdomain is its own site, and never a parent.
const HOSTING = new Set(["wixsite.com", "blogspot.com", "github.io", "netlify.app", "vercel.app", "herokuapp.com", "myshopify.com", "webflow.io", "wordpress.com", "squarespace.com", "carrd.co", "notion.site", "framer.website", "framer.app", "godaddysites.com", "business.site", "weebly.com", "square.site", "zohosites.com", "hs-sites.com", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "pages.dev", "firebaseapp.com", "web.app", "appspot.com", "canva.site", "mystrikingly.com", "jimdosite.com", "odoo.com"]);
// Places a site may redirect to that say nothing about ownership: social profiles, link shorteners, parking,
// site builders, login/SSO walls, CDNs.
const GENERIC = new Set(["linkedin.com", "facebook.com", "fb.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "youtu.be", "tiktok.com", "pinterest.com", "linktr.ee", "bit.ly", "t.co", "goo.gl", "medium.com", "substack.com", "wix.com", "shopify.com", "godaddy.com", "sedo.com", "dan.com", "afternic.com", "hugedomains.com", "bodis.com", "parkingcrew.net", "above.com", "namecheap.com", "porkbun.com", "google.com", "microsoftonline.com", "microsoft.com", "live.com", "okta.com", "auth0.com", "cloudflare.com", "cloudflareaccess.com", "hubspot.com", "gstatic.com", "akamaized.net", "about.me", "notion.so", "wa.me", "whatsapp.com", "calendly.com", "typeform.com", "forms.gle", "apple.com", "play.google.com", "amazon.com", "crunchbase.com", "glassdoor.com", "indeed.com", "github.com", "gitlab.com", "zoominfo.com", "yelp.com", "tripadvisor.com"]);

export function registrable(host: string): string {
  const h = normalizeDomain(host).replace(/:\d+$/, "").replace(/\.$/, "");
  if (!h || !h.includes(".") || /^\d+(\.\d+){3}$/.test(h)) return "";
  const parts = h.split(".");
  const two = parts.slice(-2).join(".");
  if (HOSTING.has(two)) return parts.slice(-3).join(".");
  const last = parts[parts.length - 1];
  const prev = parts[parts.length - 2];
  return last.length === 2 && SLD.has(prev) && parts.length >= 3 ? parts.slice(-3).join(".") : two;
}
const label = (dom: string) => dom.split(".")[0] || "";
const generic = (dom: string) => !dom || GENERIC.has(dom) || HOSTING.has(dom.split(".").slice(-2).join("."));
export const nameKey = (name: string) => normalizeCompanyName(name || "");

// Is `target` just another spelling of us? Directional: a target containing our name is us ("Slack
// Technologies, LLC" for Slack), but our name containing the target can be our parent ("MINI" for "MINI Plant
// Oxford", "Tata" for "Tata Motors"). `loose` also treats a shorter form of our name as us; used for the
// copyright owner, where "HDFC ERGO" on HDFC ERGO General Insurance's site is the company itself.
function sameEntity(own: string, target: string, ownLabel: string, loose = false): boolean {
  if (!own || !target) return false;
  if (own === target) return true;
  if (own.length >= 4 && target.includes(own)) return true;
  const l = ownLabel.replace(/[^a-z0-9]/g, "");
  if (l.length >= 4 && target.includes(l)) return true;
  return loose && target.length >= 4 && (own.includes(target) || l.includes(target));
}

// ---------- text patterns ----------

// Words that start "an X company" phrases but aren't owners (rankings, investors, certifications, adjectives).
const NOT_OWNER = new Set(["fortune", "global", "leading", "great", "indian", "american", "us", "u.s.", "uk", "european", "asian", "african", "iso", "cmmi", "saas", "b2b", "b2c", "d2c", "ai", "it", "tech", "technology", "software", "digital", "private", "public", "listed", "certified", "startup", "family", "small", "medium", "large", "new", "top", "best", "premier", "award", "award-winning", "fast", "growing", "venture", "vc", "series", "y", "techstars", "sequoia", "accel", "forbes", "deloitte", "inc", "inc.", "nasdaq", "nyse", "bse", "nse", "fintech", "healthtech", "edtech", "the", "this", "our", "one", "first", "full", "end", "web3", "cloud", "data", "people", "women", "minority", "veteran", "black", "carbon", "climate", "b", "bcorp", "benefit", "social", "nonprofit", "non-profit", "mission", "purpose", "employee", "privately", "publicly", "multinational", "national", "local", "regional", "boutique", "specialist", "consulting", "service", "services", "product", "marketing", "media", "creative", "design", "engineering", "manufacturing", "pharma", "biotech", "medtech"]);
const NAME_RX = /^((?:[A-Z0-9][A-Za-z0-9&'’.-]*)(?:\s+(?:[A-Z0-9][A-Za-z0-9&'’.-]*|&|of|de|and|du|la)){0,5})/;
const PREFIX: Array<{ rx: RegExp; relation: CorpRelation; w: number }> = [
  { rx: /\b(?:an?\s+)?(?:wholly[\s-]+owned\s+|fully[\s-]+owned\s+|majority[\s-]+owned\s+|indirect\s+|direct\s+|100%\s+(?:owned\s+)?)?subsidiary\s+(?:company\s+)?of\s+(?:the\s+)?/gi, relation: "subsidiary", w: 0.8 },
  { rx: /\b(?:an?\s+)?(?:business\s+|operating\s+)?(?:division|unit)\s+of\s+(?:the\s+)?/gi, relation: "division", w: 0.7 },
  { rx: /\b(?:is|are|now|proudly|became|being)\s+(?:an?\s+)?(?:proud\s+)?(?:part|member)\s+of\s+(?:the\s+)?/gi, relation: "group", w: 0.65 },
  { rx: /\(\s*(?:now\s+)?part\s+of\s+(?:the\s+)?/gi, relation: "group", w: 0.65 },
  { rx: /\b(?:was\s+|were\s+|been\s+|recently\s+)?acquired\s+by\s+(?:the\s+)?/gi, relation: "acquired", w: 0.7 },
  { rx: /\b(?:wholly\s+|fully\s+|majority\s+)?owned\s+by\s+(?:the\s+)?/gi, relation: "subsidiary", w: 0.6 },
];
const SUFFIX_RX = /\b[Aa]n?\s+((?:[A-Z][A-Za-z0-9&'’.-]*)(?:\s+(?:[A-Z][A-Za-z0-9&'’.-]*|&|of)){0,3})\s+(?:[Gg]roup\s+)?(?:[Cc]ompany|[Ee]nterprise)\b/g;

function tidyName(raw: string): string {
  return raw.replace(/\s+(?:&|of|de|and|du|la)$/i, "").replace(/[.,'’-]+$/, "").trim();
}
function okOwner(name: string): boolean {
  const first = name.split(/\s+/)[0].toLowerCase();
  return !NOT_OWNER.has(first) && nameKey(name).length >= 3;
}

export function textSignals(text: string): Array<{ name: string; relation: CorpRelation; w: number; t: string }> {
  const out: Array<{ name: string; relation: CorpRelation; w: number; t: string }> = [];
  if (!text) return out;
  const snippet = (i: number, j: number) => text.slice(Math.max(0, i - 40), Math.min(text.length, j + 40)).replace(/\s+/g, " ").trim().slice(0, 160);
  for (const p of PREFIX) {
    p.rx.lastIndex = 0;
    let m: RegExpExecArray | null;
    let n = 0;
    while ((m = p.rx.exec(text)) && n++ < 5) {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 120);
      const nm = after.match(NAME_RX);
      if (!nm) continue;
      const name = tidyName(nm[1]);
      if (okOwner(name)) out.push({ name, relation: p.relation, w: p.w, t: snippet(m.index, m.index + m[0].length + nm[1].length) });
    }
  }
  SUFFIX_RX.lastIndex = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = SUFFIX_RX.exec(text)) && n++ < 5) {
    const name = tidyName(m[1]);
    if (okOwner(name)) out.push({ name, relation: "subsidiary", w: 0.6, t: snippet(m.index, m.index + m[0].length) });
  }
  return out;
}

// ---------- one company ----------

type Site = {
  parked?: boolean; finalHost?: string; canonicalHost?: string; ogUrlHost?: string; refreshHost?: string; copyright?: string;
  ldOrgName?: string; ldParents?: Array<{ name?: string; url?: string }>; ldSubOrgs?: Array<{ name?: string; url?: string }>;
  description?: string; ogDescription?: string; ldDescription?: string; siteName?: string;
};
type Row = {
  _id: Types.ObjectId; name?: string; domain?: string; about?: string; employeesOnLinkedin?: number | null; followers?: number | null;
  site?: Site; corp?: { nameKey?: string; domainKey?: string; ext?: Array<{ companyId?: Types.ObjectId; name?: string; domain?: string; s?: string }> };
};
type Peer = { _id: Types.ObjectId; name?: string; domain?: string; employeesOnLinkedin?: number | null; followers?: number | null; corp?: { nameKey?: string } };
type Signal = { s: string; t: string; w: number; relation: CorpRelation; name?: string; domain?: string; companyId?: Types.ObjectId; wUnresolved?: number };

const ROW_FIELDS = "name domain about employeesOnLinkedin followers site.parked site.finalHost site.canonicalHost site.ogUrlHost site.refreshHost site.copyright site.ldOrgName site.ldParents site.ldSubOrgs site.description site.ogDescription site.ldDescription site.siteName corp.nameKey corp.domainKey corp.ext";
const PEER_FIELDS = "name domain employeesOnLinkedin followers corp.nameKey";

// Bigger company first (LinkedIn employees, then followers, then oldest record).
const bigger = (a: Peer, b: Peer) => (Number(b.employeesOnLinkedin) || 0) - (Number(a.employeesOnLinkedin) || 0) || (Number(b.followers) || 0) - (Number(a.followers) || 0) || String(a._id).localeCompare(String(b._id));

function hostOfUrl(u?: string) {
  const m = String(u || "").match(/^(?:https?:)?\/\/([^/?#:\s]+)/i);
  return m ? m[1] : "";
}

export function signalsFor(c: Row, peersByDomain: Map<string, Peer[]>): Signal[] {
  const out: Signal[] = [];
  const ownKey = c.corp?.nameKey || nameKey(c.name || "");
  const ownDom = registrable(c.domain || "");
  const ownLabel = label(ownDom);
  const notSelf = (name?: string, dom?: string) => {
    if (dom && dom === ownDom) return false;
    const k = nameKey(name || "");
    return !(k && sameEntity(ownKey, k, ownLabel));
  };
  const site = c.site && !c.site.parked ? c.site : null;

  if (site) {
    // Where the site really lives.
    const hosts: Array<[string | undefined, string, number, number]> = [
      [site.finalHost, "redirect", 0.8, 0.35], [site.refreshHost, "redirect", 0.75, 0.3],
      [site.canonicalHost, "canonical", 0.6, 0.25], [site.ogUrlHost, "canonical", 0.5, 0.2],
    ];
    for (const [h, s, w, wu] of hosts) {
      const d = registrable(h || "");
      if (!d || d === ownDom || generic(d)) continue;
      // acme.in -> acme.com: the regional site of the same brand.
      const relation: CorpRelation = label(d) === ownLabel ? "regional" : "redirect";
      out.push({ s, t: `${c.domain} → ${h}`, w, wUnresolved: wu, relation, domain: d });
    }
    for (const p of site.ldParents || []) {
      const d = registrable(hostOfUrl(p.url));
      const name = (p.name || "").trim();
      if ((!name && !d) || !notSelf(name, d) || (d && generic(d))) continue;
      out.push({ s: "parentOrganization", t: `parentOrganization: ${[name, d].filter(Boolean).join(" · ")}`, w: 0.9, relation: "subsidiary", name: name || undefined, domain: d || undefined });
    }
  }
  for (const e of c.corp?.ext || []) {
    if (e.companyId) out.push({ s: e.s || "subOrganization", t: `Listed as a sub-organisation on ${e.domain || e.name}`, w: 0.85, relation: "subsidiary", companyId: e.companyId, name: e.name, domain: e.domain });
  }

  // Wording in the about text, descriptions and the copyright line.
  const texts: Array<[string, string | undefined]> = [["about", c.about], ["description", site?.description], ["description", site?.ogDescription], ["description", site?.ldDescription], ["copyright", site?.copyright]];
  for (const [s, text] of texts) {
    for (const t of textSignals(text || "")) if (notSelf(t.name)) out.push({ s: `text:${s}`, t: t.t, w: t.w, relation: t.relation, name: t.name });
  }

  // Copyright owner under a different name.
  const holder = (site?.copyright || "").replace(/\([^)]*\)/g, " ").split(/,\s*(?:an?|part of|member of)\s+/i)[0].trim();
  const hk = nameKey(holder);
  if (holder && hk.length >= 3 && !sameEntity(ownKey, hk, ownLabel, true) && !sameEntity(nameKey(site?.ldOrgName || site?.siteName || ""), hk, "", true) && okOwner(holder)) {
    out.push({ s: "copyright", t: `© ${holder}`, w: 0.6, wUnresolved: 0.45, relation: "owner", name: holder });
  }

  // Several LinkedIn pages share this website: the biggest is treated as the parent of the others.
  const peers = ownDom ? peersByDomain.get(normalizeDomain(c.domain || "")) || [] : [];
  if (peers.length >= 2 && peers.length <= MAX_SHARED && !generic(ownDom)) {
    const primary = [...peers].sort(bigger)[0];
    if (String(primary._id) !== String(c._id)) {
      const pk = primary.corp?.nameKey || nameKey(primary.name || "");
      const relation: CorpRelation = pk && pk === ownKey ? "duplicate" : pk && ownKey.includes(pk) ? "regional" : "brand";
      out.push({ s: "shared-domain", t: `Shares ${c.domain} with ${primary.name}`, w: 0.65, relation, companyId: primary._id, name: primary.name, domain: primary.domain });
    }
  }
  return out;
}

type Resolved = { id: Types.ObjectId; name: string; domain: string; emp: number };
type Decision = {
  status: "linked" | "external" | "candidate" | "none";
  best: { companyId?: Types.ObjectId; name: string; domain: string; relation: CorpRelation; confidence: number; sources: string[] } | null;
  evidence: Array<{ s: string; t: string; w: number }>;
  lookup: string[];
  subs: Array<{ name?: string; domain?: string }>;
};

const RELATION_RANK: CorpRelation[] = ["subsidiary", "division", "acquired", "group", "regional", "duplicate", "brand", "redirect", "owner"];

export function decide(c: Row, sigs: Signal[], byDomain: Map<string, Resolved>, byKey: Map<string, Resolved[]>, byId: Map<string, Resolved>): Decision {
  const groups = new Map<string, { target: Resolved | null; name: string; domain: string; sigs: Signal[] }>();
  for (const s of sigs) {
    let target: Resolved | null = null;
    let ambiguous = false;
    if (s.companyId) target = byId.get(String(s.companyId)) || null;
    if (!target && s.domain) target = byDomain.get(s.domain) || null;
    if (!target && s.name) {
      const list = byKey.get(nameKey(s.name)) || [];
      target = list[0] || null;
      ambiguous = list.length > 3;
    }
    if (target && String(target.id) === String(c._id)) continue;
    const key = target ? `id:${target.id}` : s.domain ? `d:${s.domain}` : `k:${nameKey(s.name || "")}`;
    if (key === "k:") continue;
    const w = target ? (ambiguous && !s.domain ? s.w - 0.15 : s.w) : (s.wUnresolved ?? s.w);
    const g = groups.get(key) || { target, name: target?.name || s.name || "", domain: target?.domain || s.domain || "", sigs: [] };
    if (!g.name && s.name) g.name = s.name;
    if (!g.domain && s.domain) g.domain = s.domain;
    g.sigs.push({ ...s, w });
    groups.set(key, g);
  }
  let top: { key: string; score: number; g: { target: Resolved | null; name: string; domain: string; sigs: Signal[] } } | null = null;
  for (const [key, g] of groups) {
    // One vote per source type, the strongest one.
    const perSource = new Map<string, number>();
    for (const s of g.sigs) perSource.set(s.s, Math.max(perSource.get(s.s) || 0, s.w));
    const score = 1 - Array.from(perSource.values()).reduce((p, w) => p * (1 - Math.max(0, Math.min(0.95, w))), 1);
    if (!top || score > top.score) top = { key, score, g };
  }
  const subs = (c.site && !c.site.parked ? c.site.ldSubOrgs || [] : []).map((x) => ({ name: x.name || undefined, domain: registrable(hostOfUrl(x.url)) || undefined })).filter((x) => x.name || x.domain);
  if (!top) return { status: "none", best: null, evidence: [], lookup: [], subs };

  const { g } = top;
  let score = Math.round(top.score * 100) / 100;
  const relation = [...g.sigs].sort((a, b) => b.w - a.w || RELATION_RANK.indexOf(a.relation) - RELATION_RANK.indexOf(b.relation))[0].relation;
  // A parent is rarely much smaller than its subsidiary. A big company that only redirects / points / credits a
  // much smaller one (no explicit "subsidiary of" or parentOrganization) is usually a rebrand to a new LinkedIn
  // page, an agency credit or a misconfigured tag, so it stays a candidate.
  const ownEmp = Number(c.employeesOnLinkedin) || 0;
  const explicit = g.sigs.some((s) => s.s === "parentOrganization" || s.s === "subOrganization" || s.s.startsWith("text:"));
  if (g.target && !explicit && ownEmp >= 200 && g.target.emp < ownEmp * 0.2) score = Math.min(score, LINK_MIN - 0.01);
  const status = g.target ? (score >= LINK_MIN ? "linked" : "candidate") : score >= EXTERNAL_MIN ? "external" : "candidate";
  const evidence = g.sigs.sort((a, b) => b.w - a.w).slice(0, 6).map((s) => ({ s: s.s, t: s.t, w: Math.round(s.w * 100) / 100 }));
  const lookup = g.target ? [] : [g.domain ? `d:${g.domain}` : "", g.name ? `k:${nameKey(g.name)}` : ""].filter((x) => x && x !== "k:");
  return {
    status,
    best: { companyId: g.target?.id, name: g.name.slice(0, 200), domain: g.domain, relation, confidence: score, sources: Array.from(new Set(g.sigs.map((s) => s.s))) },
    evidence, lookup, subs,
  };
}

// ---------- status / control ----------

let countsCache: { at: number; value: Record<string, number | null> } | null = null;
let counting: Promise<void> | null = null;
function counts(): Record<string, number | null> | null {
  if ((!countsCache || Date.now() - countsCache.at > 120_000) && !counting) {
    counting = (async () => {
      const MC = await masterCompanies();
      const c = (q: Record<string, unknown>) => MC.countDocuments(q).maxTimeMS(60_000).catch(() => null);
      const [linked, external, candidate, none, unchecked, reread, unkeyed] = await Promise.all([
        c({ "corp.status": "linked" }), c({ "corp.status": "external" }), c({ "corp.status": "candidate" }), c({ "corp.status": "none" }),
        c({ "corp.builtAt": null }), c(RESCAN), c({ "corp.nameKey": null }),
      ]);
      countsCache = { at: Date.now(), value: { linked, external, candidate, none, unchecked, reread, unkeyed } };
    })().catch(() => undefined).finally(() => { counting = null; });
  }
  return countsCache?.value ?? null;
}

export async function corpLinksStatus() {
  const MC = await masterCompanies();
  const [doc, recentRows] = await Promise.all([
    (await meta()).findOne({ _id: META_ID }),
    MC.find({ "corp.status": { $in: ["linked", "external"] } }).sort({ "corp.builtAt": -1 }).limit(15)
      .select("name domain corp.status corp.parent corp.ultimate corp.evidence").lean<Array<{ _id: Types.ObjectId; name?: string; domain?: string; corp?: { status?: string; parent?: { name?: string; domain?: string; relation?: string; confidence?: number }; ultimate?: { name?: string; depth?: number }; evidence?: Array<{ s: string; t: string }> } }>>()
      .maxTimeMS(10_000).catch(() => []),
  ]);
  const { _id, ...rest } = { ...EMPTY, ...(doc || {}), _id: META_ID };
  void _id;
  const recheck = rest.recheck ? { ...rest.recheck, lastId: undefined } : null;
  const recent = recentRows.map((r) => ({
    name: r.name || "", domain: r.domain || "", status: r.corp?.status || "",
    parent: r.corp?.parent?.name || r.corp?.parent?.domain || "", parentDomain: r.corp?.parent?.domain || "", relation: r.corp?.parent?.relation || "", confidence: r.corp?.parent?.confidence ?? null,
    ultimate: r.corp?.ultimate && (r.corp.ultimate.depth || 0) > 1 ? r.corp.ultimate.name || "" : "",
    evidence: (r.corp?.evidence || []).slice(0, 3).map((e) => e.t),
  }));
  return { enabled: corpLinksEnabled(), state: { ...rest, recheck }, counts: counts(), recent };
}

export async function startCorpLinks(actor: string) {
  await (await meta()).updateOne({ _id: META_ID }, [{ $set: { status: "running", waiting: false, error: "", updatedBy: actor, checked: { $ifNull: ["$checked", 0] }, keyed: { $ifNull: ["$keyed", 0] } } }], { upsert: true });
}
export async function pauseCorpLinks(actor: string) {
  await (await meta()).updateOne({ _id: META_ID }, { $set: { status: "paused", waiting: false, updatedBy: actor } });
}
// Clears every company's result so all are checked again with the current rules (keys and evidence from
// other pages are kept). Runs in chunks inside the loop.
export async function startCorpRecheck(actor: string): Promise<{ ok: boolean; error?: string }> {
  const m = await meta();
  const st = await m.findOne({ _id: META_ID });
  if (st?.recheck?.status === "running") return { ok: false, error: "A re-check is already running." };
  await m.updateOne({ _id: META_ID }, { $set: { recheck: { status: "running", lastId: null, done: 0, startedAt: new Date(), finishedAt: null, startedBy: actor } } }, { upsert: true });
  return { ok: true };
}

// ---------- loop steps ----------

async function recheckStep(st: State): Promise<number> {
  const MC = await masterCompanies();
  const rc = st.recheck!;
  const q: Record<string, unknown> = rc.lastId ? { _id: { $gt: rc.lastId } } : {};
  const ids = await MC.find(q).sort({ _id: 1 }).limit(RECHECK_BATCH).select("_id").lean<Array<{ _id: Types.ObjectId }>>();
  const m = await meta();
  if (ids.length === 0) {
    await m.updateOne({ _id: META_ID }, { $set: { "recheck.status": "done", "recheck.finishedAt": new Date(), checked: 0, linkedSinceRollup: 1 } });
    countsCache = null;
    return 1_000;
  }
  const last = ids[ids.length - 1]._id;
  await MC.updateMany({ _id: { $gte: ids[0]._id, $lte: last } }, { $unset: { "corp.builtAt": 1 } });
  await m.updateOne({ _id: META_ID }, { $set: { "recheck.lastId": last }, $inc: { "recheck.done": ids.length } });
  return 100;
}

// Normalised name + registrable domain for every company, and re-check companies that were waiting for it.
async function keyStep(): Promise<number> {
  const MC = await masterCompanies();
  const rows = await MC.find({ "corp.nameKey": null }).limit(KEY_BATCH).select("name domain").lean<Array<{ _id: Types.ObjectId; name?: string; domain?: string }>>();
  if (rows.length === 0) return 0;
  const lookups = new Set<string>();
  await MC.bulkWrite(rows.map((r) => {
    const k = nameKey(r.name || "");
    const d = registrable(r.domain || "");
    if (k) lookups.add(`k:${k}`);
    if (d) lookups.add(`d:${d}`);
    return { updateOne: { filter: { _id: r._id }, update: { $set: { "corp.nameKey": k, "corp.domainKey": d } } } };
  }) as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  if (lookups.size) await MC.updateMany({ "corp.lookup": { $in: Array.from(lookups) } }, { $unset: { "corp.builtAt": 1 } });
  await (await meta()).updateOne({ _id: META_ID }, { $inc: { keyed: rows.length } });
  return rows.length;
}

// Companies ready to check: their site was read with the current fields, or it can't be read, or they have no domain.
async function readyBatch(): Promise<Row[]> {
  const MC = await masterCompanies();
  const base = { "corp.builtAt": null, "corp.nameKey": { $ne: null } };
  const queries: Array<Record<string, unknown>> = [
    { ...base, "tech.status": { $in: ["found", "none"] }, "site.v": { $gte: SITE_V } },
    { ...base, "tech.status": { $in: ["blocked", "dead"] } },
    { ...base, "tech.status": "failed", "tech.retryAt": null },
    { ...base, "tech.status": "none", site: null },
    { ...base, "tech.status": null, domain: "" },
  ];
  const out: Row[] = [];
  for (const q of queries) {
    if (out.length >= BATCH) break;
    out.push(...await MC.find(q).limit(BATCH - out.length).select(ROW_FIELDS).lean<Row[]>());
  }
  return out;
}

async function linkStep(rows: Row[]): Promise<number> {
  const MC = await masterCompanies();
  // Pages sharing each company's website.
  const doms = Array.from(new Set(rows.map((r) => normalizeDomain(r.domain || "")).filter(Boolean)));
  const peersByDomain = new Map<string, Peer[]>();
  if (doms.length) {
    for (const p of await MC.find({ domain: { $in: doms } }).select(PEER_FIELDS).lean<Peer[]>()) {
      const k = normalizeDomain(p.domain || "");
      const arr = peersByDomain.get(k) || [];
      if (arr.length <= MAX_SHARED) arr.push(p);
      peersByDomain.set(k, arr);
    }
  }
  const sigs = new Map<string, Signal[]>();
  const wantDomains = new Set<string>();
  const wantKeys = new Set<string>();
  const wantIds = new Set<string>();
  for (const r of rows) {
    const s = signalsFor(r, peersByDomain);
    sigs.set(String(r._id), s);
    for (const x of s) {
      if (x.companyId) wantIds.add(String(x.companyId));
      if (x.domain) wantDomains.add(x.domain);
      if (x.name) { const k = nameKey(x.name); if (k.length >= 3) wantKeys.add(k); }
    }
    for (const sub of (r.site && !r.site.parked ? r.site.ldSubOrgs || [] : [])) {
      const d = registrable(hostOfUrl(sub.url));
      if (d) wantDomains.add(d);
      const k = nameKey(sub.name || "");
      if (k.length >= 3) wantKeys.add(k);
    }
  }
  // Match targets to harvested companies: by domain (exact and www-less), by name key, by id.
  const toRes = (p: Peer): Resolved => ({ id: p._id, name: p.name || "", domain: p.domain || "", emp: Number(p.employeesOnLinkedin) || 0 });
  const byDomain = new Map<string, Resolved>();
  const byKey = new Map<string, Resolved[]>();
  const byId = new Map<string, Resolved>();
  if (wantDomains.size) {
    const list = Array.from(wantDomains);
    const found = await MC.find({ domain: { $in: list } }).select(PEER_FIELDS).lean<Peer[]>();
    for (const p of found.sort(bigger)) {
      const d = registrable(p.domain || "");
      if (d && !byDomain.has(d)) byDomain.set(d, toRes(p));
    }
  }
  if (wantKeys.size) {
    const found = await MC.find({ "corp.nameKey": { $in: Array.from(wantKeys) } }).select(PEER_FIELDS).limit(5000).lean<Peer[]>();
    for (const p of found.sort(bigger)) {
      const k = p.corp?.nameKey || "";
      const arr = byKey.get(k) || [];
      arr.push(toRes(p));
      byKey.set(k, arr);
    }
  }
  if (wantIds.size) {
    for (const p of await MC.find({ _id: { $in: Array.from(wantIds).map((x) => new Types.ObjectId(x)) } }).select(PEER_FIELDS).lean<Peer[]>()) byId.set(String(p._id), toRes(p));
  }

  const now = new Date();
  let linked = 0;
  const ops: Array<Record<string, unknown>> = [];
  const extOps: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    const d = decide(r, sigs.get(String(r._id)) || [], byDomain, byKey, byId);
    if (d.status === "linked") linked += 1;
    const strong = d.status === "linked" || d.status === "external";
    const set: Record<string, unknown> = { "corp.status": d.status, "corp.evidence": d.evidence, "corp.v": CORP_V, "corp.builtAt": now };
    const unset: Record<string, 1> = {};
    if (strong) { set["corp.parent"] = d.best; unset["corp.candidate"] = 1; } else { unset["corp.parent"] = 1; if (d.best) set["corp.candidate"] = d.best; else unset["corp.candidate"] = 1; }
    if (d.lookup.length) set["corp.lookup"] = d.lookup; else unset["corp.lookup"] = 1;
    if (d.status !== "linked") unset["corp.ultimate"] = 1;
    ops.push({ updateOne: { filter: { _id: r._id }, update: { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) } } });
    // schema.org subOrganization on this page: a parent edge for each listed company we have.
    for (const sub of d.subs) {
      const t = (sub.domain && byDomain.get(sub.domain)) || (sub.name ? (byKey.get(nameKey(sub.name)) || [])[0] : undefined);
      if (!t || String(t.id) === String(r._id)) continue;
      extOps.push({ updateOne: {
        filter: { _id: t.id, "corp.ext.companyId": { $ne: r._id } },
        update: { $push: { "corp.ext": { $each: [{ companyId: r._id, name: r.name || "", domain: r.domain || "", s: "subOrganization" }], $slice: -5 } }, $unset: { "corp.builtAt": 1 } },
      } });
    }
  }
  await MC.bulkWrite(ops as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  if (extOps.length) await MC.bulkWrite(extOps as Parameters<typeof MC.bulkWrite>[0], { ordered: false });
  await (await meta()).updateOne({ _id: META_ID }, { $inc: { checked: rows.length, linkedSinceRollup: linked }, $set: { waiting: false, lastBatchAt: now, error: "" } });
  return linked;
}

// Follows parent links to the top of each family (ultimate parent, depth) and counts direct children.
// A loop (A -> B -> A) is broken at its biggest member, which becomes the top and loses its own parent link.
async function rollup(): Promise<{ parents: number; linked: number; cycles: number }> {
  const MC = await masterCompanies();
  const parentOf = new Map<string, string>();
  const info = new Map<string, { name: string; domain: string; emp: number }>();
  const cursor = MC.find({ "corp.status": "linked" }).select("name domain employeesOnLinkedin corp.parent.companyId corp.ultimate").lean().cursor({ batchSize: 5000 });
  const current = new Map<string, string>();
  for await (const r of cursor as AsyncIterable<{ _id: Types.ObjectId; name?: string; domain?: string; employeesOnLinkedin?: number; corp?: { parent?: { companyId?: Types.ObjectId }; ultimate?: { companyId?: Types.ObjectId; depth?: number } } }>) {
    const id = String(r._id);
    if (r.corp?.parent?.companyId) parentOf.set(id, String(r.corp.parent.companyId));
    info.set(id, { name: r.name || "", domain: r.domain || "", emp: Number(r.employeesOnLinkedin) || 0 });
    current.set(id, `${r.corp?.ultimate?.companyId || ""}:${r.corp?.ultimate?.depth || 0}`);
  }
  // Break loops.
  let cycles = 0;
  const broken: string[] = [];
  const state = new Map<string, number>(); // 1 visiting, 2 done
  for (const start of parentOf.keys()) {
    if (state.get(start) === 2) continue;
    const path: string[] = [];
    let cur: string | undefined = start;
    while (cur && parentOf.has(cur) && state.get(cur) !== 2) {
      if (state.get(cur) === 1) {
        const loop = path.slice(path.indexOf(cur));
        const top = loop.sort((a, b) => (info.get(b)?.emp || 0) - (info.get(a)?.emp || 0) || a.localeCompare(b))[0];
        parentOf.delete(top);
        broken.push(top);
        cycles += 1;
        break;
      }
      state.set(cur, 1);
      path.push(cur);
      cur = parentOf.get(cur);
    }
    for (const p of path) state.set(p, 2);
  }
  // Ultimate parent and depth, memoised.
  const ult = new Map<string, { top: string; depth: number }>();
  const resolve = (id: string): { top: string; depth: number } => {
    const chain: string[] = [];
    let cur = id;
    while (!ult.has(cur) && parentOf.has(cur) && chain.length < 50) { chain.push(cur); cur = parentOf.get(cur)!; }
    // cur is either already resolved (a linked company) or the top of the family (no parent).
    const known = ult.get(cur);
    const top = known ? known.top : cur;
    let depth = known ? known.depth : 0;
    for (let i = chain.length - 1; i >= 0; i--) ult.set(chain[i], { top, depth: ++depth });
    return ult.get(id) || { top: id, depth: 0 };
  };
  const children = new Map<string, number>();
  for (const p of parentOf.values()) children.set(p, (children.get(p) || 0) + 1);
  const tops = new Set<string>();
  for (const id of parentOf.keys()) tops.add(resolve(id).top);
  // Names of top companies that aren't themselves linked.
  const needInfo = Array.from(tops).filter((t) => !info.has(t));
  for (let i = 0; i < needInfo.length; i += 5000) {
    for (const r of await MC.find({ _id: { $in: needInfo.slice(i, i + 5000).map((x) => new Types.ObjectId(x)) } }).select("name domain").lean<Array<{ _id: Types.ObjectId; name?: string; domain?: string }>>()) {
      info.set(String(r._id), { name: r.name || "", domain: r.domain || "", emp: 0 });
    }
  }
  const ops: Array<Record<string, unknown>> = [];
  for (const id of parentOf.keys()) {
    const u = resolve(id);
    if (current.get(id) === `${u.top}:${u.depth}`) continue;
    const i = info.get(u.top);
    ops.push({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { "corp.ultimate": { companyId: new Types.ObjectId(u.top), name: i?.name || "", domain: i?.domain || "", depth: u.depth } } } } });
  }
  for (const id of broken) {
    ops.push({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: [{ $set: { "corp.candidate": "$corp.parent", "corp.status": "candidate" } }, { $unset: ["corp.parent", "corp.ultimate"] }] } });
  }
  // Child counts: set for current parents, cleared for companies that no longer have children.
  const prev = await MC.find({ "corp.childCount": { $gt: 0 } }).select("_id corp.childCount").lean<Array<{ _id: Types.ObjectId; corp?: { childCount?: number } }>>();
  const prevMap = new Map(prev.map((p) => [String(p._id), p.corp?.childCount || 0]));
  for (const [id, n] of children) if (prevMap.get(id) !== n) ops.push({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { "corp.childCount": n } } } });
  for (const id of prevMap.keys()) if (!children.has(id)) ops.push({ updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $unset: { "corp.childCount": 1 } } } });
  // Native driver: the loop-breaking update is a pipeline, which Mongoose's bulkWrite casting doesn't take.
  for (let i = 0; i < ops.length; i += 2000) await MC.collection.bulkWrite(ops.slice(i, i + 2000) as unknown as Parameters<typeof MC.collection.bulkWrite>[0], { ordered: false });
  return { parents: children.size, linked: parentOf.size, cycles };
}

// ---------- loop ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tick(): Promise<number> {
  if (!harvestDbConfigured()) return 60_000;
  const m = await meta();
  const st = await m.findOne({ _id: META_ID });
  if (st?.recheck?.status === "running") return recheckStep(st);
  if (st?.status !== "running") return 10_000;

  if ((await keyStep()) > 0) return 200;
  const rows = await readyBatch();
  const rollupDue = (st.linkedSinceRollup || 0) > 0 && (rows.length === 0 || !st.rollup?.at || Date.now() - new Date(st.rollup.at).getTime() > ROLLUP_EVERY_MS);
  if (rollupDue) {
    const r = await rollup();
    await m.updateOne({ _id: META_ID }, { $set: { rollup: { at: new Date(), ...r }, linkedSinceRollup: 0 } });
    countsCache = null;
    return 500;
  }
  if (rows.length === 0) {
    if (!st.waiting) await m.updateOne({ _id: META_ID }, { $set: { waiting: true, lastBatchAt: new Date() } });
    return 120_000;
  }
  await linkStep(rows);
  return 300;
}

let started = false;
export function startCorpLinksWorker() {
  if (started) return;
  started = true;
  void (async () => {
    for (;;) {
      let wait = 10_000;
      try {
        wait = await tick();
      } catch (e) {
        console.error("[corp-links]", e instanceof Error ? e.message : e);
        await meta().then((m) => m.updateOne({ _id: META_ID }, { $set: { error: e instanceof Error ? e.message.slice(0, 300) : String(e) } })).catch(() => undefined);
        wait = 30_000;
      }
      await sleep(wait);
    }
  })();
}
