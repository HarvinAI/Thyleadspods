import mongoose, { Schema } from "mongoose";

const modelName = "CompanyRating";

export const RATINGS = ["high", "medium", "low", "no"] as const;
export type Rating = (typeof RATINGS)[number];

const CompanyRatingSchema = new Schema({
  companyId: { type: String, required: true },
  domain: { type: String, required: true },
  name: { type: String, default: "" },
  rating: { type: String, enum: RATINGS, required: true },
  by: { type: String, default: "", lowercase: true },
}, { timestamps: true });

CompanyRatingSchema.index({ companyId: 1, domain: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CompanyRatingSchema);
