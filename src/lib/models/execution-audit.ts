import mongoose, { Schema } from "mongoose";

const modelName = "ExecutionAudit";

// "Who stopped this campaign?" has to be answerable months later, including what the
// provider actually replied and whether verification agreed.
const ExecutionAuditSchema = new Schema({
  harvinId: { type: String, default: "", index: true },
  projectId: { type: String, default: "", index: true },
  jobId: { type: String, default: "" },

  actorEmail: { type: String, default: "" },
  action: { type: String, required: true },
  provider: { type: String, default: "" },
  externalId: { type: String, default: "" },

  previousState: { type: String, default: "" },
  requestedState: { type: String, default: "" },
  observedState: { type: String, default: "" },

  outcome: { type: String, enum: ["requested", "sent", "verified", "retried", "failed", "dead"], required: true },
  attempt: { type: Number, default: 0 },
  providerResponse: { type: Schema.Types.Mixed, default: undefined },
  error: { type: String, default: "" },
  at: { type: Date, default: Date.now, index: true },
}, { strict: false });

ExecutionAuditSchema.index({ harvinId: 1, at: -1 });
ExecutionAuditSchema.index({ at: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ExecutionAuditSchema);
