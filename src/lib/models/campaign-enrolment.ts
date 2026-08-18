import mongoose, { Schema } from "mongoose";

const modelName = "CampaignEnrolment";

// Where each lead actually stands inside a campaign, held by Harvin rather than inferred
// from whichever provider is running it.
//
// The snapshot already stores per-STEP totals ("step 2: 40 sent, 3 replied"). That is
// enough to draw a chart and useless for a migration: it cannot say that Kushagra is on
// step 2 and due on Thursday. Without per-lead position, moving providers restarts every
// contact at step 1 — people who have had three emails get a fourth "quick question".
//
// Identity is the EMAIL ADDRESS. Provider lead ids are recorded alongside it for
// reconciliation, but they are never the key: they are meaningless on the next provider.
const CampaignEnrolmentSchema = new Schema({
  harvinId: { type: String, required: true, index: true },   // Harvin campaign id
  projectId: { type: String, default: "", index: true },
  email: { type: String, required: true, lowercase: true, trim: true },

  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  companyName: { type: String, default: "" },
  customFields: { type: Schema.Types.Mixed, default: undefined },

  /** Highest sequence step delivered so far. 0 = enrolled but not yet contacted. */
  step: { type: Number, default: 0 },
  lastSentAt: { type: Date, default: null },

  // Terminal states matter more than progress: they are the ones that must never be
  // undone by a migration re-enrolling somebody who already replied or opted out.
  status: {
    type: String,
    enum: ["pending", "in_sequence", "replied", "bounced", "unsubscribed", "completed", "stopped"],
    default: "pending",
    index: true,
  },

  /** { smartlead: "9912", instantly: "ab-12" } — for reconciliation, never for identity. */
  providerLeadIds: { type: Schema.Types.Mixed, default: () => ({}) },

  addedAt: { type: Date, default: Date.now },
  syncedAt: { type: Date, default: null },
}, { timestamps: true });

CampaignEnrolmentSchema.index({ harvinId: 1, email: 1 }, { unique: true });
CampaignEnrolmentSchema.index({ projectId: 1, status: 1 });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, CampaignEnrolmentSchema);
