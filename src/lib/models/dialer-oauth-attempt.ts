import mongoose, { Schema } from "mongoose";

/**
 * Every time the calling platform sends somebody back from the consent screen.
 *
 * Written because the failure was invisible from this side: the page said nothing, and
 * there was no way to tell "the platform never redirected to us" from "it did and the
 * exchange failed". Those need completely different fixes — one is a redirect URI
 * registered wrongly on their dashboard, the other is ours — and guessing between them
 * costs a round trip through somebody else's browser every time.
 *
 * A short trail, not an audit log: it exists to answer "did they come back, and with
 * what" while somebody is still trying.
 */
const DialerOauthAttemptSchema = new Schema({
  actor: { type: String, default: "", index: true },
  /** The account the platform said was authorised, when it said. */
  email: { type: String, default: "" },
  /** connected | declined | noemail | failed */
  status: { type: String, default: "" },
  why: { type: String, default: "" },
  hadCode: { type: Boolean, default: false },
  at: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

// Kept for a week; long enough to debug an attempt, short enough not to accumulate.
DialerOauthAttemptSchema.index({ at: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

const modelName = "DialerOauthAttempt";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerOauthAttemptSchema);
