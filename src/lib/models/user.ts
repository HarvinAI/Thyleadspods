import mongoose, { Schema } from "mongoose";

const modelName = "User";

const UserSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true },
  password: { type: String, default: "" },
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
  accessTabsOverride: { type: [String], default: undefined },
  clientAccess: { type: Schema.Types.Mixed, default: undefined },
  canViewAllAttendance: { type: Boolean, default: false },
  accountType: { type: String, enum: ["agency", "enterprise"], default: "agency", index: true },
  companyId: { type: String, default: "", index: true },
  entRole: { type: String, enum: ["", "ent_admin", "sdr", "ae"], default: "" },
  reportsTo: { type: String, default: "" },
  reportsToAes: { type: [String], default: undefined },
  inviteToken: { type: String, default: "" },
  termsAcceptedAt: { type: Date, default: null },
  signupAlertAt: { type: Date, default: null },
  inviteTokenExpiresAt: { type: Date, default: null },
  region: { type: String, default: "" },
  monthlyTarget: { type: Number, default: 0 },
  weeklyTarget: { type: Number, default: 0 },
  phone: { type: String, default: "" },
  phoneCountry: { type: String, default: "" },
  timezone: { type: String, default: "" },
  jobTitle: { type: String, default: "" },
  location: { type: String, default: "" },
  about: { type: String, default: "" },
  language: { type: String, default: "" },
  dateFormat: { type: String, default: "" },
  team: { type: String, default: "" },
  department: { type: String, default: "" },
  linkedinUrl: { type: String, default: "" },
  managerName: { type: String, default: "" },
  employeeId: { type: String, default: "" },
  workAddress: { type: String, default: "" },
  aeInactive: { type: Boolean, default: false },

  impersonatingCompanyId: { type: String, default: "" },
  impersonatingUntil: { type: Date, default: null },
  impersonatingRole: { type: String, default: "" },
  impersonatingAs: { type: String, default: "" },

  orgId: { type: String, default: "" },
  orgRole: { type: String, enum: ["", "org_admin", "member"], default: "" },
  memberTarget: { type: Number, default: 0 },
  lastLoginAt: { type: Date, default: undefined },
  tourCompletedAt: { type: Date, default: undefined },
  createdAt: { type: Date, default: Date.now },
}, { strict: false });

UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ googleId: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, UserSchema);
