import mongoose, { Schema } from "mongoose";

const modelName = "Suppression";

const SuppressionSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  projectId: { type: String, default: "", index: true },

  reason: {
    type: String,
    enum: ["unsubscribed", "hard_bounce", "spam_complaint", "manual", "competitor", "imported"],
    default: "manual",
  },
  source: { type: String, default: "manual" },
  note: { type: String, default: "" },

  harvinId: { type: String, default: "" },
  addedBy: { type: String, default: "" },
  addedAt: { type: Date, default: Date.now },
}, { timestamps: true });

SuppressionSchema.index({ email: 1, projectId: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SuppressionSchema);
