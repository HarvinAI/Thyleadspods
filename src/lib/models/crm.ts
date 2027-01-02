import mongoose, { Schema } from "mongoose";

function model(name: string, schema: Schema) {
  if (mongoose.models[name]) delete mongoose.models[name];
  const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
  if (schemas.modelSchemas?.[name]) delete schemas.modelSchemas[name];
  return mongoose.model(name, schema);
}

const ConnectionSchema = new Schema({
  companyId: { type: String, required: true },
  provider: { type: String, enum: ["hubspot", "salesforce"], required: true },
  status: { type: String, enum: ["active", "paused", "reconnect"], default: "active" },
  accountId: { type: String, default: "" },
  accountName: { type: String, default: "" },
  accountUrl: { type: String, default: "" },
  apiBase: { type: String, default: "" },
  loginHost: { type: String, default: "" },
  apiVersion: { type: String, default: "" },
  scopes: { type: [String], default: [] },
  accessToken: { type: String, default: "" },
  refreshToken: { type: String, default: "" },
  tokenExpiresAt: { type: Date, default: null },
  refreshLockUntil: { type: Date, default: null },
  connectedBy: { type: String, default: "" },
  connectedAt: { type: Date, default: null },
  settings: { type: Schema.Types.Mixed, default: {} },
  mapping: { type: Schema.Types.Mixed, default: {} },
  lists: { type: [Schema.Types.Mixed], default: [] },
  cursors: { type: Schema.Types.Mixed, default: {} },
  listId: { type: String, default: "" },
  listRemoved: { type: Boolean, default: false },
  statusDirty: { type: Boolean, default: false },
  resetLists: { type: Boolean, default: false },
  resetAll: { type: Boolean, default: false },
  fullCheckAt: { type: Date, default: null },
  nextSyncAt: { type: Date, default: null },
  leaseUntil: { type: Date, default: null },
  leaseToken: { type: String, default: "" },
  lastSyncAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
  failures: { type: Number, default: 0 },
  progress: { type: String, default: "" },
  totals: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, minimize: false });
ConnectionSchema.index({ companyId: 1, provider: 1 }, { unique: true });
ConnectionSchema.index({ status: 1, nextSyncAt: 1 });

const RecordSchema = new Schema({
  companyId: { type: String, required: true },
  provider: { type: String, required: true },
  object: { type: String, enum: ["company", "contact", "lead", "deal"], required: true },
  crmId: { type: String, required: true },
  parentIds: { type: [String], default: [] },
  domain: { type: String, default: "" },
  domains: { type: [String], default: [] },
  email: { type: String, default: "" },
  linkedin: { type: String, default: "" },
  nameKey: { type: String, default: "" },
  name: { type: String, default: "" },
  values: { type: Schema.Types.Mixed, default: {} },
  customer: { type: Boolean, default: false },
  open: { type: Boolean, default: false },
  won: { type: Boolean, default: false },
  hash: { type: String, default: "" },
  applied: { type: Boolean, default: false },
  listKey: { type: String, default: "" },
}, { timestamps: true, minimize: false });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, crmId: 1 }, { unique: true });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, domains: 1 });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, email: 1 });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, linkedin: 1 });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, nameKey: 1 });
RecordSchema.index({ companyId: 1, provider: 1, object: 1, applied: 1, _id: 1 });

const LinkSchema = new Schema({
  companyId: { type: String, required: true },
  provider: { type: String, required: true },
  kind: { type: String, enum: ["company", "person"], required: true },
  key: { type: String, required: true },
  object: { type: String, default: "" },
  crmId: { type: String, default: "" },
  hashes: { type: Schema.Types.Mixed, default: {} },
  deletedAt: { type: Date, default: null },
  pushedAt: { type: Date, default: null },
  error: { type: String, default: "" },
}, { timestamps: true, minimize: false });
LinkSchema.index({ companyId: 1, provider: 1, kind: 1, key: 1 }, { unique: true });
LinkSchema.index({ companyId: 1, provider: 1, object: 1, crmId: 1 });

const RunSchema = new Schema({
  companyId: { type: String, required: true },
  provider: { type: String, required: true },
  status: { type: String, enum: ["running", "done", "partial", "error"], default: "running" },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date, default: null },
  counts: { type: Schema.Types.Mixed, default: {} },
  errors: { type: [Schema.Types.Mixed], default: [] },
  message: { type: String, default: "" },
}, { suppressReservedKeysWarning: true, minimize: false });
RunSchema.index({ companyId: 1, provider: 1, startedAt: -1 });
RunSchema.index({ startedAt: 1 }, { expireAfterSeconds: 60 * 86_400 });

const StateSchema = new Schema({
  stateHash: { type: String, required: true, unique: true },
  companyId: { type: String, required: true },
  email: { type: String, required: true },
  provider: { type: String, required: true },
  verifier: { type: String, default: "" },
  redirectUri: { type: String, default: "" },
  loginHost: { type: String, default: "" },
  expiresAt: { type: Date, required: true },
});
StateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const CodeSchema = new Schema({
  email: { type: String, required: true },
  hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
});
CodeSchema.index({ email: 1 });
CodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CrmConnection = model("CrmConnection", ConnectionSchema);
export const CrmRecord = model("CrmRecord", RecordSchema);
export const CrmLink = model("CrmLink", LinkSchema);
export const CrmSyncRun = model("CrmSyncRun", RunSchema);
export const CrmOAuthState = model("CrmOAuthState", StateSchema);
export const CrmCode = model("CrmCode", CodeSchema);
