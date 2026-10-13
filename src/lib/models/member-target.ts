import mongoose, { Schema } from "mongoose";

const modelName = "MemberTarget";

const MemberTargetSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  month: { type: String, required: true },
  role: { type: String, default: "" },
  meetings: { type: Number, default: 0 },
  revenue: { type: Number, default: 0 },
  updatedBy: { type: String, default: "" },
}, { timestamps: true });

MemberTargetSchema.index({ companyId: 1, email: 1, month: 1 }, { unique: true });
MemberTargetSchema.index({ companyId: 1, month: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, MemberTargetSchema);
