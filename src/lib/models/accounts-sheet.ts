import mongoose, { Schema } from "mongoose";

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

// A row kept OUT of the accounts tab for missing a mandatory column. `extras` holds the
// row exactly as uploaded so the rejected view can show every field (and export them),
// which is what tells the user what to fill in before re-uploading.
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
  /**
   * Whether an admin has actually chosen which columns are mandatory.
   *
   * Without this, "nothing is mandatory" and "nobody has decided yet" are the same stored
   * value — an empty array — so an admin who made every column optional had the preset's
   * own required columns handed straight back on the next read. Saying "none" is a
   * decision, and it has to be distinguishable from never having been asked.
   */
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
  // Columns the user excluded in the "Required Format" import modal — persisted
  // per project (global for all users), so unselected columns stay unselected.
  templateExcludedAccountsCols: { type: [String], default: [] },
  templateExcludedLeadsCols: { type: [String], default: [] },
  templateCustomAccountsCols: { type: Array, default: undefined },
  /**
   * The order the user arranged those columns into.
   *
   * Reordering was the one thing in that modal that only ever moved a row on screen — it
   * was never sent anywhere, so it was gone the moment the modal closed. Order is not
   * decoration here: it sets the header order of the downloaded template and the mapping
   * the upload is read against, so losing it quietly means the next import is read in an
   * order the person did not choose.
   *
   * Stored as keys, and applied as a ranking rather than a replacement — a column added to
   * the preset later is simply unranked and falls to the end, instead of disappearing
   * because an older saved order did not mention it.
   */
  templateAccountsColOrder: { type: [String], default: [] },
  templateLeadsColOrder: { type: [String], default: [] },
  /**
   * Columns removed from the format outright.
   *
   * Distinct from the excluded list, which is the tick box: an unticked column is still
   * offered, because "not in the format right now" is a thing you flip back. A removed one
   * is gone from the list entirely.
   *
   * It needs storing because most columns come from the client's PRESET, which is code —
   * deleting one without recording it would simply regenerate it on the next read. Kept as
   * a list of keys rather than by editing the preset, so the preset stays the shared
   * definition and this stays one client's decision about it. Restorable for the same
   * reason: nothing has been destroyed, only hidden.
   */
  templateDeletedAccountsCols: { type: [String], default: [] },
  templateDeletedLeadsCols: { type: [String], default: [] },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, SheetSchema);
