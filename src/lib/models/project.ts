import mongoose, { Schema } from "mongoose";

const modelName = "Project";

const ProjectSchema = new Schema({
  id: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  clientName: { type: String, required: true },
  /**
   * Every name this client has been called before.
   *
   * A client can be renamed, and the records imported under the old name do not follow —
   * the master meeting sheet is labelled by hand and keys on the name alone. Renaming
   * "Clevertap" to "CT C4S" therefore made its own contacts unreachable from the client
   * that owns them. Keeping the trail means a lookup can still find them.
   */
  formerNames: { type: [String], default: [] },
  assignedPod: { type: String, required: true },
  monthlyTargetExternal: { type: Number, default: 0 },
  weeklyTargetExternal: { type: Number, default: 0 },
  monthlyTargetInternal: { type: Number, default: 0 },
  targetsAchieved: { type: Number, default: 0 },
  meetingCompleted: { type: Number, default: 0 },
  meetingBooked: { type: Number, default: 0 },
  archived: { type: Boolean, default: false },
  archivedAt: { type: String, default: "" },
  // Per-client buyer-signal weights (editable any time). Empty = use defaults.
  signalWeights: { type: Schema.Types.Mixed, default: {} },

  // An enterprise workspace models each SDR as a project, so the whole existing client
  // UI — the table, the sidebar, every tab — works for a person without being rebuilt.
  // Agency projects leave these empty and are unaffected.
  companyId: { type: String, default: "", index: true },
  sdrEmail: { type: String, default: "", index: true },
}, { strict: false, timestamps: true });

if (mongoose.models[modelName]) delete mongoose.models[modelName];
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];

export default mongoose.model(modelName, ProjectSchema);
