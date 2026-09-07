import mongoose, { Schema } from "mongoose";

const modelName = "EnterpriseMailbox";

/**
 * A sending address a company attached to its own workspace.
 *
 * Deliberately not a member and deliberately not one of the agency's mailboxes. Adding a
 * sender used to mean one of two wrong things: inviting a person (which creates a login
 * and a seat for something that is only an address), or picking from our own pool (which
 * is not theirs to send from). This is the third thing — an address, owned by the SDR who
 * attached it, proven by a code sent to it.
 */
const EnterpriseMailboxSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  /**
   * The SDR this mailbox belongs to.
   *
   * The whole point of the record: one SDR's senders are not another's. The head of sales
   * sees every address in the company, an SDR sees the ones they attached, and an account
   * executive sees none because they do not send.
   */
  ownerEmail: { type: String, required: true, index: true, lowercase: true, trim: true },
  fromEmail: { type: String, required: true, lowercase: true, trim: true },
  fromName: { type: String, default: "" },
  /**
   * When the code sent to this address was entered correctly.
   *
   * Null means somebody typed an address and never proved they own it, which is not the
   * same as having a sender — an unverified row is listed as pending and never offered as
   * something to send from.
   */
  verifiedAt: { type: Date, default: null },
  /** Whose login this address IS, when the SDR attached their own — not an extra seat. */
  isPrimary: { type: Boolean, default: false },
  /**
   * The sending platform's id for this address, once it has been registered there.
   *
   * Present means campaigns can actually send from it. Absent means we know the person
   * owns the address and nothing more — which is worth showing as its own state, because
   * "verified" and "able to send" are different things and conflating them would leave
   * somebody wondering why their campaign has no sender.
   *
   * The mailbox PASSWORD is deliberately not here. It is passed through to the platform at
   * connect time and dropped; that is where every other mailbox's credentials already
   * live, and a second copy would be somewhere else to leak from without enabling anything.
   */
  platformAccountId: { type: Number, default: null },
  platformConnectedAt: { type: Date, default: null },
  platformError: { type: String, default: "" },
  smtpHost: { type: String, default: "" },
  smtpPort: { type: Number, default: 0 },
  imapHost: { type: String, default: "" },
  imapPort: { type: Number, default: 0 },
  addedBy: { type: String, default: "" },
}, { timestamps: true });

// One company cannot hold the same address twice, however many SDRs try to attach it.
EnterpriseMailboxSchema.index({ companyId: 1, fromEmail: 1 }, { unique: true });
EnterpriseMailboxSchema.index({ companyId: 1, ownerEmail: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, EnterpriseMailboxSchema);
