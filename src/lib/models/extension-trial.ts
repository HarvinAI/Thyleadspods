import mongoose, { Schema } from "mongoose";

const modelName = "ExtensionTrial";

const ExtensionTrialSchema = new Schema({
  holder: { type: String, required: true, unique: true },
  searches: { type: Number, default: 0 },
  emails: { type: Number, default: 0 },
  phones: { type: Number, default: 0 },
  searchKeys: { type: [String], default: [] },
  emailKeys: { type: [String], default: [] },
  phoneKeys: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ExtensionTrialSchema);
