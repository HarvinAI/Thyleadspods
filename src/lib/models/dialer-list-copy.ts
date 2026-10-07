import mongoose, { Schema } from "mongoose";

const ContactSchema = new Schema({
  name: { type: String, default: "" },
  number: { type: String, default: "" },
  role: { type: String, default: "" },
  company: { type: String, default: "" },
}, { _id: false });

const DialerListCopySchema = new Schema({
  owner: { type: String, required: true, index: true },
  listId: { type: String, default: "", index: true },
  title: { type: String, default: "" },
  contacts: { type: [ContactSchema], default: [] },
  createdBy: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerListCopy";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerListCopySchema);
