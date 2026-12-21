import mongoose, { Schema } from "mongoose";

const modelName = "ApiKey";

const ApiKeySchema = new Schema({
  id: { type: String, required: true, unique: true },
  tokenHash: { type: String, required: true, unique: true },
  prefix: { type: String, default: "" },
  name: { type: String, default: "" },
  email: { type: String, required: true, index: true },
  companyId: { type: String, required: true, index: true },
  kind: { type: String, default: "key" },
  clientId: { type: String, default: "" },
  refreshHash: { type: String },
  expiresAt: { type: Date, default: null },
  refreshExpiresAt: { type: Date, default: null },
  lastUsedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

ApiKeySchema.index({ refreshHash: 1 }, { unique: true, partialFilterExpression: { refreshHash: { $type: "string" } } });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

const codeModel = "ApiKeyCode";
const ApiKeyCodeSchema = new Schema({
  email: { type: String, required: true, index: true },
  hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
});
ApiKeyCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
if (mongoose.models[codeModel]) delete mongoose.models[codeModel];
if (schemas.modelSchemas?.[codeModel]) delete schemas.modelSchemas[codeModel];

export const ApiKeyCode = mongoose.model(codeModel, ApiKeyCodeSchema);

export default mongoose.model(modelName, ApiKeySchema);
