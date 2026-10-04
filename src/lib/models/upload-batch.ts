import mongoose, { Schema } from "mongoose";

const modelName = "UploadBatch";

const UploadBatchSchema = new Schema({
  batchId: { type: String, required: true, unique: true },
  projectId: { type: String, required: true, index: true },
  kind: { type: String, enum: ["accounts", "leads"], required: true },
  fileName: { type: String, default: "" },
  uploadedBy: { type: String, default: "" },
  uploadedAt: { type: Date, default: Date.now, index: true },
  rowsInFile: { type: Number, default: 0 },
  added: { type: Number, default: 0 },
  updated: { type: Number, default: 0 },
  headers: { type: [String], default: [] },
  addedKeys: { type: [String], default: [] },
  updatedBefore: { type: [Schema.Types.Mixed], default: [] },
  identities: { type: [String], default: [] },
  undoneAt: { type: Date, default: null },
  undoneBy: { type: String, default: "" },
  undoneRemoved: { type: Number, default: 0 },
  undoneRestored: { type: Number, default: 0 },
  legacy: { type: Boolean, default: false },
}, { strict: false, timestamps: true });

UploadBatchSchema.index({ projectId: 1, kind: 1, uploadedAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, UploadBatchSchema);
