import mongoose, { Schema } from "mongoose";

const modelName = "AccountLeadLink";

const AccountLeadLinkSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  accountId: { type: String, required: true, index: true },
  accountDomain: { type: String, required: true, index: true },
  leadId: { type: String, required: true, index: true },
  leadRowId: { type: String, default: "" },
  name: { type: String, default: "" },
  title: { type: String, default: "" },
  email: { type: String, default: "" },
  campaignIds: { type: [String], default: [] },
  campaignNames: { type: Schema.Types.Mixed, default: {} },
  inCampaignAt: { type: Date, default: null },
  stage: { type: String, default: "icp_in_progress" },
  addedAt: { type: Date, default: null },
  verified: { type: Boolean, default: false },
  dnc: { type: Boolean, default: false },
  dncAt: { type: Date, default: null },
  dncBy: { type: String, default: "" },
}, { timestamps: true });

AccountLeadLinkSchema.index({ projectId: 1, accountDomain: 1 });
AccountLeadLinkSchema.index({ projectId: 1, leadId: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AccountLeadLinkSchema);
