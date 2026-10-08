import mongoose, { Schema } from "mongoose";

const modelName = "AeContact";

const Note = new Schema({
  id: { type: String, default: "" },
  by: { type: String, default: "" },
  byName: { type: String, default: "" },
  text: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { _id: false });

const AeContactSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  ownerEmail: { type: String, required: true, lowercase: true, trim: true },
  contactKey: { type: String, required: true, lowercase: true, trim: true },
  name: { type: String, default: "" },
  tags: { type: [String], default: [] },
  notes: { type: [Note], default: [] },
}, { timestamps: true });

AeContactSchema.index({ companyId: 1, ownerEmail: 1, contactKey: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AeContactSchema);
