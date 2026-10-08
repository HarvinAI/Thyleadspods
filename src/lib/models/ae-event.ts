import mongoose, { Schema } from "mongoose";

const modelName = "AeEvent";

export const AE_EVENT_KINDS = ["ae", "internal"] as const;

const AeEventSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  ownerEmail: { type: String, required: true, lowercase: true, trim: true },
  kind: { type: String, enum: AE_EVENT_KINDS, default: "ae" },
  title: { type: String, required: true, trim: true },
  meetingType: { type: String, default: "" },
  stage: { type: String, default: "" },
  startAt: { type: Number, required: true },
  durationMin: { type: Number, default: 30 },
  tz: { type: String, default: "" },
  platform: { type: String, default: "Google Meet" },
  link: { type: String, default: "" },
  company: { type: String, default: "" },
  domain: { type: String, default: "", lowercase: true, trim: true },
  projectId: { type: String, default: "" },
  contactName: { type: String, default: "" },
  contactTitle: { type: String, default: "" },
  contactEmail: { type: String, default: "" },
  contactPhone: { type: String, default: "" },
  attendees: { type: String, default: "" },
  opportunityId: { type: String, default: "" },
  notes: { type: String, default: "" },
  status: { type: String, default: "scheduled" },
  outcome: { type: String, default: "" },
  feedback: { type: String, default: "" },
  ai: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true });

AeEventSchema.index({ companyId: 1, ownerEmail: 1, startAt: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AeEventSchema);
