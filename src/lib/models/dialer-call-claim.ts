import mongoose, { Schema } from "mongoose";

const DialerCallClaimSchema = new Schema({
  callKey: { type: String, required: true, unique: true },
  memberEmail: { type: String, default: "" },
  memberName: { type: String, default: "" },
  numberId: { type: String, default: "" },
  fromNumber: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { timestamps: true });

DialerCallClaimSchema.index({ at: 1 }, { expireAfterSeconds: 7200 });

const modelName = "DialerCallClaim";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallClaimSchema);
