import mongoose, { Schema } from "mongoose";

const modelName = "OneOnOne";

const OneOnOneSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  headEmail: { type: String, required: true, lowercase: true, trim: true },
  headName: { type: String, default: "" },
  memberEmail: { type: String, required: true, lowercase: true, trim: true },
  memberName: { type: String, default: "" },
  memberRole: { type: String, enum: ["sdr", "ae"], default: "sdr" },
  startAt: { type: Date, required: true },
  durationMin: { type: Number, default: 30 },
  agenda: { type: String, default: "" },
  status: { type: String, enum: ["scheduled", "cancelled"], default: "scheduled" },
}, { timestamps: true });

OneOnOneSchema.index({ companyId: 1, startAt: 1 });
OneOnOneSchema.index({ companyId: 1, memberEmail: 1, startAt: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, OneOnOneSchema);
