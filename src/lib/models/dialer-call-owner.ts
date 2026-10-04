import mongoose, { Schema } from "mongoose";

const DialerCallOwnerSchema = new Schema({
  callId: { type: String, default: "", index: true },
  number: { type: String, required: true, index: true },
  at: { type: Date, default: Date.now, index: true },
  memberEmail: { type: String, default: "" },
  memberName: { type: String, default: "" },
  manual: { type: Boolean, default: false },
  client: { type: String, default: "" },
}, { timestamps: true });

DialerCallOwnerSchema.index({ number: 1, at: -1 });

const modelName = "DialerCallOwner";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallOwnerSchema);
