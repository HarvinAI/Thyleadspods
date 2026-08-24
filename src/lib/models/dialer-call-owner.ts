import mongoose, { Schema } from "mongoose";

/**
 * Which of our people made a call.
 *
 * The calling account has a single seat, so every call the platform reports comes back
 * under the same login no matter who was actually on it. That is fine for billing and
 * useless for a call log: "who called this person" is the question the column exists to
 * answer, and the platform cannot answer it.
 *
 * So it is recorded here at the moment of dialling, against the portal member who was
 * signed in — and can be corrected afterwards for calls placed outside the dashboard,
 * which the platform will never attribute at all.
 */
const DialerCallOwnerSchema = new Schema({
  /** The platform's call id, once it is known. Not every attribution has one yet. */
  callId: { type: String, default: "", index: true },
  /** Always recorded: it is how an attribution is matched to a call before the id exists. */
  number: { type: String, required: true, index: true },
  /** When the call was placed, for matching within a window. */
  at: { type: Date, default: Date.now, index: true },
  memberEmail: { type: String, default: "" },
  memberName: { type: String, default: "" },
  /** Set when somebody corrected it by hand, so an automatic write never overwrites them. */
  manual: { type: Boolean, default: false },
  /**
   * Which client this call belongs to, when somebody says so directly.
   *
   * Normally inferred from where the number was imported, but inference cannot cover a
   * number nobody imported — which is most of them. Stated here, it outranks the guess.
   */
  client: { type: String, default: "" },
}, { timestamps: true });

DialerCallOwnerSchema.index({ number: 1, at: -1 });

const modelName = "DialerCallOwner";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallOwnerSchema);
