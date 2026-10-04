import mongoose, { Schema } from "mongoose";

const modelName = "CampaignSnapshot";

const CampaignSnapshotSchema = new Schema({
  localId: { type: String, required: true, unique: true },
  smartleadCampaignId: { type: Number, required: true, index: true },
  projectId: { type: String, default: "", index: true },
  analytics: { type: Schema.Types.Mixed, default: null },
  sequences: { type: Array, default: [] },
  editorSequences: { type: Array, default: [] },
  emailAccounts: { type: Array, default: [] },
  schedule: { type: Schema.Types.Mixed, default: null },
  sequenceBreakup: { type: Array, default: [] },
  dailyReach: { type: Array, default: [] },
  leadSample: { type: Array, default: [] },
  totalLeads: { type: Number, default: 0 },
  leadStatusCounts: { type: Schema.Types.Mixed, default: {} },
  coverageDomains: { type: [String], default: [] },
  uniqueReplies: { type: Number, default: 0 },
  positiveReplies: { type: Number, default: 0 },
  statsSampled: { type: Boolean, default: false },
  analyticsSyncedAt: { type: Date, default: null },
  syncedAt: { type: Date, default: null },
  requestedAt: { type: Date, default: null },
  syncingAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
}, { timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CampaignSnapshotSchema);
