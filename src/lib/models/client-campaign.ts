import mongoose, { Schema } from "mongoose";

const modelName = "ClientCampaign";

// Harvin authors these, rather than mirroring whatever the provider happens to report.
// A mirror can only describe the campaign that already exists somewhere; a spec can
// rebuild it somewhere else, which is what makes a provider swap possible at all.
const ScheduleSchema = new Schema({
  timezone: { type: String, default: "Asia/Kolkata" },
  daysOfWeek: { type: [Number], default: [1, 2, 3, 4, 5] },   // 0=Sun … 6=Sat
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
  // When a human last set the status from the UI. Smartlead's campaign list is cached
  // for 2 minutes and its own API lags a moment behind a status write, so within a short
  // grace window the local value wins — otherwise a pause visibly flips back to Active.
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

  // --- The portable half of the campaign definition -------------------------------
  schedule: { type: ScheduleSchema, default: () => ({}) },
  settings: { type: SettingsSchema, default: () => ({}) },
  // Senders are stored by EMAIL ADDRESS, not by provider account id. The address is the
  // mailbox's real identity and survives a provider change; "smartlead account 20459157"
  // does not exist anywhere else.
  mailboxes: { type: [String], default: [] },
  /**
   * Which sending infrastructure this campaign is meant to run on.
   *
   * A decision, recorded — not a setting that takes effect here. Smartlead's public API
   * carries no infrastructure field on a campaign or a mailbox, and every plausible
   * endpoint 404s; the selector in their dashboard talks to their session-authenticated
   * v2, which our API key is not for. So this is the team's answer to "what should this
   * campaign run on", kept beside the campaign and shown in review, with the switch itself
   * thrown in Smartlead. Wiring it up is a small change if v1 ever exposes the field.
   */
  privateInfra: { type: String, enum: ["multi", "single", "none"], default: "single" },
  /** Set when someone confirms they applied the choice in Smartlead. */
  privateInfraAppliedAt: { type: Date, default: null },
  createdBy: { type: String, default: "" },
  archived: { type: Boolean, default: false },
  tags: { type: [String], default: [] },
}, { strict: false, timestamps: true });

ClientCampaignSchema.index({ projectId: 1, archived: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ClientCampaignSchema);
