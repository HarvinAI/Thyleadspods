import mongoose, { Schema } from "mongoose";

/**
 * One person's authorisation to make calls from the browser.
 *
 * The REST integrations API runs on a single account-wide key, but a softphone is a
 * per-person thing: it registers as that user and rings for them, so it authenticates as
 * them. Those tokens live here, keyed by the calling platform's own user email.
 *
 * Stored rather than held in memory because a refresh token outlives any process, and
 * asking somebody to re-authorise every time the server restarts would be its own bug.
 */
const DialerIdentitySchema = new Schema({
  /** The email on the calling platform — the identity the softphone registers as. */
  email: { type: String, required: true, unique: true, index: true },
  /** The Harvin account that connected it, so we know whose button to light up. */
  linkedBy: { type: String, default: "", index: true },
  accessToken: { type: String, default: "" },
  refreshToken: { type: String, default: "" },
  /** When the access token stops working; refreshed a little before this. */
  expiresAt: { type: Date, default: null },
  orgIdentifier: { type: String, default: "" },
  lastRefreshedAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerIdentity";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerIdentitySchema);
