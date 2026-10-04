import mongoose, { Schema } from "mongoose";

const DialerContactNameSchema = new Schema({
  number: { type: String, required: true, unique: true, index: true },
  name: { type: String, default: "" },
  setBy: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerContactName";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerContactNameSchema);
