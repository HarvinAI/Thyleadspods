import mongoose, { Schema } from "mongoose";

export const EXCLUSION_KINDS = ["customer", "existing", "opportunity", "dnc", "competitor", "rejected"] as const;
export type ExclusionKind = (typeof EXCLUSION_KINDS)[number];

const ExclusionSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  kind: { type: String, enum: EXCLUSION_KINDS, required: true },
  key: { type: String, required: true },
  domain: { type: String, default: "" },
  name: { type: String, default: "" },
  note: { type: String, default: "" },
  addedBy: { type: String, default: "" },
}, { timestamps: true });

ExclusionSchema.index({ companyId: 1, kind: 1, key: 1 }, { unique: true });

export const RULE_FIELDS = ["industry", "country", "employees", "revenue", "domain", "name"] as const;
export const RULE_OPS = ["contains", "equals", "not_contains", "ends_with", "lt", "gt"] as const;

const ExclusionRuleSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  id: { type: String, required: true, unique: true },
  field: { type: String, enum: RULE_FIELDS, required: true },
  op: { type: String, enum: RULE_OPS, required: true },
  value: { type: String, default: "" },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: "" },
}, { timestamps: true });

export const Exclusion = (mongoose.models.Exclusion as mongoose.Model<mongoose.InferSchemaType<typeof ExclusionSchema>>) || mongoose.model("Exclusion", ExclusionSchema);
export const ExclusionRule = (mongoose.models.ExclusionRule as mongoose.Model<mongoose.InferSchemaType<typeof ExclusionRuleSchema>>) || mongoose.model("ExclusionRule", ExclusionRuleSchema);
