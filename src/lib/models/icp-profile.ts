import mongoose, { Schema } from "mongoose";

const modelName = "IcpProfile";

const RuleSchema = new Schema({
  id: { type: String, required: true },
  attribute: { type: String, required: true },
  condition: { type: String, required: true },
  values: { type: [String], default: [] },
  min: { type: Number, default: null },
  max: { type: Number, default: null },
  priority: { type: String, enum: ["required", "preferred"], default: "required" },
  missing: { type: String, enum: ["research", "exclude", "review", "ignore"], default: "research" },
}, { _id: false });

const IcpProfileSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  industries: { type: [String], default: [] },
  locations: { type: [String], default: [] },
  staffLocations: { type: [String], default: [] },
  staffMinPct: { type: Number, default: null },
  excludeLocations: { type: [String], default: [] },
  // Older profiles: "exclude" meant every location was excluded. Read through splitLocations().
  locationMode: { type: String, enum: ["include", "exclude"], default: "include" },
  sizeMin: { type: Number, default: null },
  sizeMax: { type: Number, default: null },
  revenueMin: { type: Number, default: null },
  revenueMax: { type: Number, default: null },
  technologies: { type: [String], default: [] },
  businessModel: { type: String, default: "" },
  titles: { type: [String], default: [] },
  mauMin: { type: Number, default: null },
  mauMax: { type: Number, default: null },
  storesMin: { type: Number, default: null },
  storesMax: { type: Number, default: null },
  categories: { type: [String], default: [] },
  customerProfile: { type: String, default: "" },
  fundingStages: { type: [String], default: [] },
  rules: { type: [RuleSchema], default: [] },
  status: { type: String, enum: ["active", "paused"], default: "active" },
  createdBy: { type: String, default: "", lowercase: true, trim: true },
  createdByName: { type: String, default: "" },
  generatedAt: { type: Date, default: null },
  counts: {
    analysed: { type: Number, default: 0 },
    relevant: { type: Number, default: 0 },
    review: { type: Number, default: 0 },
    notRelevant: { type: Number, default: 0 },
  },
}, { timestamps: true });

IcpProfileSchema.index({ companyId: 1, createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, IcpProfileSchema);
