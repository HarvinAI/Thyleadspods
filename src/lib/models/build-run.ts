import mongoose, { Schema } from "mongoose";

const StageSchema = new Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  status: { type: String, enum: ["pending", "running", "done", "skipped", "error", "paused"], default: "pending" },
  detail: { type: String, default: "" },
  startedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
}, { _id: false });

const TaskSchema = new Schema({
  id: { type: String, required: true },
  kind: { type: String, enum: ["score", "leads", "fresh", "linkedin", "extras", "lead_extras", "emails"], required: true },
  domains: { type: [String], default: [] },
  jobId: { type: String, default: "" },
  status: { type: String, enum: ["pending", "running", "done", "error"], default: "pending" },
  attempts: { type: Number, default: 0 },
  progress: { type: String, default: "" },
  error: { type: String, default: "" },
  startedAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  relaxed: { type: Boolean, default: false },
  via: { type: String, default: undefined },
  movedAt: { type: Date, default: null },
  columns: { type: [String], default: undefined },
}, { _id: false });

const BuildRunSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  projectId: { type: String, required: true },
  actor: { type: String, default: "", lowercase: true },
  actorName: { type: String, default: "" },
  journey: { type: String, enum: ["enrich", "generate"], required: true },
  name: { type: String, default: "" },
  saved: { type: Boolean, default: true },
  favorite: { type: Boolean, default: false },
  profileId: { type: String, default: "" },
  icp: { type: Schema.Types.Mixed, default: {} },
  context: { type: Schema.Types.Mixed, default: {} },
  scoring: { type: Boolean, default: true },
  leadMode: { type: String, enum: ["", "all", "selected", "none"], default: "" },
  fields: { type: Schema.Types.Mixed, default: {} },
  customFields: { type: Schema.Types.Mixed, default: [] },
  leadCustomFields: { type: Schema.Types.Mixed, default: [] },
  followUp: { type: [String], default: [] },
  profileFields: { type: Schema.Types.Mixed, default: {} },
  uploads: { type: Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ["queued", "running", "done", "partial", "error", "cancelled", "draft"], default: "queued", index: true },
  stages: { type: [StageSchema], default: [] },
  tasks: { type: [TaskSchema], default: [] },
  counts: { type: Schema.Types.Mixed, default: {} },
  estimateMinutes: { type: Number, default: 0 },
  planCredits: { type: Number, default: 0 },
  message: { type: String, default: "" },
  errors: { type: [String], default: [] },
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
  leaseUntil: { type: Date, default: null },
  lastBackendAt: { type: Date, default: null },
  addedToTal: { type: Number, default: 0 },
  companiesAt: { type: Date, default: null },
  leadsBlocked: { type: Boolean, default: false },
  stoppedByUser: { type: Boolean, default: false },
  leadRetryAt: { type: Date, default: null, index: true },
  leadRetries: { type: Number, default: 0 },
  batches: { type: Number, default: 1 },
  batchesRequested: { type: Number, default: 1 },
  discoverState: { type: Schema.Types.Mixed, default: null },
  discoverExhausted: { type: Boolean, default: false },
  discoverTotal: { type: Number, default: 0 },
  lookalikeAll: { type: Boolean, default: false },
  revenuePaid: { type: Boolean, default: false },
  queuedLeads: { type: [String], default: [] },
}, { timestamps: true, minimize: false });

BuildRunSchema.index({ companyId: 1, createdAt: -1 });
BuildRunSchema.index({ projectId: 1, createdAt: -1 });
BuildRunSchema.index({ status: 1, leaseUntil: 1 });

const BuildAccountSchema = new Schema({
  runId: { type: String, required: true, index: true },
  companyId: { type: String, required: true },
  projectId: { type: String, required: true },
  domain: { type: String, required: true },
  name: { type: String, default: "" },
  source: { type: String, enum: ["uploaded", "from_leads", "discovered"], default: "uploaded" },
  input: { type: Schema.Types.Mixed, default: {} },
  enriched: { type: Schema.Types.Mixed, default: {} },
  estimated: { type: Schema.Types.Mixed, default: {} },
  score: { type: Number, default: null },
  rank: { type: Number, default: null },
  confidence: { type: String, default: "" },
  reason: { type: String, default: "" },
  passed: { type: Boolean, default: null },
  contactStatus: { type: String, default: "" },
  leadSearched: { type: Boolean, default: false },
  excluded: { type: String, default: "" },
  late: { type: Boolean, default: false },
  addedToTal: { type: Boolean, default: false },
  chargedAccount: { type: Boolean, default: false },
  chargedLeads: { type: Boolean, default: false },
  batch: { type: Number, default: 1 },
  premiumCharged: { type: [String], default: [] },
  tried: { type: [String], default: undefined },
  buyer: { type: String, default: "" },
}, { timestamps: true, minimize: false });

