import mongoose, { Schema } from "mongoose";

const modelName = "DataBuildingActivity";

const DataBuildingActivitySchema = new Schema({
  companyId: { type: String, required: true, index: true },
  projectIds: { type: [String], default: [] },
  kind: { type: String, enum: ["icp", "generate", "tal_add", "tal_remove", "archive", "reject", "upload", "dnc", "enrich", "assign", "export", "reveal"], required: true },
  count: { type: Number, default: 0 },
  title: { type: String, required: true },
  detail: { type: String, default: "" },
  actor: { type: String, default: "", lowercase: true, trim: true },
  actorName: { type: String, default: "" },
  credits: { type: Number, default: 0 },
}, { timestamps: true });

DataBuildingActivitySchema.index({ companyId: 1, createdAt: -1 });
DataBuildingActivitySchema.index({ companyId: 1, kind: 1, createdAt: -1 });
DataBuildingActivitySchema.index({ companyId: 1, actor: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, DataBuildingActivitySchema);
