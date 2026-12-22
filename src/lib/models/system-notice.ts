import mongoose, { Schema } from "mongoose";

const modelName = "SystemNotice";

const SystemNoticeSchema = new Schema({
  key: { type: String, required: true, unique: true },
  noticeId: { type: String, default: "" },
  reason: { type: String, default: "update" },
  startedAt: { type: Date, default: null },
  until: { type: Date, default: null },
  by: { type: String, default: "" },
}, { timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SystemNoticeSchema);
