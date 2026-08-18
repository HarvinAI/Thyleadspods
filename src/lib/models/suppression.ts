import mongoose, { Schema } from "mongoose";

const modelName = "Suppression";

// Who must never be emailed, owned by Harvin.
//
// Today this list lives only inside Smartlead, which has two consequences: a provider
// swap would silently re-contact everyone who ever unsubscribed, and the same person can
// opt out of one client's campaign and still be mailed by another. An unsubscribe is a
// promise made on the company's behalf, so the company has to be the one holding it.
//
// Scope: a projectId means "this client only"; an empty projectId is account-wide and
// applies everywhere. Both are checked on every enrolment.
const SuppressionSchema = new Schema({
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  /** Empty string = global suppression across every client. */
  projectId: { type: String, default: "", index: true },

  reason: {
    type: String,
    enum: ["unsubscribed", "hard_bounce", "spam_complaint", "manual", "competitor", "imported"],
    default: "manual",
  },
  /** Where we learned it: "smartlead", "instantly", "inbox", "manual", "import". */
  source: { type: String, default: "manual" },
  note: { type: String, default: "" },

  /** Campaign that triggered it, when there was one — for auditing a disputed opt-out. */
  harvinId: { type: String, default: "" },
  addedBy: { type: String, default: "" },
  addedAt: { type: Date, default: Date.now },
}, { timestamps: true });

// One row per (email, scope). Re-suppressing is an update, never a duplicate.
SuppressionSchema.index({ email: 1, projectId: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SuppressionSchema);
