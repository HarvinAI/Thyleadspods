import mongoose, { Schema } from "mongoose";

const modelName = "ExecutionBinding";

// Harvin's identity for a thing, and the provider's identity for the same thing —
// deliberately separate. CAM-1042 is the campaign; "smartlead / 83920" is merely where
// it currently executes. Repoint the provider fields and CAM-1042 is unchanged, which
// is the whole point: delete the provider tomorrow and Harvin's records still stand.
const ExecutionBindingSchema = new Schema({
  harvinId: { type: String, required: true, index: true },
  kind: { type: String, enum: ["campaign", "lead", "mailbox", "sequence", "message"], required: true },
  channel: { type: String, enum: ["email", "linkedin"], default: "email" },
  provider: { type: String, required: true },
  externalId: { type: String, default: "" },

  // Desired state is Harvin's; provider state is theirs; sync state is the gap between
  // them. Collapsing these into one field is what let "Stop" silently not stop.
  desiredStatus: { type: String, default: "draft" },
  providerStatus: { type: String, default: "unknown" },
  syncStatus: { type: String, enum: ["synced", "pending", "failed", "drifted"], default: "pending", index: true },

  lastDesiredAt: { type: Date, default: null },
  lastVerifiedAt: { type: Date, default: null },
  lastError: { type: String, default: "" },

  projectId: { type: String, default: "", index: true },
  meta: { type: Schema.Types.Mixed, default: undefined },
}, { timestamps: true });

ExecutionBindingSchema.index({ kind: 1, harvinId: 1, provider: 1 }, { unique: true });
ExecutionBindingSchema.index({ provider: 1, externalId: 1 });
ExecutionBindingSchema.index({ syncStatus: 1, updatedAt: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ExecutionBindingSchema);
