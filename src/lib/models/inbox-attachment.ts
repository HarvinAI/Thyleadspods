import mongoose, { Schema } from "mongoose";

const modelName = "InboxAttachment";

// Temporary store for reply attachments. Smartlead's reply API requires a
// publicly-fetchable file_url (not inline base64), so we persist the bytes here
// and expose them at /api/inbox/attachment/[id]. Auto-expires after 7 days.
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
