import mongoose, { Schema } from "mongoose";

const DialerIdentitySchema = new Schema({
  email: { type: String, required: true, unique: true, index: true },
  linkedBy: { type: String, default: "", index: true },
  accessToken: { type: String, default: "" },
  refreshToken: { type: String, default: "" },
  expiresAt: { type: Date, default: null },
  orgIdentifier: { type: String, default: "" },
  lastRefreshedAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
  refreshLockUntil: { type: Date, default: null },
}, { timestamps: true });

const modelName = "DialerIdentity";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerIdentitySchema);
