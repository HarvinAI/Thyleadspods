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

let bound: Model<InferSchemaType<typeof MasterCompanySchema>> | null = null;

export async function masterCompanies() {
  if (bound) return bound;
  const conn = await connectHarvestDB();
  if (conn.models[modelName]) conn.deleteModel(modelName);
  bound = conn.model(modelName, MasterCompanySchema);
  return bound;
}
