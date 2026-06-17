import mongoose, { Schema } from "mongoose";

const modelName = "ActivityLog";

const ActivityLogSchema = new Schema({
  actorEmail: { type: String, required: true, index: true },
  actorName: { type: String, default: "" },
  message: { type: String, required: true },
  category: { type: String, default: "general" },
  projectId: { type: String, default: "" },
  ts: { type: Date, default: Date.now, index: true },
}, { strict: false });

ActivityLogSchema.index({ actorEmail: 1, ts: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, ActivityLogSchema);
