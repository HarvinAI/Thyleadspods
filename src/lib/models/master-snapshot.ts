import mongoose, { Schema } from "mongoose";

const modelName = "MasterSnapshot";

const MasterSnapshotSchema = new Schema({
  kind: { type: String, required: true, unique: true, enum: ["accounts", "leads"] },
  rows: { type: [Schema.Types.Mixed], default: [] },
  columns: { type: [Schema.Types.Mixed], default: [] },
  totals: { type: Schema.Types.Mixed, default: {} },
  builtAt: { type: Date, default: null },
  builtBy: { type: String, default: "" },
  cleared: { type: Boolean, default: false },
  clearedAt: { type: Date, default: null },
  clearedBy: { type: String, default: "" },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, MasterSnapshotSchema);
