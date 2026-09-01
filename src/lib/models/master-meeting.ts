import mongoose, { Schema } from "mongoose";

const modelName = "MasterMeeting";

const MasterMeetingSchema = new Schema({
  id: { type: String, required: true, unique: true },
  clientName: { type: String, default: "" },
  month: { type: String, default: "" },
  year: { type: Number, default: 0 },
  geo: { type: String, default: "" },
  salesRep: { type: String, default: "" },
  outreachStatus: { type: String, default: "email" },
  meetingDate: { type: String, default: "" },
  meetingTime: { type: String, default: "" },
  meetingStatus: { type: String, default: "scheduled" },
  meetingLink: { type: String, default: "" },
  companyName: { type: String, default: "" },
  contactName: { type: String, default: "" },
  contactTitle: { type: String, default: "" },
  contactEmail: { type: String, default: "" },
  contactNumber: { type: String, default: "" },
  importedBy: { type: String, default: "" },
  // What happened on the call. Appended rather than overwritten: an AE adding their read
  // of a meeting should never quietly erase a colleague's, and "who said this and when"
  // is most of a note's value.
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

MasterMeetingSchema.index({ meetingDate: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, MasterMeetingSchema);
