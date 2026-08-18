import mongoose, { Schema } from "mongoose";

const modelName = "ExecutionJob";

// A durable record of an intent. The user's click survives a provider outage, a deploy,
// or a browser close — the worker keeps retrying until it verifies, or gives up loudly.
const ExecutionJobSchema = new Schema({
  // Same key => same job. This is what makes retries safe: a duplicate enqueue is a
  // no-op rather than a second "add these leads".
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
  // Set while a worker holds the job so a second worker cannot pick it up.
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
