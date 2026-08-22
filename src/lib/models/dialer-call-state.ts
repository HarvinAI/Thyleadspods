import mongoose, { Schema } from "mongoose";

/**
 * What a call is doing right now, as reported by the platform rather than guessed.
 *
 * The call log only becomes useful once a call is over. This is fed by the call.status
 * webhook, so the panel can say "answered at 14:32" while it is still happening — and can
 * show the platform's own talk time instead of a stopwatch started at roughly the right
 * moment.
 *
 * Short-lived by design: it is a view of calls in flight, not a second copy of the log.
 */
const DialerCallStateSchema = new Schema({
  callId: { type: String, required: true, unique: true, index: true },
  number: { type: String, default: "", index: true },
  name: { type: String, default: "" },
  creator: { type: String, default: "", index: true },
  virtualNumber: { type: String, default: "" },
  status: { type: String, default: "" },
  callType: { type: String, default: "" },
  startTime: { type: Date, default: null },
  answerTime: { type: Date, default: null },
  endTime: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  answered: { type: Boolean, default: false },
  completed: { type: Boolean, default: false, index: true },
}, { timestamps: true });

// Calls in flight are only interesting for a while; a day is generous for the longest
// call anyone will make and keeps this from growing into a duplicate call log.
DialerCallStateSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 86_400 });

const modelName = "DialerCallState";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, DialerCallStateSchema);
