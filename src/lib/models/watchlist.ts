import mongoose, { Schema } from "mongoose";

const modelName = "Watchlist";

const WatchlistSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  createdBy: { type: String, default: "" },
  acctKeys: { type: [String], default: [] },
  kind: { type: String, default: "list" },
  companyId: { type: String, default: "", index: true },
  ownerEmail: { type: String, default: "" },
  createdByName: { type: String, default: "" },
  description: { type: String, default: "" },
  starred: { type: Boolean, default: false },
  items: { type: [new Schema({ projectId: String, acctKey: String, addedAt: Date }, { _id: false })], default: [] },
  icp: { type: Schema.Types.Mixed, default: null },
  listType: { type: String, default: "accounts" },
  captured: { type: [new Schema({ key: String, addedAt: Date, data: { type: Schema.Types.Mixed, default: {} } }, { _id: false })], default: [] },
}, { timestamps: true });

WatchlistSchema.index({ projectId: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, WatchlistSchema);
