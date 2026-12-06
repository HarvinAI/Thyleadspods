import mongoose, { Schema } from "mongoose";

const modelName = "ExtensionToken";

const ExtensionTokenSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  email: { type: String, required: true, index: true },
  agent: { type: String, default: "" },
  lastUsedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});

ExtensionTokenSchema.index({ lastUsedAt: 1 }, { expireAfterSeconds: 90 * 86_400 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ExtensionTokenSchema);
