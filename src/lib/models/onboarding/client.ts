import mongoose, { Schema } from "mongoose";

const modelName = "OnboardingClient";

const OnboardingClientSchema = new Schema({
  name: { type: String, required: true },
  contactEmail: { type: String, default: "" },
  status: { type: String, default: "new_client", index: true },
  ownerEmail: { type: String, default: "" },
  dataTeamEmail: { type: String, default: "" },
  icp: { type: String, default: "" },
  jobTitles: { type: [String], default: [] },
  competitors: { type: [String], default: [] },
  notes: { type: String, default: "" },
  contractSignedAt: { type: Date, default: Date.now },
  formSentAt: { type: Date, default: null },
  formSubmittedAt: { type: Date, default: null },
  accountsSentForApprovalAt: { type: Date, default: null },
  approvedByClientAt: { type: Date, default: null },
  readyAt: { type: Date, default: null },
  createdBy: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
}, { strict: false });

OnboardingClientSchema.index({ name: 1 }, { unique: true });
OnboardingClientSchema.index({ status: 1, updatedAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, OnboardingClientSchema);
