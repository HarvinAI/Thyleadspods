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

  /**
   * How this mailbox proves who it is: a password the SDR typed, or a token they granted.
   *
   * "smtp" keeps the original path — the SDR supplies host, port and an App Password, and
   * the platform holds those credentials. "microsoft" and "google" mean the SDR signed in
   * with the provider instead and we hold a refresh token; nobody ever typed a password.
   * Both remain first-class, because a mailbox on a provider we have no OAuth app for
   * still has to be connectable.
   */
  authType: { type: String, enum: ["smtp", "microsoft", "google"], default: "smtp", index: true },

  /**
   * The long-lived grant, encrypted at rest.
   *
   * A refresh token is a standing permission to read and send this person's mail, so it is
   * sealed with MAIL_RELAY_KEY rather than stored as issued. The short-lived access token
   * is deliberately NOT persisted — it is minted per connection and thrown away, which
   * keeps the blast radius of a database read to "needs the key too".
   */
  oauthRefreshToken: { type: String, default: "" },
  oauthScope: { type: String, default: "" },
  /** The account as the provider names it, which is not always what the SDR typed. */
  oauthAccountEmail: { type: String, default: "" },
  oauthConnectedAt: { type: Date, default: null },

  /**
   * The password the SENDING PLATFORM is given for this mailbox.
   *
   * The platform cannot hold an OAuth token, so it is handed a random per-mailbox secret
   * and pointed at our relay instead. The relay recognises the secret, swaps it for a live
   * access token and proxies onward to the provider — so the platform keeps doing warmup,
   * bounce handling and reply detection against what looks to it like an ordinary mailbox,
   * while the real credential never leaves us.
   */
  relaySecret: { type: String, default: "" },
}, { timestamps: true });

// One company cannot hold the same address twice, however many SDRs try to attach it.
EnterpriseMailboxSchema.index({ companyId: 1, fromEmail: 1 }, { unique: true });
EnterpriseMailboxSchema.index({ companyId: 1, ownerEmail: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, EnterpriseMailboxSchema);
