import mongoose, { Schema } from "mongoose";

const DialerCallStateSchema = new Schema({
  callId: { type: String, required: true, unique: true, index: true },
  number: { type: String, default: "", index: true },
  name: { type: String, default: "" },
  creator: { type: String, default: "", index: true },
  virtualNumber: { type: String, default: "" },
  status: { type: String, default: "" },
  callType: { type: String, default: "" },
  startTime: { type: Date, default: null },
  answerTime: { type: Date, default: null },
  endTime: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  answered: { type: Boolean, default: false },
  completed: { type: Boolean, default: false, index: true },
}, { timestamps: true });

DialerCallStateSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 86_400 });

const modelName = "DialerCallState";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallStateSchema);
