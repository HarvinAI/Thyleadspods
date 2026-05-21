import mongoose, { Schema } from "mongoose";

const modelName = "PendingCategoryUpdate";

const PendingCategoryUpdateSchema = new Schema({
  threadKey: { type: String, required: true, unique: true },
  leadId: { type: Number, required: true, index: true },
  campaignId: { type: Number, required: true, index: true },
  categoryId: { type: Schema.Types.Mixed, default: null },
  categoryName: { type: String, default: "" },
  attempts: { type: Number, default: 0 },
  lastError: { type: String, default: "" },
  lastAttemptAt: { type: Date, default: null },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, PendingCategoryUpdateSchema);
