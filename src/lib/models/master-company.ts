import { Schema, type InferSchemaType, type Model } from "mongoose";
import { connectHarvestDB } from "@/lib/harvest-db";

const modelName = "MasterCompany";

const MasterCompanySchema = new Schema({
  linkedinUrl: { type: String, required: true, unique: true },
  linkedinId: { type: Number, default: null },
  name: { type: String, default: "" },
  domain: { type: String, default: "", index: true },
  website: { type: String, default: "" },
  industry: { type: String, default: "" },
  categories: { type: [String], default: undefined },
  about: { type: String, default: "" },
  specialties: { type: [String], default: [] },
  type: { type: String, default: "" },
  size: { type: String, default: "" },
  employeesOnLinkedin: { type: Number, default: null },
  followers: { type: Number, default: null },
  foundedYear: { type: Number, default: null },
  revenueRange: { type: String, default: "" },
  hq: {
    city: { type: String, default: "" },
    state: { type: String, default: "" },
    countryCode: { type: String, default: "" },
    countryName: { type: String, default: "" },
    region: { type: String, default: "" },
    continent: { type: String, default: "" },
  },
  source: { type: String, default: "blitz_search" },
  firstSeenAt: { type: Date, default: null },
  lastSeenAt: { type: Date, default: null },
  // Filled by the tech finder (lib/enterprise/tech-finder.ts) from the company's homepage. Absent until scanned.
  tech: {
    status: { type: String, enum: ["found", "none", "blocked", "dead", "failed"], default: undefined },
    items: { type: [{ _id: false, name: String, category: String }], default: undefined },
    scannedAt: { type: Date, default: undefined },
    attempts: { type: Number, default: undefined },
    retryAt: { type: Date, default: undefined },
    error: { type: String, default: undefined },
  },
  // Homepage self-description captured by the same scan (techscan/site-text.js). Capped, ~1-2 KB.
  site: {
    v: { type: Number, default: undefined },
    title: String, description: String, ogTitle: String, ogDescription: String, siteName: String, lang: String,
    metaKeywords: { type: [String], default: undefined },
    h1: { type: [String], default: undefined }, h2: { type: [String], default: undefined }, h3: { type: [String], default: undefined },
    nav: { type: [String], default: undefined },
    ldDescription: String, ldNames: { type: [String], default: undefined }, ldTypes: { type: [String], default: undefined }, ldTopics: { type: [String], default: undefined },
    parked: { type: Boolean, default: undefined },
    // Parent-company signals (v2+): where the homepage redirects, canonical/og:url hosts, footer copyright owner,
    // and schema.org parentOrganization/subOrganization. Read by lib/enterprise/corp-links.ts.
    finalHost: String, canonicalHost: String, ogUrlHost: String, refreshHost: String, copyright: String, ldOrgName: String,
    ldParents: { type: [{ _id: false, name: String, url: String }], default: undefined },
    ldSubOrgs: { type: [{ _id: false, name: String, url: String }], default: undefined },
    fetchedAt: { type: Date, default: undefined },
  },
  // Rule-based keywords (lib/enterprise/keywords.ts) from the site text plus Blitz specialties/about.
  // candidates keep the pre-IDF weights so the list can be rebuilt as the corpus grows.
  keywords: {
    list: { type: [String], default: undefined },
    candidates: { type: [{ _id: false, p: String, w: Number }], default: undefined },
    sources: { type: [String], default: undefined },
    dfCounted: { type: Boolean, default: undefined },
    v: { type: Number, default: undefined },
    builtAt: { type: Date, default: undefined },
  },
  // Parent / subsidiary mapping (lib/enterprise/corp-links.ts).
  corp: {
    nameKey: { type: String, default: undefined }, // normalised name ("Infosys Limited" -> "infosys"), for matching parents by name
    domainKey: { type: String, default: undefined }, // registrable domain ("in.acme.co.uk" -> "acme.co.uk")
    // linked: parent is another harvested company · external: confident parent we haven't harvested (name/domain only)
    // candidate: a weak hint only (kept in `candidate`, not `parent`) · none: no signal
    status: { type: String, enum: ["linked", "external", "candidate", "none"], default: undefined },
    parent: { type: { _id: false, companyId: Schema.Types.ObjectId, name: String, domain: String, relation: String, confidence: Number, sources: [String] }, default: undefined },
    candidate: { type: { _id: false, companyId: Schema.Types.ObjectId, name: String, domain: String, relation: String, confidence: Number, sources: [String] }, default: undefined },
    evidence: { type: [{ _id: false, s: String, t: String, w: Number }], default: undefined },
    // "k:<nameKey>" / "d:<domain>" of a parent we couldn't match yet; when that company is harvested this one is re-checked.
    lookup: { type: [String], default: undefined },
    // Edges found on other companies' pages (a parent listing us as its subOrganization).
    ext: { type: [{ _id: false, companyId: Schema.Types.ObjectId, name: String, domain: String, s: String }], default: undefined },
    ultimate: { type: { _id: false, companyId: Schema.Types.ObjectId, name: String, domain: String, depth: Number }, default: undefined },
    childCount: { type: Number, default: undefined },
    v: { type: Number, default: undefined },
    builtAt: { type: Date, default: undefined },
  },
  // Where the employees are (Blitz Company Distribution by Country; lib/enterprise/workforce-finder.ts).
  // Shares are % of employees whose country is known; distribution[].pct is Blitz's % of all employees.
  workforce: {
    status: { type: String, enum: ["found", "not_found", "failed"], default: undefined },
    total: { type: Number, default: undefined },
    knownTotal: { type: Number, default: undefined },
    unknownShare: { type: Number, default: undefined },
    topCountry: { type: String, default: undefined }, // ISO-2 country with the most employees
    topShare: { type: Number, default: undefined },
    hqShare: { type: Number, default: undefined }, // % of employees in the HQ country
    hqMismatch: { type: Boolean, default: undefined }, // most employees are outside the HQ country
    countries: { type: Number, default: undefined },
    distribution: { type: [{ _id: false, country: String, count: Number, pct: Number }], default: undefined },
    fetchedAt: { type: Date, default: undefined },
    attempts: { type: Number, default: undefined },
    retryAt: { type: Date, default: undefined },
    error: { type: String, default: undefined },
  },
}, { timestamps: true, collection: "master_companies" });

