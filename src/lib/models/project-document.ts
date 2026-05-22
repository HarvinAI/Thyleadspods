import mongoose, { Schema } from "mongoose";

const modelName = "ProjectDocument";

const ProjectDocumentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  mimeType: { type: String, default: "" },
  size: { type: Number, default: 0 },
  category: { type: String, default: "general" },
  description: { type: String, default: "" },
  content: { type: Buffer, select: false },
  uploadedBy: { type: String, default: "" },
  uploadedByRole: { type: String, default: "" },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ProjectDocumentSchema);
