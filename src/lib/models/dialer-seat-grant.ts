import mongoose, { Schema } from "mongoose";

const DialerSeatGrantSchema = new Schema({
  memberEmail: { type: String, required: true, unique: true, index: true },
  seatEmail: { type: String, default: "" },
  canCall: { type: Boolean, default: false },
  numberId: { type: String, default: "" },
  number: { type: String, default: "" },
  grantedBy: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerSeatGrant";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerSeatGrantSchema);
