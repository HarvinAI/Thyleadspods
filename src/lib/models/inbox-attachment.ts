import mongoose, { Schema } from "mongoose";

const modelName = "InboxAttachment";

const InboxAttachmentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, default: "attachment" },
  type: { type: String, default: "application/octet-stream" },
  dataBase64: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
});

InboxAttachmentSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, InboxAttachmentSchema);