MasterCompanySchema.index({ categories: 1, "hq.countryCode": 1, size: 1 });
MasterCompanySchema.index({ industry: 1 });
MasterCompanySchema.index({ name: 1 });
// The tech finder's queue: not yet scanned ("tech.status": null) companies with a domain, and failed ones due a retry.
MasterCompanySchema.index({ "tech.status": 1, domain: 1 });
// Backfill queue: companies scanned before keywords existed get scanned again once.
MasterCompanySchema.index({ "tech.status": 1, "keywords.builtAt": 1 });
// Search companies by what they do.
MasterCompanySchema.index({ "keywords.list": 1 });
// Re-read queue: sites read before parent-company signals existed (site.v < 2).
MasterCompanySchema.index({ "tech.status": 1, "site.v": 1 });
// Parent mapping: name matching, the check queue, status counts / recent links, children, deferred matches.
MasterCompanySchema.index({ "corp.nameKey": 1 });
MasterCompanySchema.index({ "corp.builtAt": 1, "tech.status": 1, "site.v": 1 });
MasterCompanySchema.index({ "corp.status": 1, "corp.builtAt": -1 });
MasterCompanySchema.index({ "corp.parent.companyId": 1 }, { sparse: true });
MasterCompanySchema.index({ "corp.ultimate.companyId": 1 }, { sparse: true });
MasterCompanySchema.index({ "corp.lookup": 1 }, { sparse: true });
// Workforce: the fetch queue (not fetched yet, by HQ country), retries, and filtering by where staff are.
MasterCompanySchema.index({ "workforce.fetchedAt": 1, "hq.countryCode": 1 });
MasterCompanySchema.index({ "workforce.status": 1, "workforce.retryAt": 1 }, { sparse: true });
MasterCompanySchema.index({ "workforce.hqMismatch": 1, "workforce.fetchedAt": -1 }, { sparse: true });
MasterCompanySchema.index({ "workforce.topCountry": 1 }, { sparse: true });
// Harvest Search on MongoDB (lib/search/harvest-mongo.ts): biggest companies first within the chosen industries,
// or countries, or overall. With these the query reads ~as many companies as it returns instead of sorting
// millions in memory (which timed out at 8M companies). _id keeps the order stable for paging.
MasterCompanySchema.index({ industry: 1, employeesOnLinkedin: -1, _id: 1 });
MasterCompanySchema.index({ "hq.countryCode": 1, employeesOnLinkedin: -1, _id: 1 });
MasterCompanySchema.index({ employeesOnLinkedin: -1, _id: 1 });

let bound: Model<InferSchemaType<typeof MasterCompanySchema>> | null = null;

export async function masterCompanies() {
  if (bound) return bound;
  const conn = await connectHarvestDB();
  if (conn.models[modelName]) conn.deleteModel(modelName);
  bound = conn.model(modelName, MasterCompanySchema);
  return bound;
}
