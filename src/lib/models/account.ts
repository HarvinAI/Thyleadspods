import mongoose, { Schema } from "mongoose";

const modelName = "Account";

const AccountSchema = new Schema({
  accountId: { type: String, required: true, unique: true, index: true },
  domain: { type: String, default: "", index: true },
  companyName: { type: String, default: "", index: true },
  companyLinkedinUrl: { type: String, default: "" },
}, { strict: false, timestamps: true });

AccountSchema.index({ companyName: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AccountSchema);
