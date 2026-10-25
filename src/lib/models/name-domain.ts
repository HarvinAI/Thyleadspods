import mongoose, { Schema } from "mongoose";

const NameDomainSchema = new Schema({
  key: { type: String, required: true, unique: true },
  domain: { type: String, default: "" },
  source: { type: String, default: "" },
}, { timestamps: true });

export default (mongoose.models.NameDomain as mongoose.Model<mongoose.InferSchemaType<typeof NameDomainSchema>>) || mongoose.model("NameDomain", NameDomainSchema);
