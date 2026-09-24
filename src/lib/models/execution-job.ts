import mongoose, { Schema } from "mongoose";

const modelName = "ExecutionJob";

const ExecutionJobSchema = new Schema({
  idempotencyKey: { type: String, required: true, unique: true },

  operation: { type: String, required: true },
  channel: { type: String, default: "email" },
  provider: { type: String, required: true },

  harvinId: { type: String, default: "", index: true },
  externalId: { type: String, default: "" },
  projectId: { type: String, default: "" },
  payload: { type: Schema.Types.Mixed, default: undefined },

  status: {
    type: String,
    enum: ["queued", "running", "verifying", "succeeded", "failed", "dead"],
    default: "queued",
    index: true,
  },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 6 },
  nextRunAt: { type: Date, default: Date.now, index: true },
  leaseUntil: { type: Date, default: null },

  lastError: { type: String, default: "" },
  result: { type: Schema.Types.Mixed, default: undefined },

  requestedBy: { type: String, default: "" },
  startedAt: { type: Date, default: null },
  finishedAt: { type: Date, default: null },
}, { timestamps: true });

ExecutionJobSchema.index({ status: 1, nextRunAt: 1 });
ExecutionJobSchema.index({ createdAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ExecutionJobSchema);
