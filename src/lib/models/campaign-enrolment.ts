import mongoose, { Schema } from "mongoose";

const modelName = "CampaignEnrolment";

const CampaignEnrolmentSchema = new Schema({
  harvinId: { type: String, required: true, index: true },
  projectId: { type: String, default: "", index: true },
  email: { type: String, required: true, lowercase: true, trim: true },

  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  companyName: { type: String, default: "" },
  customFields: { type: Schema.Types.Mixed, default: undefined },

  step: { type: Number, default: 0 },
  lastSentAt: { type: Date, default: null },

  status: {
    type: String,
    enum: ["pending", "in_sequence", "replied", "bounced", "unsubscribed", "completed", "stopped"],
    default: "pending",
    index: true,
  },

  providerLeadIds: { type: Schema.Types.Mixed, default: () => ({}) },

  addedAt: { type: Date, default: Date.now },
  syncedAt: { type: Date, default: null },
}, { timestamps: true });

CampaignEnrolmentSchema.index({ harvinId: 1, email: 1 }, { unique: true });
CampaignEnrolmentSchema.index({ projectId: 1, status: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CampaignEnrolmentSchema);
