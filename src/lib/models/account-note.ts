import mongoose, { Schema } from "mongoose";

const modelName = "AccountNote";

const AccountNoteSchema = new Schema({
  id: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  domain: { type: String, required: true },
  body: { type: String, default: "" },
  author: { type: String, default: "" },
}, { timestamps: true });

AccountNoteSchema.index({ projectId: 1, domain: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AccountNoteSchema);
