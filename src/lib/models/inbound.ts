import mongoose, { Schema } from "mongoose";

const Mixed = Schema.Types.Mixed;

const InboundProfileSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  status: { type: String, enum: ["draft", "active", "inactive"], default: "draft" },
  checks: { type: Mixed, default: {} },
  criteria: { type: Mixed, default: { logic: "AND", items: [] } },
  thresholds: { type: Mixed, default: { qualify: 80, review: 55 } },
  autoQualify: { type: Boolean, default: false },
  updatedBy: { type: String, default: "" },
}, { timestamps: true, minimize: false });

const InboundRuleSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  order: { type: Number, default: 1 },
  status: { type: String, enum: ["draft", "enabled", "disabled"], default: "draft" },
  conditions: { type: [Mixed], default: [] },
  sdrs: { type: [String], default: [] },
  distribution: { type: String, enum: ["round_robin", "queue"], default: "round_robin" },
  unavailable: { type: String, enum: ["fallback", "next_rule"], default: "fallback" },
  rrCounter: { type: Number, default: 0 },
  updatedBy: { type: String, default: "" },
}, { timestamps: true, minimize: false });

const InboundSettingsSchema = new Schema({
  companyId: { type: String, required: true, unique: true },
  fallback: { type: String, enum: ["manager_queue", "sdr"], default: "manager_queue" },
  fallbackSdr: { type: String, default: "" },
  ownerFirst: { type: Boolean, default: true },
  pausedSdrs: { type: [String], default: [] },
  slaMinutes: { type: Number, default: 30 },
  customers: { type: [String], default: [] },
  dnc: { type: [String], default: [] },
  lastQueueSdr: { type: String, default: "" },
}, { timestamps: true });

const InboundSourceSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  kind: { type: String, enum: ["snippet", "webhook"], required: true },
  name: { type: String, required: true },
  platform: { type: String, default: "" },
  key: { type: String, required: true, unique: true },
  allowedOrigins: { type: [String], default: [] },
  forms: { type: [String], default: [] },
  fieldMap: { type: Mixed, default: {} },
  seenFields: { type: [String], default: [] },
  profileId: { type: String, default: "" },
  status: { type: String, enum: ["pending", "connected", "failed", "paused"], default: "pending" },
  lastPingAt: { type: Date, default: null },
  lastPingOrigin: { type: String, default: "" },
  lastEventAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
  lastErrorAt: { type: Date, default: null },
  events: { type: Number, default: 0 },
  failures: { type: Number, default: 0 },
  lastPayload: { type: Mixed, default: null },
}, { timestamps: true, minimize: false });

const InboundEnquirySchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  sourceId: { type: String, default: "", index: true },
  sourceName: { type: String, default: "" },
  eventKey: { type: String, required: true },
  test: { type: Boolean, default: false },
  raw: { type: Mixed, default: {} },
  lead: { type: Mixed, default: {} },
  status: { type: String, enum: ["received", "qualified", "review", "disqualified", "error"], default: "received", index: true },
  score: { type: Number, default: 0 },
  profileId: { type: String, default: "" },
  profileName: { type: String, default: "" },
  evaluation: { type: Mixed, default: null },
  routing: { type: Mixed, default: null },
  assignedTo: { type: String, default: "", index: true },
  assignedAt: { type: Date, default: null },
  qualifiedAt: { type: Date, default: null },
  inQueue: { type: Boolean, default: false },
  error: { type: String, default: "" },
  timeline: { type: [Mixed], default: [] },
}, { timestamps: true, minimize: false });

InboundEnquirySchema.index({ companyId: 1, eventKey: 1 }, { unique: true });
InboundEnquirySchema.index({ companyId: 1, createdAt: -1 });

const InboundActivitySchema = new Schema({
  companyId: { type: String, required: true, index: true },
  kind: { type: String, default: "" },
  title: { type: String, default: "" },
  detail: { type: String, default: "" },
  actor: { type: String, default: "" },
  enquiryId: { type: String, default: "" },
}, { timestamps: true });

InboundActivitySchema.index({ companyId: 1, createdAt: -1 });

function model<T>(name: string, schema: Schema<T>) {
  return (mongoose.models[name] as mongoose.Model<T>) || mongoose.model<T>(name, schema);
}

export const InboundProfile = model("InboundProfile", InboundProfileSchema);
export const InboundRule = model("InboundRule", InboundRuleSchema);
export const InboundSettings = model("InboundSettings", InboundSettingsSchema);
export const InboundSource = model("InboundSource", InboundSourceSchema);
export const InboundEnquiry = model("InboundEnquiry", InboundEnquirySchema);
export const InboundActivity = model("InboundActivity", InboundActivitySchema);
