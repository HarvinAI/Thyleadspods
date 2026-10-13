import mongoose, { Schema } from "mongoose";

const modelName = "CoachingPlan";

export const COACHING_STATUSES = ["active", "completed", "cancelled"] as const;
export type CoachingStatus = (typeof COACHING_STATUSES)[number];

const Action = new Schema({
  id: { type: String, required: true },
  text: { type: String, default: "" },
  dueAt: { type: Date, default: null },
  done: { type: Boolean, default: false },
  doneAt: { type: Date, default: null },
}, { _id: false });

const Comment = new Schema({
  by: { type: String, default: "" },
  byName: { type: String, default: "" },
  text: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { _id: false });

const Activity = new Schema({
  by: { type: String, default: "" },
  byName: { type: String, default: "" },
  text: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { _id: false });

const CoachingPlanSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  memberEmail: { type: String, required: true, lowercase: true, trim: true },
  memberName: { type: String, default: "" },
  memberRole: { type: String, enum: ["sdr", "ae"], default: "sdr" },
  skill: { type: String, required: true, trim: true },
  goal: { type: String, default: "" },
  actions: { type: [Action], default: [] },
  startDate: { type: String, default: "" },
  reviewDate: { type: String, default: "" },
  status: { type: String, enum: COACHING_STATUSES, default: "active" },
  comments: { type: [Comment], default: [] },
  activity: { type: [Activity], default: [] },
  createdBy: { type: String, default: "" },
  createdByName: { type: String, default: "" },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

CoachingPlanSchema.index({ companyId: 1, memberEmail: 1, status: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CoachingPlanSchema);
