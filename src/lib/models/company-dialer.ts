import mongoose, { Schema } from "mongoose";

const CompanyDialerNumberSchema = new Schema({
  numberId: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  number: { type: String, default: "" },
  countryCode: { type: String, default: "" },
  name: { type: String, default: "" },
  allocatedBy: { type: String, default: "", lowercase: true },
}, { timestamps: true });

const CompanyDialerSeatSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  companyId: { type: String, required: true, index: true },
  userId: { type: String, default: "" },
  phone: { type: String, default: "" },
  browserCalling: { type: Boolean, default: false },
  createdBy: { type: String, default: "", lowercase: true },
}, { timestamps: true });

export const CompanyDialerNumber = (mongoose.models.CompanyDialerNumber as mongoose.Model<mongoose.InferSchemaType<typeof CompanyDialerNumberSchema>>)
  || mongoose.model("CompanyDialerNumber", CompanyDialerNumberSchema);
export const CompanyDialerSeat = (mongoose.models.CompanyDialerSeat as mongoose.Model<mongoose.InferSchemaType<typeof CompanyDialerSeatSchema>>)
  || mongoose.model("CompanyDialerSeat", CompanyDialerSeatSchema);
