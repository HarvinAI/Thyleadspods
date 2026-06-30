import mongoose, { Schema } from "mongoose";

const modelName = "HeyreachLink";

const HeyreachLinkSchema = new Schema({
  projectId: { type: String, required: true, unique: true, index: true },
  campaignIds: { type: [Number], default: [] },
  updatedAt: { type: Date, default: Date.now },
  updatedBy: { type: String, default: "" },
}, { strict: false });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, HeyreachLinkSchema);
