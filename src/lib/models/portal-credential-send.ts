import mongoose, { Schema } from "mongoose";

const modelName = "PortalCredentialSend";

const PortalCredentialSendSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  clientName: { type: String, default: "" },
  portalEmail: { type: String, default: "" },
  recipients: { type: [String], default: [] },
  sentBy: { type: String, default: "" },
  sentAt: { type: Date, default: Date.now },
}, { strict: false, timestamps: true });

PortalCredentialSendSchema.index({ projectId: 1, sentAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, PortalCredentialSendSchema);
