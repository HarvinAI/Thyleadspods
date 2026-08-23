import mongoose, { Schema } from "mongoose";

/**
 * One run of an autodial: a list of people, dialled one at a time, with a gap.
 *
 * The calling platform has no autodial API — it exposes "place a call" and "here is the
 * call log", and expects the loop to live here. So the session IS the engine's state:
 * where it got to, what each call did, and whether an operator has paused it. Kept in
 * Mongo rather than memory because a worker restart mid-session must not silently drop
 * a hundred people from a campaign.
 */
const ContactSchema = new Schema({
  name: { type: String, default: "" },
  number: { type: String, required: true },
  // Carried from wherever the contact was imported, because these are what a caller reads
  // off the screen while the phone is ringing.
  role: { type: String, default: "" },
  company: { type: String, default: "" },
  /** Which client this contact belongs to — a session can span more than one. */
  client: { type: String, default: "" },
  // Filled once dialled: what happened, so a session is its own report.
  status: { type: String, default: "pending" },   // pending | dialling | done | failed | skipped
  callId: { type: String, default: "" },
  callStatus: { type: String, default: "" },      // the platform's own word: answered, not-answered…
  durationMinutes: { type: Number, default: 0 },
  dialledAt: { type: Date, default: null },
  error: { type: String, default: "" },
}, { _id: false });

const AutodialSessionSchema = new Schema({
  sessionId: { type: String, required: true, unique: true, index: true },
  title: { type: String, default: "" },
  /** The dialer user whose phone rings first — the person actually making the calls. */
  userEmail: { type: String, required: true, index: true },
  virtualNumber: { type: String, default: "" },
  createdBy: { type: String, default: "" },
  contacts: { type: [ContactSchema], default: [] },
  /** Seconds to wait after one call ends before the next begins. */
  gapSeconds: { type: Number, default: 20 },
  status: { type: String, default: "running", index: true }, // running | paused | completed | stopped
  cursor: { type: Number, default: 0 },
  /** Set while a call is out; cleared when it lands. Stops double-dialling on a tick overlap. */
  inFlightIndex: { type: Number, default: -1 },
  inFlightSince: { type: Date, default: null },
  nextDialAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
  startedAt: { type: Date, default: Date.now },
  finishedAt: { type: Date, default: null },
}, { timestamps: true });

AutodialSessionSchema.index({ status: 1, nextDialAt: 1 });

const modelName = "AutodialSession";
const schemas = mongoose as unknown as { modelSchemas?: Record<string, unknown> };
if (schemas.modelSchemas?.[modelName]) delete schemas.modelSchemas[modelName];
if (mongoose.models[modelName]) delete mongoose.models[modelName];

export default mongoose.model(modelName, AutodialSessionSchema);
