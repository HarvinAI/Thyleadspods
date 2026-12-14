import { Schema, type InferSchemaType, type Model } from "mongoose";
import { connectHarvestDB } from "@/lib/harvest-db";

// People Harvest (super admin): job titles uploaded from a CSV, the job that searches Blitz for people with those
// titles at the master_companies headquartered in a country, and the people it finds. All in the harvest DB.

const FinanceTitleSchema = new Schema({
  title: { type: String, required: true },
  key: { type: String, required: true, unique: true }, // lower-cased title, so a CSV can be uploaded again safely
  meta: { type: Schema.Types.Mixed, default: {} }, // the file's other columns: persona_family, collection_priority, …
  uploadedBy: { type: String, default: "" },
}, { timestamps: true, collection: "finance_title" });

// Walks master_companies headquartered in `country`, biggest first, 50 companies per Blitz query.
const PeopleHarvestJobSchema = new Schema({
  key: { type: String, required: true, unique: true },
  country: { type: String, default: "IN" },
  minEmployees: { type: Number, default: 1 },
  titles: { type: [String], default: [] }, // the titles when the job was started; later uploads need a restart
  status: { type: String, enum: ["idle", "running", "paused", "done", "error", "quota"], default: "idle", index: true },
  target: { type: Number, default: 100_000 }, // most Blitz records the job may use in total
  dailyCap: { type: Number, default: 10_000 }, // most Blitz records per UTC day
  day: { type: String, default: "" },
  usedToday: { type: Number, default: 0 },
  sleepUntil: { type: Date, default: null },
  companiesTotal: { type: Number, default: null },
  companiesDone: { type: Number, default: 0 },
  companiesWithPeople: { type: Number, default: 0 },
  after: { type: Schema.Types.Mixed, default: null }, // { emp, id } of the last company in the last finished batch
  batch: { type: [Schema.Types.Mixed], default: [] }, // the companies being searched now: { id, url, lid, domain, name, emp }
  batchHits: { type: [String], default: [] }, // batch companies where someone was found so far
  group: { type: Number, default: 0 },
  phases: { type: [Schema.Types.Mixed], default: [] }, // one per priority, in order: { priority, titles, companiesDone, companiesWithPeople, fetched, inserted, done }
  phase: { type: Number, default: 0 }, // the priority being searched now; companiesDone / after / batch are for this one // which group of 50 titles is being searched for this batch
  cursor: { type: String, default: null },
  fetched: { type: Number, default: 0 },
  inserted: { type: Number, default: 0 },
  pages: { type: Number, default: 0 },
  consecutiveErrors: { type: Number, default: 0 },
  error: { type: String, default: "" },
  leaseUntil: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  lastPageAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  updatedBy: { type: String, default: "" },
}, { timestamps: true, collection: "people_harvest_jobs" });

const FinancePersonSchema = new Schema({
  linkedinUrl: { type: String, required: true, unique: true },
  name: { type: String, default: "" },
  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  headline: { type: String, default: "" },
  title: { type: String, default: "" },
  matchedTitles: { type: [String], default: [] },
  priorities: { type: [String], default: [] }, // collection_priority of the titles this person was found for (NONE = no priority)
  location: { city: String, state: String, countryCode: String },
  connections: { type: Number, default: null },
  photo: { type: String, default: "" },
  company: {
    name: String, linkedinUrl: String, linkedinId: Number, domain: String,
  },
  masterCompanyId: { type: Schema.Types.ObjectId, default: null }, // the master_companies company this person was found at
  jobStart: { type: String, default: "" },
  jobLocation: { type: String, default: "" },
  hqCountry: { type: String, default: "" },
  source: { type: String, default: "blitz_people_search" },
  firstSeenAt: { type: Date },
  lastSeenAt: { type: Date },
}, { collection: "finance_people" });
FinancePersonSchema.index({ "company.domain": 1 });
FinancePersonSchema.index({ "company.linkedinUrl": 1 });
FinancePersonSchema.index({ matchedTitles: 1 });
FinancePersonSchema.index({ priorities: 1 });
FinancePersonSchema.index({ masterCompanyId: 1 });

type Bound<T> = Model<InferSchemaType<T extends Schema ? T : never>>;
const cache: Record<string, unknown> = {};

async function bind<S extends Schema>(name: string, schema: S): Promise<Bound<S>> {
  if (cache[name]) return cache[name] as Bound<S>;
  const conn = await connectHarvestDB();
  if (conn.models[name]) conn.deleteModel(name);
  cache[name] = conn.model(name, schema);
  return cache[name] as Bound<S>;
}

export const financeTitles = () => bind("FinanceTitle", FinanceTitleSchema);
export const peopleHarvestJobs = () => bind("PeopleHarvestJob", PeopleHarvestJobSchema);
export const financePeople = () => bind("FinancePerson", FinancePersonSchema);
