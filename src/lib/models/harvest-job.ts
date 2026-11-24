import { Schema, type InferSchemaType, type Model } from "mongoose";
import { connectHarvestDB } from "@/lib/harvest-db";

const modelName = "HarvestJob";

const HarvestJobSchema = new Schema({
  key: { type: String, required: true, unique: true },
  label: { type: String, default: "" },
  filters: { type: Schema.Types.Mixed, default: {} },
  target: { type: Number, default: 200000 },
  status: { type: String, enum: ["idle", "running", "paused", "done", "error", "quota"], default: "idle", index: true },
  cursor: { type: String, default: null },
  // Old fixed-slice progress (index into the 32 band × region slices). Category jobs now keep `slices` instead;
  // this is only read once, to carry finished work over (category-harvest.ts). No default, so jobs
  // created before slicing are recognisable and finish their original search first.
  slice: { type: Number },
  sliceFetched: { type: Number, default: 0 },
  totalResults: { type: Number, default: null },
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
  // Country harvest (lib/enterprise/country-harvest.ts): every company headquartered in `country`, cut into
  // slices that each fit Blitz's 50,000-per-search limit. Absent (= category) on category jobs.
  mode: { type: String, enum: ["category", "country"], default: undefined },
  country: { type: String, default: undefined },
  minEmployees: { type: Number, default: undefined },
  dailyCap: { type: Number, default: undefined }, // most Blitz records per UTC day
  day: { type: String, default: undefined },
  usedToday: { type: Number, default: undefined },
  sleepUntil: { type: Date, default: null }, // daily limit reached: the worker skips the job until then
  // Slices of a country or category job (see country-harvest.ts / category-harvest.ts).
  slices: { type: [Schema.Types.Mixed], default: undefined },
}, { timestamps: true, collection: "blitz_harvest_jobs" });

let bound: Model<InferSchemaType<typeof HarvestJobSchema>> | null = null;

export async function harvestJobs() {
  if (bound) return bound;
  const conn = await connectHarvestDB();
  if (conn.models[modelName]) conn.deleteModel(modelName);
  bound = conn.model(modelName, HarvestJobSchema);
  return bound;
}
