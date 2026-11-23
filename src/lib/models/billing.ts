import mongoose, { Schema } from "mongoose";

const PlanSchema = new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  interval: { type: String, enum: ["monthly", "yearly"], default: "monthly" },
  price: { type: Number, required: true },
  credits: { type: Number, default: 0 },
  seats: { type: Number, default: 0 },
  features: { type: [String], default: [] },
  highlight: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  sort: { type: Number, default: 0 },
  rzpPlans: { type: [{ mode: String, price: Number, planId: String, currency: String }], default: [] },
  tier: { type: String, default: "" },
}, { timestamps: true });

const PackSchema = new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  credits: { type: Number, required: true },
  price: { type: Number, required: true },
  active: { type: Boolean, default: true },
  sort: { type: Number, default: 0 },
  months: { type: Number, default: 12 },
}, { timestamps: true });

const SubscriptionSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  mode: { type: String, enum: ["test", "live"], default: "test" },
  planId: { type: String, default: "" },
  plan: { type: Schema.Types.Mixed, default: {} },
  rzpSubscriptionId: { type: String, required: true, unique: true },
  status: { type: String, default: "created", index: true },
  currentStart: { type: Date, default: null },
  currentEnd: { type: Date, default: null },
  cancelAtEnd: { type: Boolean, default: false },
  shortUrl: { type: String, default: "" },
  createdBy: { type: String, default: "", lowercase: true },
  endedAt: { type: Date, default: null },
  pendingPlanId: { type: String, default: "" },
  pendingRzpPlanId: { type: String, default: "" },
  pendingPlan: { type: Schema.Types.Mixed, default: null },
  prepaid: { type: Boolean, default: false },
  reminderSentAt: { type: Date, default: null },
}, { timestamps: true });

SubscriptionSchema.index({ companyId: 1, createdAt: -1 });
SubscriptionSchema.index({ prepaid: 1, status: 1, currentEnd: 1 });

const PaymentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  mode: { type: String, enum: ["test", "live"], default: "test" },
  kind: { type: String, enum: ["pack", "subscription", "plan"], required: true },
  status: { type: String, enum: ["created", "paid", "failed"], default: "created", index: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: "INR" },
  credits: { type: Number, default: 0 },
  packId: { type: String, default: "" },
  planId: { type: String, default: "" },
  label: { type: String, default: "" },
  rzpOrderId: { type: String, default: "", index: true },
  rzpPaymentId: { type: String, default: undefined },
  rzpSubscriptionId: { type: String, default: "", index: true },
  method: { type: String, default: "" },
  instrument: { type: Schema.Types.Mixed, default: null },
  by: { type: String, default: "", lowercase: true },
  paidAt: { type: Date, default: null },
  error: { type: String, default: "" },
}, { timestamps: true });

PaymentSchema.index({ rzpPaymentId: 1 }, { unique: true, partialFilterExpression: { rzpPaymentId: { $type: "string" } } });
PaymentSchema.index({ companyId: 1, createdAt: -1 });

const ProfileSchema = new Schema({
  companyId: { type: String, required: true, unique: true },
  name: { type: String, default: "" },
  company: { type: String, default: "" },
  email: { type: String, default: "" },
  gstin: { type: String, default: "" },
  line1: { type: String, default: "" },
  line2: { type: String, default: "" },
  city: { type: String, default: "" },
  state: { type: String, default: "" },
  pincode: { type: String, default: "" },
  country: { type: String, default: "India" },
}, { timestamps: true });

const FxRateSchema = new Schema({
  pair: { type: String, required: true, unique: true },
  rate: { type: Number, required: true },
  source: { type: String, default: "" },
  fetchedAt: { type: Date, default: Date.now },
}, { timestamps: true });

const EventSchema = new Schema({
  eventId: { type: String, required: true, unique: true },
  type: { type: String, default: "" },
  mode: { type: String, default: "" },
}, { timestamps: true });

function model<T extends Schema>(name: string, schema: T) {
  return (mongoose.models[name] as mongoose.Model<mongoose.InferSchemaType<T>>) || mongoose.model(name, schema);
}

export const BillingPlan = model("BillingPlan", PlanSchema);
export const CreditPack = model("CreditPack", PackSchema);
export const BillingSubscription = model("BillingSubscription", SubscriptionSchema);
export const BillingPayment = model("BillingPayment", PaymentSchema);
export const BillingEvent = model("BillingEvent", EventSchema);
export const BillingProfile = model("BillingProfile", ProfileSchema);
export const FxRate = model("FxRate", FxRateSchema);