BuildAccountSchema.index({ runId: 1, domain: 1 }, { unique: true });
BuildAccountSchema.index({ projectId: 1, domain: 1, updatedAt: -1 });
BuildAccountSchema.index({ runId: 1, score: -1 });
BuildAccountSchema.index({ runId: 1, score: -1, rank: -1 });
BuildAccountSchema.index({ runId: 1, excluded: 1 });

const BuildLeadSchema = new Schema({
  runId: { type: String, required: true, index: true },
  companyId: { type: String, required: true },
  projectId: { type: String, required: true },
  key: { type: String, required: true },
  accountDomain: { type: String, default: "" },
  source: { type: String, enum: ["uploaded", "found"], default: "uploaded" },
  input: { type: Schema.Types.Mixed, default: {} },
  enriched: { type: Schema.Types.Mixed, default: {} },
  matchedTier: { type: String, default: "" },
  emailPendingKey: { type: String, default: "" },
  emailPendingAt: { type: Date, default: null },
  phonePendingKey: { type: String, default: "" },
  phonePendingAt: { type: Date, default: null },
}, { timestamps: true, minimize: false });

BuildLeadSchema.index({ runId: 1, key: 1 }, { unique: true });
BuildLeadSchema.index({ runId: 1, accountDomain: 1 });
BuildLeadSchema.index({ projectId: 1, accountDomain: 1 });

const BuildContextSchema = new Schema({
  companyId: { type: String, required: true, unique: true },
  overview: { type: String, default: "" },
  products: { type: String, default: "" },
  won: { type: String, default: "" },
  lost: { type: String, default: "" },
  clients: { type: String, default: "" },
  dnc: { type: String, default: "" },
  leadTargets: { type: String, default: "" },
  topTitles: { type: String, default: "" },
  seniority: { type: String, default: "" },
  leadRegions: { type: String, default: "" },
  leadAvoid: { type: String, default: "" },
  pitch: { type: String, default: "" },
  sellsTo: { type: String, default: "" },
  updatedBy: { type: String, default: "" },
}, { timestamps: true });

const ClientCompanyProfileSchema = new Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  name: { type: String, default: "" },
  domain: { type: String, default: "" },
  overview: { type: String, default: "" },
  products: { type: String, default: "" },
  won: { type: String, default: "" },
  lost: { type: String, default: "" },
  clients: { type: String, default: "" },
  dnc: { type: String, default: "" },
  leadTargets: { type: String, default: "" },
  topTitles: { type: String, default: "" },
  seniority: { type: String, default: "" },
  leadRegions: { type: String, default: "" },
  leadAvoid: { type: String, default: "" },
  pitch: { type: String, default: "" },
  sellsTo: { type: String, default: "" },
  createdBy: { type: String, default: "" },
  updatedBy: { type: String, default: "" },
}, { timestamps: true });

function model(name: string, schema: Schema) {
  if (mongoose.models[name]) delete mongoose.models[name];
  const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
  if (schemas.modelSchemas?.[name]) delete schemas.modelSchemas[name];
  return mongoose.model(name, schema);
}

export const BuildRun = model("BuildRun", BuildRunSchema);
const HarvinFoundSchema = new Schema({
  _id: { type: String, required: true },
  companyId: { type: String, required: true },
  domain: { type: String, required: true },
}, { versionKey: false });
HarvinFoundSchema.index({ companyId: 1, domain: 1 });

export const HarvinFound = (mongoose.models.HarvinFound as mongoose.Model<mongoose.InferSchemaType<typeof HarvinFoundSchema>>)
  || mongoose.model("HarvinFound", HarvinFoundSchema);
export const BuildAccount = model("BuildAccount", BuildAccountSchema);
export const BuildLead = model("BuildLead", BuildLeadSchema);
export const BuildContext = model("BuildContext", BuildContextSchema);
export const ClientCompanyProfile = model("ClientCompanyProfile", ClientCompanyProfileSchema);
