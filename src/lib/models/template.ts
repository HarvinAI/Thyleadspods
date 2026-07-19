import mongoose, { Schema } from "mongoose";

const modelName = "ClientTemplate";

const TemplateSchema = new Schema({
  id: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  subject: { type: String, default: "" },
  body: { type: String, default: "" },
  description: { type: String, default: "" },
  tags: { type: [String], default: [] },
  status: { type: String, enum: ["active", "paused", "draft"], default: "draft" },
  segment: { type: String, default: "" },
  persona: { type: String, default: "" },
  linkedCampaignIds: { type: [Number], default: [] },
  createdBy: { type: String, default: "" },
  source: { type: String, enum: ["manual", "upload", "smartlead-import"], default: "manual" },
  sourceMeta: { type: Schema.Types.Mixed, default: {} },
  contentHash: { type: String, default: "", index: true },
  lastSeenInSmartleadAt: { type: Date, default: null },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, TemplateSchema);
