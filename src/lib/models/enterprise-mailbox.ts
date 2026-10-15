import mongoose, { Schema } from "mongoose";

const modelName = "EnterpriseMailbox";

const EnterpriseMailboxSchema = new Schema({
  companyId: { type: String, required: true, index: true },
  ownerEmail: { type: String, required: true, index: true, lowercase: true, trim: true },
  fromEmail: { type: String, required: true, lowercase: true, trim: true },
  fromName: { type: String, default: "" },
  verifiedAt: { type: Date, default: null },
  isPrimary: { type: Boolean, default: false },
  platformAccountId: { type: Number, default: null },
  platformConnectedAt: { type: Date, default: null },
  platformError: { type: String, default: "" },
  smtpHost: { type: String, default: "" },
  smtpPort: { type: Number, default: 0 },
  smtpUser: { type: String, default: "" },
  smtpPortType: { type: String, default: "" },
  smtpPassSealed: { type: String, default: "" },
  imapHost: { type: String, default: "" },
  imapPort: { type: Number, default: 0 },
  addedBy: { type: String, default: "" },

  authType: { type: String, enum: ["smtp", "microsoft", "google"], default: "smtp", index: true },

  oauthRefreshToken: { type: String, default: "" },
  oauthScope: { type: String, default: "" },
  oauthAccountEmail: { type: String, default: "" },
  oauthConnectedAt: { type: Date, default: null },

  relaySecret: { type: String, default: "" },
}, { timestamps: true });

EnterpriseMailboxSchema.index({ companyId: 1, fromEmail: 1 }, { unique: true });
EnterpriseMailboxSchema.index({ companyId: 1, ownerEmail: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, EnterpriseMailboxSchema);
