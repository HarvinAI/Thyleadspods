import mongoose, { Schema } from "mongoose";

const modelName = "Watchlist";

const WatchlistSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  createdBy: { type: String, default: "" },
  acctKeys: { type: [String], default: [] },
}, { timestamps: true });

WatchlistSchema.index({ projectId: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, WatchlistSchema);
