import mongoose, { Schema } from "mongoose";

function fresh(name: string, schema: Schema) {
  if (mongoose.models[name]) delete mongoose.models[name];
  const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
  if (schemas.modelSchemas?.[name]) delete schemas.modelSchemas[name];
  return mongoose.model(name, schema);
}

const NumberSchema = new Schema({
  sid: { type: String, default: "" },
  phoneNumber: { type: String, default: "" },
  friendlyName: { type: String, default: "" },
  country: { type: String, default: "" },
  region: { type: String, default: "" },
  voice: { type: Boolean, default: true },
  sms: { type: Boolean, default: false },
}, { _id: false });

const TelephonyAccountSchema = new Schema({
  tenant: { type: String, required: true, unique: true },
  provider: { type: String, default: "exotel" },
  sid: { type: String, default: "" },
  apiKeySealed: { type: String, default: "" },
  apiTokenSealed: { type: String, default: "" },
  region: { type: String, enum: ["in", "sg"], default: "in" },
  status: { type: String, enum: ["connected", "error", "disconnected"], default: "disconnected" },
  lastError: { type: String, default: "" },
  balance: { type: Number, default: null },
  balanceAt: { type: Date, default: null },
  numbers: { type: [NumberSchema], default: [] },
  numbersAt: { type: Date, default: null },
  defaultCallerId: { type: String, default: "" },
  allowedCountries: { type: [String], default: [] },
  record: { type: Boolean, default: true },
  maxMinutes: { type: Number, default: 60 },
  lowBalanceAt: { type: Number, default: 100 },
  webhookToken: { type: String, default: "", index: true },
  historySyncedTo: { type: Date, default: null },
  connectedBy: { type: String, default: "" },
  connectedAt: { type: Date, default: null },
}, { timestamps: true });

const TelephonyAgentSchema = new Schema({
  tenant: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  phone: { type: String, default: "" },
  callerId: { type: String, default: "" },
  enabled: { type: Boolean, default: true },
  setBy: { type: String, default: "" },
}, { timestamps: true });
TelephonyAgentSchema.index({ tenant: 1, email: 1 }, { unique: true });
TelephonyAgentSchema.index({ tenant: 1, phone: 1 });

const TelephonyCallSchema = new Schema({
  tenant: { type: String, required: true },
  provider: { type: String, default: "exotel" },
  callSid: { type: String, default: "" },
  direction: { type: String, default: "outbound" },
  actorEmail: { type: String, default: "", lowercase: true, trim: true },
  agentPhone: { type: String, default: "" },
  to: { type: String, default: "" },
  toCountry: { type: String, default: "" },
  callerId: { type: String, default: "" },
  contactName: { type: String, default: "" },
  company: { type: String, default: "" },
  leadRef: { type: String, default: "" },
  status: { type: String, default: "queued" },
  agentLeg: { type: String, default: "" },
  customerLeg: { type: String, default: "" },
  answeredAt: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  duration: { type: Number, default: 0 },
  talkSeconds: { type: Number, default: 0 },
  price: { type: Number, default: null },
  recordingUrl: { type: String, default: "" },
  error: { type: String, default: "" },
  notes: { type: String, default: "" },
  outcome: { type: String, default: "" },
  final: { type: Boolean, default: false },
  priced: { type: Boolean, default: false },
  checkedAt: { type: Date, default: null },
}, { timestamps: true });
TelephonyCallSchema.index({ tenant: 1, callSid: 1 }, { unique: true, partialFilterExpression: { callSid: { $gt: "" } } });
TelephonyCallSchema.index({ tenant: 1, createdAt: -1 });
TelephonyCallSchema.index({ tenant: 1, actorEmail: 1, createdAt: -1 });
TelephonyCallSchema.index({ priced: 1, createdAt: -1 });

export const TelephonyAccount = fresh("TelephonyAccount", TelephonyAccountSchema);
export const TelephonyAgent = fresh("TelephonyAgent", TelephonyAgentSchema);
export const TelephonyCall = fresh("TelephonyCall", TelephonyCallSchema);

export type NumberDoc = { sid: string; phoneNumber: string; friendlyName: string; country: string; region: string; voice: boolean; sms: boolean };
export type AccountDoc = {
  tenant: string; provider: string; sid: string; apiKeySealed: string; apiTokenSealed: string; region: "in" | "sg";
  status: "connected" | "error" | "disconnected"; lastError: string; balance: number | null; balanceAt: Date | null;
  numbers: NumberDoc[]; numbersAt: Date | null; defaultCallerId: string; allowedCountries: string[]; record: boolean;
  maxMinutes: number; lowBalanceAt: number; webhookToken: string; historySyncedTo: Date | null; connectedBy: string; connectedAt: Date | null;
};
export type AgentDoc = { tenant: string; email: string; phone: string; callerId: string; enabled: boolean };
export type CallDoc = {
  _id: unknown; tenant: string; callSid: string; direction: string; actorEmail: string; agentPhone: string; to: string; toCountry: string;
  callerId: string; contactName: string; company: string; leadRef: string; status: string; agentLeg: string; customerLeg: string;
  answeredAt: Date | null; startedAt: Date | null; endedAt: Date | null; duration: number; talkSeconds: number; price: number | null;
  recordingUrl: string; error: string; notes: string; outcome: string; final: boolean; priced: boolean; createdAt: Date;
};
