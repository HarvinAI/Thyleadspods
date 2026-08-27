import mongoose, { Schema } from "mongoose";

/**
 * Permission for one member to look at another's calling.
 *
 * Distinct from a seat grant, which says "this line is yours to work" and replaces
 * whatever the person had. This says only "you may look at theirs" — their calls, their
 * numbers, their figures — and it is additive: somebody keeps their own line and can be
 * given a view of any number of colleagues on top of it.
 *
 * Always read-only. Looking at somebody's calling is not the same as being allowed to
 * call on their behalf, and nothing here grants that.
 */
const DialerViewGrantSchema = new Schema({
  /** The person doing the looking. */
  viewerEmail: { type: String, required: true, index: true },
  /** The person being looked at. */
  subjectEmail: { type: String, required: true, index: true },
  grantedBy: { type: String, default: "" },
}, { timestamps: true });

// One row per pair; granting twice is not two permissions.
DialerViewGrantSchema.index({ viewerEmail: 1, subjectEmail: 1 }, { unique: true });

const modelName = "DialerViewGrant";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerViewGrantSchema);
