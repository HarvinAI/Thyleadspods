import mongoose, { Schema } from "mongoose";

const modelName = "HeyreachEvent";

const HeyreachEventSchema = new Schema({
  eventType: { type: String, default: "", index: true },
  campaignId: { type: String, default: "", index: true },
  campaignName: { type: String, default: "" },
  accountId: { type: String, default: "" },
  leadProfileUrl: { type: String, default: "" },
  leadName: { type: String, default: "" },
  message: { type: String, default: "" },
  payload: { type: Schema.Types.Mixed, default: {} },
  receivedAt: { type: Date, default: Date.now, index: true },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, HeyreachEventSchema);
