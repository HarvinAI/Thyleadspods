import mongoose, { Schema } from "mongoose";

const modelName = "Lead";

const LeadSchema = new Schema({
  leadId: { type: String, required: true, unique: true, index: true },
  email: { type: String, default: "", index: true },
  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  fullName: { type: String, default: "" },
  jobTitle: { type: String, default: "" },
  phone: { type: String, default: "" },
  linkedinUrl: { type: String, default: "" },
  accountId: { type: String, default: "", index: true },
  domain: { type: String, default: "", index: true },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, LeadSchema);
