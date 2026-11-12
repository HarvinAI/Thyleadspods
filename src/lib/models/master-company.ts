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
}, { timestamps: true, collection: "master_companies" });

MasterCompanySchema.index({ categories: 1, "hq.countryCode": 1, size: 1 });
MasterCompanySchema.index({ industry: 1 });
MasterCompanySchema.index({ name: 1 });

let bound: Model<InferSchemaType<typeof MasterCompanySchema>> | null = null;

export async function masterCompanies() {
  if (bound) return bound;
  const conn = await connectHarvestDB();
  if (conn.models[modelName]) conn.deleteModel(modelName);
  bound = conn.model(modelName, MasterCompanySchema);
  return bound;
}
