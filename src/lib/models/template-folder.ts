import mongoose, { Schema } from "mongoose";

const modelName = "TemplateFolder";

const TemplateFolderSchema = new Schema({
  id: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  createdBy: { type: String, required: true, index: true },
  name: { type: String, required: true },
  color: { type: String, default: "" },
  templateIds: { type: [String], default: [] },
}, { strict: false, timestamps: true });

TemplateFolderSchema.index({ projectId: 1, createdBy: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, TemplateFolderSchema);
