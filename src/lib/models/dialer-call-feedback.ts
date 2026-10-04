import mongoose, { Schema } from "mongoose";

const DialerCallFeedbackSchema = new Schema({
  number: { type: String, required: true, index: true },
  callId: { type: String, default: "" },
  contactName: { type: String, default: "" },
  memberEmail: { type: String, required: true, index: true },
  memberName: { type: String, default: "" },
  client: { type: String, default: "", index: true },
  rating: { type: Number, default: 0, min: 0, max: 5 },
  notes: { type: String, default: "" },
  at: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

DialerCallFeedbackSchema.index({ at: -1 });
DialerCallFeedbackSchema.index({ memberEmail: 1, at: -1 });

const modelName = "DialerCallFeedback";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallFeedbackSchema);
