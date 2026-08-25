import mongoose, { Schema } from "mongoose";

/**
 * Which calling seat a portal member looks at.
 *
 * By default somebody sees their own: the calls they made, from the number assigned to
 * them. But not everyone on the portal has a seat on the calling account — there are three
 * seats and far more members — so a member with no seat sees nothing at all, which is
 * correct and useless.
 *
 * A grant says "this person looks at that seat instead". It is a read-only view: it does
 * not let them call from the seat, only see what it has done. Kept as its own record
 * rather than a field on the user because it describes a relationship between two
 * accounts, and because revoking it should be a delete, not a value to remember to clear.
 */
const DialerSeatGrantSchema = new Schema({
  /** The portal member being granted a view. */
  memberEmail: { type: String, required: true, unique: true, index: true },
  /** The calling seat they see. Empty is the same as having no grant at all. */
  seatEmail: { type: String, default: "" },
  /**
   * Whether they may also call from it, not just read it.
   *
   * Off by default, because the two are genuinely different things to hand somebody: a
   * supervisor reading a colleague's calls is not the same as a colleague sharing the
   * seat. On, it means their calls go out on that seat's number and their softphone
   * registers as that seat — a shared line, deliberately.
   */
  canCall: { type: Boolean, default: false },
  /**
   * The one number they work on, when the seat holds more than one.
   *
   * A seat is a licence; a number is a line. Two people can share a line — both see its
   * calls and both can be rung on it — which is the thing a team actually wants and which
   * a seat, being single-occupancy on the platform, cannot express on its own.
   */
  numberId: { type: String, default: "" },
  /** Kept alongside the id purely so the UI can name the line without a lookup. */
  number: { type: String, default: "" },
  grantedBy: { type: String, default: "" },
}, { timestamps: true });

const modelName = "DialerSeatGrant";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerSeatGrantSchema);
