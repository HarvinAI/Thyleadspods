import mongoose, { Schema } from "mongoose";

const modelName = "ClientDetail";

const ClientDetailSchema = new Schema({
  projectId: { type: String, required: true, index: true },
  id: { type: String, required: true },
  meetingId: { type: String, default: "" },
  accountId: { type: String, default: "" },
  leadId: { type: String, default: "" },
  month: { type: String, default: "" },
  year: { type: Number, default: 0 },
  clientName: { type: String, default: "" },
  geo: { type: String, default: "" },
  salesRep: { type: String, default: "" },
  accountManager: { type: String, default: "" },
  outreachStatus: { type: String, enum: ["coldCall", "email", "linkedin"], default: "email" },
  meetingDate: { type: String, default: "" },
  meetingTime: { type: String, default: "" },
  meetingStatus: { type: String, enum: ["scheduled", "done", "pipeline", "notInterested", "noShow", "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone", "postMeetingFollowups", "opportunity", "meetingNurture", "contractSent", "dealWon", "dealLost", "accountsReached", "prospectsReached", "interested"], default: "scheduled" },
  contractAmount: { type: Number, default: 0 },
  meetingLink: { type: String, default: "" },
  companyName: { type: String, default: "" },
  contactName: { type: String, default: "" },
  contactTitle: { type: String, default: "" },
  contactEmail: { type: String, default: "" },
  contactNumber: { type: String, default: "" },
  remarks: { type: String, default: "" },
  additionalInfo: { type: String, default: "" },
  meetingSummary: { type: String, default: "" },
  // Free-text follow-up notes kept against the meeting itself, so what was agreed and
  // what happens next lives with the meeting rather than in someone's inbox.
  meetingFollowup: { type: String, default: "" },
  meetingFollowupAt: { type: Date, default: null },
  meetingFollowupBy: { type: String, default: "" },
  /**
   * Whether this follow-up came out of a meeting or a call.
   *
   * The column carries both now — a call the team made shows up here beside the meeting
   * notes — and without saying which, the two read as one undifferentiated stream.
   */
  meetingFollowupKind: { type: String, default: "meeting" },
  /**
   * The AE this meeting was handed to, and their name at the time.
   *
   * Assignment is what an AE can see — not their region. A region says which patch
   * somebody works; this says which meetings are actually theirs, and an SDR booking
   * into a region they share needs to be able to say which of two people takes the call.
   * The name is denormalised so the table can render without joining every row to a user.
   */
  assignedAe: { type: String, default: "" },
  assignedAeName: { type: String, default: "" },
  // What happened on the call, as an append-only log. This is the AE's side of the
  // record: they work the meeting the SDR booked, and writing down the outcome is the
  // job. Appended rather than overwritten so one person's account never erases another's.
  notes: {
    type: [new Schema({
      by: { type: String, default: "" },
      byName: { type: String, default: "" },
      text: { type: String, default: "" },
      at: { type: Date, default: Date.now },
    }, { _id: false })],
    default: [],
  },
}, { strict: false, timestamps: true });

ClientDetailSchema.index({ projectId: 1, id: 1 }, { unique: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ClientDetailSchema);
