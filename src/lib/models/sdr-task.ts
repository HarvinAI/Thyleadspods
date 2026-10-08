import mongoose, { Schema } from "mongoose";

const modelName = "SdrTask";

export const TASK_TYPES = ["email", "call", "linkedin", "meeting", "research", "campaign", "note", "analysis", "crm_update", "preparation", "follow_up", "other"] as const;
export const TASK_PRIORITIES = ["high", "medium", "low"] as const;
export const TASK_STATUSES = ["pending", "in_progress", "not_started", "done"] as const;
export const TASK_SCOPES = ["mine", "account", "campaign"] as const;

export type TaskType = (typeof TASK_TYPES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskScope = (typeof TASK_SCOPES)[number];

const SdrTaskSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  ownerEmail: { type: String, required: true, lowercase: true, trim: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  type: { type: String, enum: TASK_TYPES, default: "other" },
  priority: { type: String, enum: TASK_PRIORITIES, default: "medium" },
  status: { type: String, enum: TASK_STATUSES, default: "pending" },
  dueAt: { type: Date, default: null },
  relatedDomain: { type: String, default: "", lowercase: true, trim: true },
  relatedCompany: { type: String, default: "" },
  relatedContact: { type: String, default: "" },
  projectId: { type: String, default: "" },
  scope: { type: String, enum: TASK_SCOPES, default: "mine" },
  campaignName: { type: String, default: "" },
  completedAt: { type: Date, default: null },
  createdBy: { type: String, default: "" },
}, { timestamps: true });

SdrTaskSchema.index({ companyId: 1, ownerEmail: 1, dueAt: 1 });
SdrTaskSchema.index({ companyId: 1, ownerEmail: 1, status: 1 });
SdrTaskSchema.index({ companyId: 1, ownerEmail: 1, completedAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SdrTaskSchema);
