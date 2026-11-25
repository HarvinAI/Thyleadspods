import mongoose, { Schema } from "mongoose";

const ContactDirectorySchema = new Schema({
  key: { type: String, required: true, unique: true },
  linkedinKey: { type: String, default: "", index: true },
  nameKey: { type: String, default: "" },
  domain: { type: String, default: "" },
  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  fullName: { type: String, default: "" },
  title: { type: String, default: "" },
  company: { type: String, default: "" },
  employeeCount: { type: String, default: "" },
  email: { type: String, default: "", index: true },
  emailStatus: { type: String, default: "" },
  phone: { type: String, default: "" },
  photoUrl: { type: String, default: "" },
  sources: { type: [String], default: [] },
  emailCheckedAt: { type: Date, default: null },
  emailNotFoundAt: { type: Date, default: null },
  phoneCheckedAt: { type: Date, default: null },
  phoneNotFoundAt: { type: Date, default: null },
  lastSeenAt: { type: Date, default: null },
}, { timestamps: true });

ContactDirectorySchema.index({ nameKey: 1, domain: 1 });
ContactDirectorySchema.index({ updatedAt: 1 });

export default (mongoose.models.ContactDirectory as mongoose.Model<mongoose.InferSchemaType<typeof ContactDirectorySchema>>)
  || mongoose.model("ContactDirectory", ContactDirectorySchema);
