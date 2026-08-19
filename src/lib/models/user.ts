import mongoose, { Schema } from "mongoose";

const modelName = "User";

const UserSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, default: "" },
  // Previously-issued portal passwords (bcrypt hashes) that still authenticate.
  // Every time an admin shares a NEW portal password, the old hash is kept here so
  // earlier credentials keep working. Login checks `password` then these.
  extraPasswordHashes: { type: [String], default: [] },
  role: { type: String, enum: ["superadmin", "admin", "pod", "client"], default: "pod" },
  podId: { type: String, default: "" },
  projectId: { type: String, default: "" },
  approverId: { type: String, default: "" },
  avatarUrl: { type: String, default: "" },
  googleId: { type: String, default: "" },
  microsoftId: { type: String, default: "" },
  calendarRefreshToken: { type: String, default: "" },
  calendarConnected: { type: Boolean, default: false },
  verified: { type: Boolean, default: false },
  status: { type: String, enum: ["approved", "pending", "rejected"], default: "approved" },
  accessTabs: { type: [String], default: undefined },
  clientAccess: { type: Schema.Types.Mixed, default: undefined },
  canViewAllAttendance: { type: Boolean, default: false },
  // --- Enterprise tenancy -----------------------------------------------------------
  // "agency" is everyone on the existing flow: Thyleads staff, client admins and the
  // viewers a client invites. "enterprise" is a company running its own outbound, where
  // the person owns the data rather than being granted sight of someone else's.
  accountType: { type: String, enum: ["agency", "enterprise"], default: "agency", index: true },
  companyId: { type: String, default: "", index: true },
  entRole: { type: String, enum: ["", "ent_admin", "sdr"], default: "" },
  region: { type: String, default: "" },
  monthlyTarget: { type: Number, default: 0 },
  weeklyTarget: { type: Number, default: 0 },

  // Set while a platform admin is deliberately working inside an enterprise tenant.
  // Time-boxed on purpose: a switch that never expires is one somebody forgets they
  // left on, and every scoped query would keep answering as that company.
  impersonatingCompanyId: { type: String, default: "" },
  impersonatingUntil: { type: Date, default: null },

  orgId: { type: String, default: "" },
  orgRole: { type: String, enum: ["", "org_admin", "member"], default: "" },
  memberTarget: { type: Number, default: 0 },
  lastLoginAt: { type: Date, default: undefined },
  createdAt: { type: Date, default: Date.now },
}, { strict: false });

UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ googleId: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, UserSchema);
