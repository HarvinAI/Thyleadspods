import mongoose, { Schema } from "mongoose";

/**
 * Who answered a call on a shared line.
 *
 * When two people share a line both their browsers ring, and both can reach for it. The
 * platform will settle who gets the audio, but it settles it silently: the loser's phone
 * simply stops, with no way to tell "somebody else took it" from "the caller gave up".
 *
 * So the answer is claimed here first. The unique index is the whole mechanism — two
 * simultaneous claims, one insert succeeds and the other fails, and the one that failed
 * knows exactly who took it and can say so.
 */
const DialerCallClaimSchema = new Schema({
  /**
   * Identifies one ringing call across the browsers that can see it.
   *
   * Built from the line and the caller rather than the platform's call id, which is not
   * exposed to the browser until after the call is answered — too late to be the thing
   * that decides who answers.
   */
  callKey: { type: String, required: true, unique: true },
  memberEmail: { type: String, default: "" },
  memberName: { type: String, default: "" },
  numberId: { type: String, default: "" },
  fromNumber: { type: String, default: "" },
  at: { type: Date, default: Date.now },
}, { timestamps: true });

// A claim is only interesting while the call is live. Expiring them keeps a missed
// release from blocking the same caller ringing back a few minutes later.
DialerCallClaimSchema.index({ at: 1 }, { expireAfterSeconds: 7200 });

const modelName = "DialerCallClaim";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallClaimSchema);
