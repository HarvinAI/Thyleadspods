import mongoose, { Schema } from "mongoose";

const modelName = "ClientCampaign";

const SequenceStepSchema = new Schema({
  step: { type: Number, default: 1 },
  delayDays: { type: Number, default: 0 },
  subject: { type: String, default: "" },
  body: { type: String, default: "" },
}, { _id: false });

const ClientCampaignSchema = new Schema({
  id: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  clientName: { type: String, default: "" },
  name: { type: String, required: true },
  month: { type: String, default: "" },
  year: { type: Number, default: 0 },
  status: { type: String, enum: ["planning", "active", "paused", "completed", "archived"], default: "planning" },
  statusUpdatedAt: { type: Date, default: null },
  owner: { type: String, default: "" },
  description: { type: String, default: "" },
  targetLeads: { type: Number, default: 0 },
  targetMeetings: { type: Number, default: 0 },
  targetSignups: { type: Number, default: 0 },
  angles: { type: [String], default: [] },
  workingNotes: { type: String, default: "" },
  notWorkingNotes: { type: String, default: "" },
  smartleadCampaignId: { type: Number, default: null },
  sequenceSteps: { type: [SequenceStepSchema], default: [] },
  privateInfra: { type: String, enum: ["multi", "single", "none"], default: "single" },
  privateInfraAppliedAt: { type: Date, default: null },
  createdBy: { type: String, default: "" },
  archived: { type: Boolean, default: false },
  tags: { type: [String], default: [] },
  activeProvider: { type: String, default: "" },
  providerExternalId: { type: String, default: "", index: true },
}, { strict: false, timestamps: true });

ClientCampaignSchema.index({ projectId: 1, archived: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ClientCampaignSchema);
