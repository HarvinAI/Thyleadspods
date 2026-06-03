import mongoose, { Schema } from "mongoose";

const modelName = "ScheduledSend";

const ScheduledSendSchema = new Schema({
  threadKey: { type: String, required: true, index: true },
  leadId: { type: Number, required: true },
  campaignId: { type: Number, required: true },
  body: { type: String, default: "" },
  cc: { type: String, default: "" },
  bcc: { type: String, default: "" },
  replyToMessageId: { type: String, default: "" },
  attachments: { type: Array, default: [] },
  sendAt: { type: Date, required: true, index: true },
  timezone: { type: String, default: "UTC" },
  status: { type: String, default: "pending", index: true },
  error: { type: String, default: "" },
  createdBy: { type: String, default: "" },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ScheduledSendSchema);
