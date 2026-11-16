import mongoose, { Schema } from "mongoose";

const modelName = "EnterpriseCompany";

const EnterpriseCompanySchema = new Schema({
  companyId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  domain: { type: String, default: "", index: true },
  logoUrl: { type: String, default: "" },

  ownerEmail: { type: String, default: "", index: true },
  seats: { type: Number, default: 10 },
  plan: { type: String, default: "" },
  tier: { type: String, default: "" },

  createdAt: { type: Date, default: Date.now },
  createdBy: { type: String, default: "" },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, EnterpriseCompanySchema);
