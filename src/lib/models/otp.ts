import mongoose, { Schema } from "mongoose";

const modelName = "Otp";

const OtpSchema = new Schema({
  email: { type: String, required: true },
  otp: { type: String, required: true },
  // "mailbox" proves somebody controls a sending address they are attaching to a company
  // workspace. The address is the key here rather than a user's login, which is exactly
  // what makes the existing challenge machinery fit: the code goes to the thing being
  // claimed, and the attempt cap and single-use rules come along unchanged.
  // "mailbox-oauth" is the same idea with the proof coming from the provider instead of
  // from a code we sent: it holds the pending consent between leaving for Microsoft or
  // Google and coming back, which needs exactly this record's lifetime and single use.
  type: { type: String, enum: ["verify", "reset", "login", "mailbox", "mailbox-oauth"], required: true },
  /**
   * The same challenge, openable the other way.
   *
   * One record holds both the six digits and a long random token, so clicking the link in
   * the email and typing the code are two doors into ONE pending sign-in — and using
   * either closes both. Kept sparse because only login challenges mint a token; a
   * password-reset code has no link.
   */
  token: { type: String, index: { unique: true, sparse: true } },
  /**
   * Wrong guesses so far. Six digits is a million possibilities, which sounds like a lot
   * until nothing is counting: at that point the code can simply be enumerated inside its
   * ten-minute life. This is what makes the window finite in tries as well as in time.
   */
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
}, { strict: false });

OtpSchema.index({ email: 1, type: 1 });
OtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, OtpSchema);
