import mongoose, { Schema } from "mongoose";

const ContactSchema = new Schema({
  name: { type: String, default: "" },
  number: { type: String, required: true },
  role: { type: String, default: "" },
  company: { type: String, default: "" },
  client: { type: String, default: "" },
  status: { type: String, default: "pending" },
  callId: { type: String, default: "" },
  callStatus: { type: String, default: "" },
  durationMinutes: { type: Number, default: 0 },
  dialledAt: { type: Date, default: null },
  error: { type: String, default: "" },
}, { _id: false });

const AutodialSessionSchema = new Schema({
  sessionId: { type: String, required: true, unique: true, index: true },
  title: { type: String, default: "" },
  userEmail: { type: String, required: true, index: true },
  virtualNumber: { type: String, default: "" },
  createdBy: { type: String, default: "" },
  contacts: { type: [ContactSchema], default: [] },
  gapSeconds: { type: Number, default: 20 },
  status: { type: String, default: "running", index: true },
  cursor: { type: Number, default: 0 },
  inFlightIndex: { type: Number, default: -1 },
  inFlightSince: { type: Date, default: null },
  nextDialAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
  startedAt: { type: Date, default: Date.now },
  finishedAt: { type: Date, default: null },
}, { timestamps: true });

AutodialSessionSchema.index({ status: 1, nextDialAt: 1 });

const modelName = "AutodialSession";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, AutodialSessionSchema);
