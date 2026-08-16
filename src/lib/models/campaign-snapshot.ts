import mongoose, { Schema } from "mongoose";

const modelName = "CampaignSnapshot";

// A DB-cached snapshot of a campaign's Smartlead data, refreshed by the worker.
// The campaign page reads ONLY this (no Smartlead calls on the request path), so
// the page is instant and traffic never touches Smartlead.
const CampaignSnapshotSchema = new Schema({
  localId: { type: String, required: true, unique: true },
  smartleadCampaignId: { type: Number, required: true, index: true },
  projectId: { type: String, default: "", index: true },
  analytics: { type: Schema.Types.Mixed, default: null },
  sequences: { type: Array, default: [] },          // templates: { step, delayDays, subject, body }
  editorSequences: { type: Array, default: [] },    // RAW editor template (tokens like %sender-name% + spintax preserved) for the edit wizard round-trip
  emailAccounts: { type: Array, default: [] },
  schedule: { type: Schema.Types.Mixed, default: null }, // { timezone, days_of_the_week, start_hour, end_hour, min_time_btw_emails, max_new_leads_per_day }
  sequenceBreakup: { type: Array, default: [] },     // per-step { step, sent, opened, replied, bounced, unsubscribed }
  dailyReach: { type: Array, default: [] },          // { date, sent, replied }
  leadSample: { type: Array, default: [] },          // up to ~1000 leads for the Lead List
  totalLeads: { type: Number, default: 0 },
  leadStatusCounts: { type: Schema.Types.Mixed, default: {} },
  coverageDomains: { type: [String], default: [] },  // unique lead domains (for account coverage)
  uniqueReplies: { type: Number, default: 0 },
  positiveReplies: { type: Number, default: 0 },
  statsSampled: { type: Boolean, default: false },
  analyticsSyncedAt: { type: Date, default: null },   // last time ANY path stored fresh counters
  syncedAt: { type: Date, default: null },
  requestedAt: { type: Date, default: null },        // a page asked for a fresh sync
  syncingAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
}, { timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CampaignSnapshotSchema);
