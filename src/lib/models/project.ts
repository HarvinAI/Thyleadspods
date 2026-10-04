import mongoose, { Schema } from "mongoose";

const modelName = "Project";

const ProjectSchema = new Schema({
  id: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  clientName: { type: String, required: true },
  formerNames: { type: [String], default: [] },
  assignedPod: { type: String, required: true },
  monthlyTargetExternal: { type: Number, default: 0 },
  weeklyTargetExternal: { type: Number, default: 0 },
  monthlyTargetInternal: { type: Number, default: 0 },
  targetsAchieved: { type: Number, default: 0 },
  meetingCompleted: { type: Number, default: 0 },
  meetingBooked: { type: Number, default: 0 },
  archived: { type: Boolean, default: false },
  archivedAt: { type: String, default: "" },
  signalWeights: { type: Schema.Types.Mixed, default: {} },

  companyId: { type: String, default: "", index: true },
  sdrEmail: { type: String, default: "", index: true },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ProjectSchema);
