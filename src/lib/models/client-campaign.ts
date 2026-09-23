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
  /**
   * Where this campaign actually runs, when it is not the legacy Smartlead column.
   *
   * `activeProvider` + `providerExternalId` are the campaign's own answer; the
   * ExecutionBinding rows are the engine's. They are kept in step by the engine and read
   * in that order by activeBindingFor(), so a campaign adopted from a provider dashboard
   * and one published from here look identical to everything downstream.
   */
  activeProvider: { type: String, default: "" },
  providerExternalId: { type: String, default: "", index: true },
}, { strict: false, timestamps: true });

ClientCampaignSchema.index({ projectId: 1, archived: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ClientCampaignSchema);
