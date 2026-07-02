import mongoose, { Schema } from "mongoose";

const modelName = "Organization";

const OrganizationSchema = new Schema({
  orgId: { type: String, required: true, unique: true, index: true },
  projectId: { type: String, required: true, unique: true, index: true },
  name: { type: String, default: "" },
  adminEmail: { type: String, default: "" },
  plan: { type: String, default: "custom" },
  seats: { type: Number, default: 3 },
  createdAt: { type: Date, default: Date.now },
  createdBy: { type: String, default: "" },
  updatedAt: { type: Date, default: Date.now },
}, { strict: false });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, OrganizationSchema);
