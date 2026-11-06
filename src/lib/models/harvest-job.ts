import mongoose, { Schema } from "mongoose";

const modelName = "HarvestJob";

const HarvestJobSchema = new Schema({
  key: { type: String, required: true, unique: true },
  label: { type: String, default: "" },
  filters: { type: Schema.Types.Mixed, default: {} },
  target: { type: Number, default: 200000 },
  status: { type: String, enum: ["idle", "running", "paused", "done", "error", "quota"], default: "idle", index: true },
  cursor: { type: String, default: null },
  // Which employee-band × sales-region slice the job is on (see SLICES in blitz-harvest); no default, so jobs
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
}, { timestamps: true, collection: "blitz_harvest_jobs" });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, HarvestJobSchema);
