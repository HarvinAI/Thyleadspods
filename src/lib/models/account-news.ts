import mongoose, { Schema } from "mongoose";

const modelName = "AccountNews";

const NewsItemSchema = new Schema({
  title: { type: String, default: "" },
  url: { type: String, default: "" },
  source: { type: String, default: "" },
  snippet: { type: String, default: "" },
  publishedAt: { type: String, default: "" },
  category: { type: String, enum: ["funding", "hiring", "layoff", "scaling", "acquisition", "product", "other"], default: "other" },
  score: { type: Number, default: 0 },
}, { _id: false });

const AccountNewsSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  domain: { type: String, required: true, index: true },
  company: { type: String, default: "" },
  items: { type: [NewsItemSchema], default: [] },
  fetchedAt: { type: Date, default: null },
  error: { type: String, default: "" },
}, { timestamps: true });

AccountNewsSchema.index({ projectId: 1, domain: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AccountNewsSchema);
