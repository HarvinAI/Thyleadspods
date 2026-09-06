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
  /**
   * A per-person tab set for an enterprise account, set from Access Control.
   *
   * Deliberately not `accessTabs`. An enterprise account's surface is derived from its
   * role, and accessTabs is written automatically whenever that role changes — so a grant
   * stored there would be silently overwritten by the next promotion, and reading it back
   * would resurrect the drift that made the derivation necessary. Undefined means "however
   * the role defines it", which is what almost every account should stay on.
   */
  accessTabsOverride: { type: [String], default: undefined },
  clientAccess: { type: Schema.Types.Mixed, default: undefined },
  canViewAllAttendance: { type: Boolean, default: false },
  // --- Enterprise tenancy -----------------------------------------------------------
  // "agency" is everyone on the existing flow: Thyleads staff, client admins and the
  // viewers a client invites. "enterprise" is a company running its own outbound, where
  // the person owns the data rather than being granted sight of someone else's.
  accountType: { type: String, enum: ["agency", "enterprise"], default: "agency", index: true },
  companyId: { type: String, default: "", index: true },
  // Kept in step with EnterpriseRole in lib/enterprise. An enum here is validated on
  // save() but NOT on updateOne(), so a role missing from this list writes cleanly at
  // invite time and then throws the first time that person's document is saved — which
  // is when they set their password. Adding a role means adding it here too.
  entRole: { type: String, enum: ["", "ent_admin", "sdr", "ae"], default: "" },
  // The SDR who added this AE. Their region is assigned by that person, and this is how
  // their own Members view knows which AEs are theirs.
  reportsTo: { type: String, default: "" },
  // A live invitation. Declared rather than left to strict:false, because it is a working
  // key to this account and code that reads it should not have to guess it exists.
  inviteToken: { type: String, default: "" },
  inviteTokenExpiresAt: { type: Date, default: null },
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
