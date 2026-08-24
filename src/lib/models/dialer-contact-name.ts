import mongoose, { Schema } from "mongoose";

/**
 * What we call the person on the other end of a number.
 *
 * The platform only knows a name if one was supplied when the call was placed, so a
 * number dialled from the keypad, or one that rang in, comes back with nothing — a call
 * log full of bare digits, which nobody can read a week later.
 *
 * Stored against the number rather than a call: a name belongs to a person, so naming
 * them once should name every call they appear in, backwards as well as forwards.
 */
const DialerContactNameSchema = new Schema({
  /** Last ten digits, so the same person matches however the number was written. */
  number: { type: String, required: true, unique: true, index: true },
  name: { type: String, default: "" },
  setBy: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerContactName";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerContactNameSchema);
