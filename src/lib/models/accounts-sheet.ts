import mongoose, { Schema } from "mongoose";
import { attachChunking } from "@/lib/models/sheet-chunks";

const modelName = "AccountsSheet";

const AccountRowSchema = new Schema({
  domain: { type: String, required: true },
  company: { type: String, default: "" },
  dnc: { type: Boolean, default: false },
  rootKey: { type: String, default: "" },
  extras: { type: Schema.Types.Mixed, default: {} },
}, { _id: false });

const ColumnConfigSchema = new Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  type: { type: String, enum: ["text", "number", "url"], default: "text" },
  needles: { type: [String], default: [] },
  system: { type: Boolean, default: false },
  custom: { type: Boolean, default: false },
  sourceHeader: { type: String, default: "" },
}, { _id: false });

const RejectedRowSchema = new Schema({
  company: { type: String, default: "" },
  domain: { type: String, required: true },
  missing: { type: [String], default: [] },
  extras: { type: Schema.Types.Mixed, default: {} },
}, { _id: false });

const SheetSchema = new Schema({
  projectId: { type: String, required: true, unique: true },
  rows: { type: [AccountRowSchema], default: [] },
  rejectedRows: { type: [RejectedRowSchema], default: [] },
  totals: {
    uploaded: { type: Number, default: 0 },
    dnc: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    uniqueDomains: { type: Number, default: 0 },
  },
  columns: { type: [ColumnConfigSchema], default: [] },
  mandatoryColumns: { type: [String], default: [] },
  mandatoryColumnsSet: { type: Boolean, default: false },

  mandatoryUpdatedBy: { type: String, default: "" },
  hiddenDefaultKeys: { type: [String], default: [] },
  columnOverrides: { type: Schema.Types.Mixed, default: {} },
  accountTags: { type: Schema.Types.Mixed, default: {} },
  primaryDomains: { type: [String], default: [] },
  accountIds: { type: Schema.Types.Mixed, default: {} },
  leadCodes: { type: Schema.Types.Mixed, default: {} },
  accountSeq: { type: Number, default: 0 },
  leadSeq: { type: Number, default: 0 },
  leadLinks: { type: Schema.Types.Mixed, default: {} },
  leadsMappedAt: { type: Date, default: null },
  manualDnc: { type: [String], default: [] },
  manualDncUpdatedAt: { type: Date, default: null },
  manualDncUpdatedBy: { type: String, default: "" },
  verifiedDomains: { type: [String], default: [] },
  verifiedLeadRowIds: { type: [String], default: [] },
  leadStages: { type: Schema.Types.Mixed, default: {} },
  verifiedUpdatedAt: { type: Date, default: null },
  verifiedUpdatedBy: { type: String, default: "" },
  originalFileName: { type: String, default: "" },
  uploadedBy: { type: String, default: "" },
  source: { type: String, default: "upload" },
  googleSheet: {
    sheetUrl: { type: String, default: "" },
    spreadsheetId: { type: String, default: "" },
    tabTitle: { type: String, default: "" },
    tabSheetId: { type: Number, default: null },
    connectedAt: { type: Date, default: null },
    connectedBy: { type: String, default: "" },
    lastSyncAt: { type: Date, default: null },
    lastSyncError: { type: String, default: "" },
    domainColumn: { type: String, default: "" },
    companyColumn: { type: String, default: "" },
  },
  updatedAt: { type: Date, default: null },
  templateExcludedAccountsCols: { type: [String], default: [] },
  templateExcludedLeadsCols: { type: [String], default: [] },
  templateCustomAccountsCols: { type: Array, default: undefined },
  templateAccountsColOrder: { type: [String], default: [] },
  templateLeadsColOrder: { type: [String], default: [] },
  templateDeletedAccountsCols: { type: [String], default: [] },
  templateDeletedLeadsCols: { type: [String], default: [] },
  ext: { type: Schema.Types.Mixed, default: undefined },
}, { strict: false, timestamps: true });

attachChunking(SheetSchema, "accounts", ["rows", "leadDerivedRows", "rejectedRows"]);

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SheetSchema);
