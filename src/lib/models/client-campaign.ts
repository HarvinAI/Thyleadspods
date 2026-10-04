import mongoose, { Schema } from "mongoose";

const modelName = "ClientCampaign";

const ScheduleSchema = new Schema({
  timezone: { type: String, default: "Asia/Kolkata" },
  daysOfWeek: { type: [Number], default: [1, 2, 3, 4, 5] },
  startHour: { type: String, default: "09:00" },
  endHour: { type: String, default: "18:00" },
  minGapMinutes: { type: Number, default: 20 },
  maxNewLeadsPerDay: { type: Number, default: 100 },
  startDate: { type: Date, default: null },
}, { _id: false });

const SettingsSchema = new Schema({
  stopOn: { type: String, enum: ["reply", "click", "open"], default: "reply" },
  trackOpens: { type: Boolean, default: true },
  trackClicks: { type: Boolean, default: true },
  plainText: { type: Boolean, default: false },
  espMatching: { type: Boolean, default: false },
  followUpPercentage: { type: Number, default: 100 },
  unsubscribeText: { type: String, default: "" },
}, { _id: false });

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

  schedule: { type: ScheduleSchema, default: () => ({}) },
  settings: { type: SettingsSchema, default: () => ({}) },
  mailboxes: { type: [String], default: [] },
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
