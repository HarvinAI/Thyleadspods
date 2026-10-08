import mongoose, { Schema } from "mongoose";

const modelName = "Opportunity";

export const OPP_STAGES = ["discovery", "qualification", "evaluation", "solutioning", "proposal", "negotiation", "closed_won", "closed_lost"] as const;
export type OppStage = (typeof OPP_STAGES)[number];

const Person = new Schema({
  name: { type: String, default: "" },
  title: { type: String, default: "" },
  email: { type: String, default: "" },
  phone: { type: String, default: "" },
  linkedin: { type: String, default: "" },
  role: { type: String, default: "" },
}, { _id: false });

const Member = new Schema({
  email: { type: String, default: "" },
  name: { type: String, default: "" },
  title: { type: String, default: "" },
  label: { type: String, default: "" },
}, { _id: false });

const Note = new Schema({
  id: { type: String, default: "" },
  by: { type: String, default: "" },
  byName: { type: String, default: "" },
  text: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { _id: false });

const Activity = new Schema({
  id: { type: String, default: "" },
  kind: { type: String, default: "" },
  title: { type: String, default: "" },
  detail: { type: String, default: "" },
  source: { type: String, default: "Harvin" },
  by: { type: String, default: "" },
  byName: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { _id: false });

const DealRoom = new Schema({
  platform: { type: String, default: "" },
  url: { type: String, default: "" },
  title: { type: String, default: "" },
  shared: { type: [String], default: [] },
  createdAt: { type: Date, default: null },
  createdBy: { type: String, default: "" },
  lastSyncedAt: { type: Date, default: null },
  activity: { type: [Activity], default: [] },
}, { _id: false });

const OpportunitySchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  ownerEmail: { type: String, required: true, lowercase: true, trim: true },
  ownerName: { type: String, default: "" },
  name: { type: String, required: true, trim: true },
  company: { type: String, default: "" },
  domain: { type: String, default: "", lowercase: true, trim: true },
  projectId: { type: String, default: "" },
  industry: { type: String, default: "" },
  companySize: { type: String, default: "" },
  location: { type: String, default: "" },
  website: { type: String, default: "" },
  stage: { type: String, enum: OPP_STAGES, default: "discovery" },
  amount: { type: Number, default: 0 },
  currency: { type: String, default: "INR" },
  closeDate: { type: String, default: "" },
  source: { type: String, default: "" },
  description: { type: String, default: "" },
  painPoints: { type: [String], default: [] },
  contacts: { type: [Person], default: [] },
  team: { type: [Member], default: [] },
  sdrEmail: { type: String, default: "" },
  sdrName: { type: String, default: "" },
  sourceMeetingKey: { type: String, default: "" },
  notes: { type: [Note], default: [] },
  activity: { type: [Activity], default: [] },
  dealRoom: { type: DealRoom, default: null },
  closedAt: { type: Date, default: null },
  lastActivityAt: { type: Date, default: Date.now },
  lastActivityText: { type: String, default: "" },
}, { timestamps: true });

OpportunitySchema.index({ companyId: 1, ownerEmail: 1, stage: 1 });
OpportunitySchema.index({ companyId: 1, ownerEmail: 1, lastActivityAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, OpportunitySchema);
