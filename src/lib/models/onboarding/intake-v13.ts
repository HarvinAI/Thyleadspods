import mongoose, { Schema } from "mongoose";

const modelName = "OnboardingIntakeV13";

const IntakeSchema = new Schema({
  id: { type: String, required: true, unique: true, index: true },
  clientName: { type: String, required: true, index: true },
  projectId: { type: String, default: "", index: true },
  status: { type: String, enum: ["draft", "sent", "in_progress", "submitted"], default: "draft", index: true },
  createdBy: { type: String, default: "" },
  submittedBy: { type: String, default: "" },
  submittedAt: { type: Date, default: null },
  formSentAt: { type: Date, default: null },
  formSentBy: { type: String, default: "" },
  notificationEmailsAtSend: { type: [String], default: [] },
  clientLastViewedAt: { type: Date, default: null },
  clientLastEditedAt: { type: Date, default: null },
  answers: { type: Schema.Types.Mixed, default: {} },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, IntakeSchema);
