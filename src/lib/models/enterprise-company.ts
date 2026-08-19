import mongoose, { Schema } from "mongoose";

const modelName = "EnterpriseCompany";

// A company that runs its own outbound inside Harvin, rather than being served by the
// agency.
//
// This is deliberately NOT the existing Organization model: that one is pinned 1:1 to a
// client project and exists so an agency CLIENT can invite its own viewers. An enterprise
// company owns no client project at all — it is the tenant, and its members are the SDRs
// doing the outreach. Sharing one model would have forced every enterprise company to
// carry a phantom client project.
const EnterpriseCompanySchema = new Schema({
  companyId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  /** Taken from the owner's email domain — the key the logo is resolved from. */
  domain: { type: String, default: "", index: true },
  logoUrl: { type: String, default: "" },

  ownerEmail: { type: String, default: "", index: true },
  seats: { type: Number, default: 10 },

  createdAt: { type: Date, default: Date.now },
  createdBy: { type: String, default: "" },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, EnterpriseCompanySchema);
