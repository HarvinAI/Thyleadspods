import mongoose, { Schema } from "mongoose";
import { attachChunking } from "@/lib/models/sheet-chunks";

const modelName = "LeadsSheet";

const LeadRowSchema = new Schema({
  id: { type: String, required: true },
  extras: { type: Schema.Types.Mixed, default: {} },
  importedAt: { type: Date, default: null },
}, { _id: false });

const RejectedLeadRowSchema = new Schema({
  name: { type: String, default: "" },
  missing: { type: [String], default: [] },
  extras: { type: Schema.Types.Mixed, default: {} },
}, { _id: false });

const ColumnConfigSchema = new Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  type: { type: String, enum: ["text", "url"], default: "text" },
  needles: { type: [String], default: [] },
  system: { type: Boolean, default: false },
  custom: { type: Boolean, default: false },
  sourceHeader: { type: String, default: "" },
}, { _id: false });

const LeadsSheetSchema = new Schema({
  projectId: { type: String, required: true, unique: true },
  rows: { type: [LeadRowSchema], default: [] },
  rejectedRows: { type: [RejectedLeadRowSchema], default: [] },
  totals: {
    uploaded: { type: Number, default: 0 },
  },
  columns: { type: [ColumnConfigSchema], default: [] },
  mandatoryColumns: { type: [String], default: [] },
  mandatoryColumnsSet: { type: Boolean, default: false },

  mandatoryUpdatedBy: { type: String, default: "" },
  hiddenDefaultKeys: { type: [String], default: [] },
  columnOrder: { type: [String], default: [] },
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
    detectedHeaders: { type: [String], default: [] },
  },
  updatedAt: { type: Date, default: null },
  templateCustomLeadsCols: { type: Array, default: undefined },
  ext: { type: Schema.Types.Mixed, default: undefined },
}, { strict: false, timestamps: true });

attachChunking(LeadsSheetSchema, "leads", ["rows", "rejectedRows"]);

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, LeadsSheetSchema);
