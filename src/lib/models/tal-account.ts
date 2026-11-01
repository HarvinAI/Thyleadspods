import mongoose, { Schema } from "mongoose";

const modelName = "TalAccount";

const TalAccountSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  projectId: { type: String, required: true },
  domain: { type: String, required: true, lowercase: true, trim: true },
  name: { type: String, default: "" },
  profileId: { type: String, default: "", index: true },
  score: { type: Number, default: 0 },
  confidence: { type: String, enum: ["High", "Medium", "Low"], default: "Low" },
  status: { type: String, enum: ["relevant", "review", "not_relevant"], default: "review" },
  outcomes: { type: Array, default: [] },
  missing: { type: [String], default: [] },
  state: { type: String, enum: ["candidate", "active", "rejected", "archived"], default: "candidate" },
  priority: { type: String, enum: ["high", "medium", "low"], default: "medium" },
  source: { type: String, enum: ["icp", "search", "manual", "upload"], default: "icp" },
  addedToTalAt: { type: Date, default: null },
  addedToTalBy: { type: String, default: "" },
  stateNote: { type: String, default: "" },
  scoredAt: { type: Date, default: null },
  ownerEmail: { type: String, default: "", lowercase: true, trim: true },
  ownerName: { type: String, default: "" },
  stakeholdersFollow: { type: Boolean, default: true },
  ownerCleared: { type: Boolean, default: false },
  assignedAt: { type: Date, default: null },
}, { timestamps: true });

TalAccountSchema.index({ companyId: 1, projectId: 1, domain: 1 }, { unique: true });
TalAccountSchema.index({ companyId: 1, state: 1, score: -1 });
TalAccountSchema.index({ projectId: 1, state: 1 });
TalAccountSchema.index({ companyId: 1, ownerEmail: 1, state: 1 });
TalAccountSchema.index({ companyId: 1, updatedAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, TalAccountSchema);
