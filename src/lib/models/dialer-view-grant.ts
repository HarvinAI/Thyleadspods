import mongoose, { Schema } from "mongoose";

const DialerViewGrantSchema = new Schema({
  viewerEmail: { type: String, required: true, index: true },
  subjectEmail: { type: String, required: true, index: true },
  grantedBy: { type: String, default: "" },
}, { timestamps: true });

DialerViewGrantSchema.index({ viewerEmail: 1, subjectEmail: 1 }, { unique: true });

const modelName = "DialerViewGrant";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerViewGrantSchema);
