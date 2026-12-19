import mongoose, { Schema } from "mongoose";

const CreditWalletSchema = new Schema({
  companyId: { type: String, required: true, unique: true },
  monthlyAllowance: { type: Number, default: 500 },
  periodKey: { type: String, default: "" },
  allowanceLeft: { type: Number, default: 0 },
  topupLeft: { type: Number, default: 0 },
  rolloverLeft: { type: Number, default: 0 },
  cycle: { type: String, enum: ["calendar", "billing"], default: "calendar" },
  freeReveals: { type: Number, default: 0 },
  lots: {
    type: [new Schema({
      id: { type: String, required: true },
      source: { type: String, default: "" },
      credits: { type: Number, default: 0 },
      left: { type: Number, default: 0 },
      expiresAt: { type: Date, required: true },
    }, { _id: false })],
    default: [],
  },
  allocationOn: { type: Boolean, default: false },
  rev: { type: Number, default: 0 },
}, { timestamps: true });

const CreditAllocationSchema = new Schema({
  companyId: { type: String, required: true },
  email: { type: String, required: true, lowercase: true },
  allocated: { type: Number, default: 0 },
  used: { type: Number, default: 0 },
  by: { type: String, default: "", lowercase: true },
}, { timestamps: true });
CreditAllocationSchema.index({ companyId: 1, email: 1 }, { unique: true });

const CreditSpendSchema = new Schema({
  companyId: { type: String, required: true },
  actor: { type: String, default: "", lowercase: true },
  amount: { type: Number, required: true },
  periodKey: { type: String, default: "" },
  feature: { type: String, default: "" },
  action: { type: String, default: "" },
  description: { type: String, default: "" },
}, { timestamps: true });
CreditSpendSchema.index({ companyId: 1, periodKey: 1, actor: 1 });
CreditSpendSchema.index({ companyId: 1, createdAt: -1 });

const RevealRecordSchema = new Schema({
  companyId: { type: String, required: true },
  contactKey: { type: String, required: true },
  kind: { type: String, enum: ["email", "phone"], required: true },
  status: { type: String, enum: ["revealed", "not_found", "pending", "refunded", "invalid"], default: "revealed" },
  value: { type: String, default: "" },
  credits: { type: Number, default: 0 },
  fromAllowance: { type: Number, default: 0 },
  fromTopup: { type: Number, default: 0 },
  source: { type: String, default: "" },
  origin: { type: String, default: "" },
  actor: { type: String, default: "", lowercase: true },
  projectId: { type: String, default: "" },
  name: { type: String, default: "" },
  title: { type: String, default: "" },
  company: { type: String, default: "" },
  domain: { type: String, default: "" },
  linkedin: { type: String, default: "" },
  token: { type: String, default: "" },
  apolloRequestId: { type: String, default: "" },
  providerId: { type: String, default: "" },
  freeReveal: { type: Boolean, default: false },
  parts: { type: Schema.Types.Mixed, default: null },
  refundedAt: { type: Date, default: null },
  flagStatus: { type: String, enum: ["", "review", "refunded", "kept"], default: "" },
  flaggedBy: { type: String, default: "", lowercase: true },
  flaggedAt: { type: Date, default: null },
  flagResolvedBy: { type: String, default: "" },
  flagResolvedAt: { type: Date, default: null },
  flagNote: { type: String, default: "" },
}, { timestamps: true });

RevealRecordSchema.index({ companyId: 1, contactKey: 1, kind: 1 }, { unique: true });
RevealRecordSchema.index({ flagStatus: 1, flaggedAt: -1 });
RevealRecordSchema.index({ companyId: 1, createdAt: -1 });
RevealRecordSchema.index({ status: 1, createdAt: 1 });
RevealRecordSchema.index({ kind: 1, value: 1 });
RevealRecordSchema.index({ contactKey: 1, kind: 1, status: 1 });

const CreditGrantSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  amount: { type: Number, required: true },
  note: { type: String, default: "" },
  by: { type: String, default: "", lowercase: true },
}, { timestamps: true });

const LeadExportChargeSchema = new Schema({
  companyId: { type: String, required: true },
  leadKey: { type: String, required: true },
  credits: { type: Number, default: 0 },
  actor: { type: String, default: "", lowercase: true },
}, { timestamps: true });
LeadExportChargeSchema.index({ companyId: 1, leadKey: 1 }, { unique: true });

export const CreditWallet = (mongoose.models.CreditWallet as mongoose.Model<mongoose.InferSchemaType<typeof CreditWalletSchema>>)
  || mongoose.model("CreditWallet", CreditWalletSchema);
export const RevealRecord = (mongoose.models.RevealRecord as mongoose.Model<mongoose.InferSchemaType<typeof RevealRecordSchema>>)
  || mongoose.model("RevealRecord", RevealRecordSchema);
export const CreditGrant = (mongoose.models.CreditGrant as mongoose.Model<mongoose.InferSchemaType<typeof CreditGrantSchema>>)
  || mongoose.model("CreditGrant", CreditGrantSchema);
export const LeadExportCharge = (mongoose.models.LeadExportCharge as mongoose.Model<mongoose.InferSchemaType<typeof LeadExportChargeSchema>>)
  || mongoose.model("LeadExportCharge", LeadExportChargeSchema);
export const CreditAllocation = (mongoose.models.CreditAllocation as mongoose.Model<mongoose.InferSchemaType<typeof CreditAllocationSchema>>)
  || mongoose.model("CreditAllocation", CreditAllocationSchema);
export const CreditSpend = (mongoose.models.CreditSpend as mongoose.Model<mongoose.InferSchemaType<typeof CreditSpendSchema>>)
  || mongoose.model("CreditSpend", CreditSpendSchema);
