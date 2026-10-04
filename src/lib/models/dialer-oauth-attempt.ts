import mongoose, { Schema } from "mongoose";

const DialerOauthAttemptSchema = new Schema({
  actor: { type: String, default: "", index: true },
  email: { type: String, default: "" },
  status: { type: String, default: "" },
  why: { type: String, default: "" },
  hadCode: { type: Boolean, default: false },
  at: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

DialerOauthAttemptSchema.index({ at: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

const modelName = "DialerOauthAttempt";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerOauthAttemptSchema);
