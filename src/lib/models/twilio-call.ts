import mongoose, { Schema } from "mongoose";

const modelName = "TwilioCall";

const TwilioCallSchema = new Schema({
  callSid: { type: String, required: true, unique: true },
  parentCallSid: { type: String, default: "", index: true },
  direction: { type: String, enum: ["outbound", "inbound"], default: "outbound" },
  from: { type: String, default: "" },
  to: { type: String, default: "" },
  identity: { type: String, default: "", index: true },
  actorEmail: { type: String, default: "", lowercase: true, trim: true, index: true },
  callerId: { type: String, default: "" },
  status: { type: String, default: "initiated" },
  duration: { type: Number, default: 0 },
  startedAt: { type: Date, default: null },
  answeredAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  recordingSid: { type: String, default: "" },
  recordingUrl: { type: String, default: "" },
  recordingDuration: { type: Number, default: 0 },
  notes: { type: String, default: "" },
  outcome: { type: String, default: "" },
}, { timestamps: true });

TwilioCallSchema.index({ createdAt: -1 });
TwilioCallSchema.index({ actorEmail: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, TwilioCallSchema);
