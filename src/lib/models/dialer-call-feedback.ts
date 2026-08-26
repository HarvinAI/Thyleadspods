import mongoose, { Schema } from "mongoose";

/**
 * What the person on the call thought of it.
 *
 * Asked for the moment they hang up, because that is the only moment they remember it.
 * A rating and a line of notes is the most that can be collected without the prompt
 * becoming something people close on reflex.
 *
 * Kept here rather than pushed to the platform's own call log: the platform attributes
 * everything on a shared line to the seat owner, so its notes could not say who actually
 * wrote them — which is most of the value.
 */
const DialerCallFeedbackSchema = new Schema({
  /** Last ten digits of the number, matched the way every other dialer record matches. */
  number: { type: String, required: true, index: true },
  /** The platform's call id when it is known by the time this is saved; often it is not. */
  callId: { type: String, default: "" },
  contactName: { type: String, default: "" },
  memberEmail: { type: String, required: true, index: true },
  memberName: { type: String, default: "" },
  /** 1–5. Zero means they skipped the rating but still left notes. */
  /**
   * Which client the call was for.
   *
   * Asked at hang-up because that is the only moment anybody reliably knows. The platform
   * has no idea whose contact a number is, and inferring it from where the number was
   * imported only works for numbers somebody imported — which is most of them, but not
   * the ones dialled by hand.
   */
  client: { type: String, default: "", index: true },
  rating: { type: Number, default: 0, min: 0, max: 5 },
  notes: { type: String, default: "" },
  at: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

DialerCallFeedbackSchema.index({ at: -1 });
DialerCallFeedbackSchema.index({ memberEmail: 1, at: -1 });

const modelName = "DialerCallFeedback";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallFeedbackSchema);
