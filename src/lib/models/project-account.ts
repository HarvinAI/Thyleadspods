import mongoose, { Schema } from "mongoose";

const modelName = "ProjectAccount";

const ProjectAccountSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  domain: { type: String, required: true },
  acctKey: { type: String, default: "", index: true },
  company: { type: String, default: "" },
  rootKey: { type: String, default: "" },
  dnc: { type: Boolean, default: false },
  extras: { type: Schema.Types.Mixed, default: {} },
  tags: { type: [String], default: [] },
  leadCount: { type: Number, default: 0 },
  leadList: { type: Array, default: [] },
  score: { type: Number, default: null },
  signals: { type: Schema.Types.Mixed, default: null },
  signalScore: { type: Number, default: null },
  signalsRefreshedAt: { type: Date, default: null },
  addedOn: { type: String, default: "" },
  importedAt: { type: Date, default: null },   // stable first-import time (set once on insert)
  verified: { type: Boolean, default: false },
  verifiedAt: { type: Date, default: null },
  verifiedBy: { type: String, default: "" },
  campaignIds: { type: [String], default: [] },
  campaignNames: { type: Schema.Types.Mixed, default: {} },
  inCampaignAt: { type: Date, default: null },
  junk: { type: Boolean, default: false },
  inSheet: { type: Boolean, default: false },
  leadDerived: { type: Boolean, default: false },
  syncedAt: { type: Date, default: null },
}, { timestamps: true });

ProjectAccountSchema.index({ projectId: 1, acctKey: 1 }, { unique: true });
ProjectAccountSchema.index({ projectId: 1, domain: 1 });
ProjectAccountSchema.index({ projectId: 1, score: -1 });
ProjectAccountSchema.index({ projectId: 1, signalScore: -1 });
ProjectAccountSchema.index({ projectId: 1, company: 1 });
ProjectAccountSchema.index({ projectId: 1, rootKey: 1 });
ProjectAccountSchema.index({ projectId: 1, verified: 1 });
ProjectAccountSchema.index({ projectId: 1, leadDerived: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ProjectAccountSchema);
