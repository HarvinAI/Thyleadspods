import mongoose, { Schema } from "mongoose";

const modelName = "AuditLog";

const AuditLogSchema = new Schema({
  orgId: { type: String, default: "" },
  projectId: { type: String, default: "" },
  actorEmail: { type: String, default: "" },
  action: { type: String, required: true },
  targetEmail: { type: String, default: "" },
  meta: { type: Schema.Types.Mixed, default: undefined },
  at: { type: Date, default: Date.now },
}, { strict: false });

AuditLogSchema.index({ orgId: 1, at: -1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, AuditLogSchema);
