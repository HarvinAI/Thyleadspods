import mongoose, { Schema } from "mongoose";

const ConversationSchema = new Schema({
  id: { type: String, required: true, unique: true },
  userEmail: { type: String, required: true, lowercase: true, index: true },
  userName: { type: String, default: "" },
  userRole: { type: String, default: "" },
  company: { type: String, default: "" },
  companyId: { type: String, default: "" },
  page: { type: String, default: "" },
  status: { type: String, enum: ["bot", "waiting", "open", "closed"], default: "bot", index: true },
  assignedTo: { type: String, default: "", lowercase: true },
  assignedName: { type: String, default: "" },
  subject: { type: String, default: "" },
  lastMessage: { type: String, default: "" },
  lastMessageAt: { type: Date, default: Date.now, index: true },
  handoffAt: { type: Date, default: null },
  firstReplyAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  unreadForAgent: { type: Number, default: 0 },
  unreadForUser: { type: Number, default: 0 },
  rating: { type: Number, default: null },
  meeting: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true });

ConversationSchema.index({ status: 1, lastMessageAt: -1 });

const MessageSchema = new Schema({
  conversationId: { type: String, required: true, index: true },
  from: { type: String, enum: ["user", "bot", "agent", "system"], required: true },
  authorEmail: { type: String, default: "" },
  authorName: { type: String, default: "" },
  text: { type: String, default: "" },
  actions: { type: Schema.Types.Mixed, default: [] },
}, { timestamps: true });

MessageSchema.index({ conversationId: 1, createdAt: 1 });

const SettingsSchema = new Schema({
  key: { type: String, required: true, unique: true },
  agents: { type: [{ email: String, name: String }], default: [] },
  calendarEmail: { type: String, default: "admin@harvin.ai" },
  calendarToken: { type: String, default: "" },
  calendarAccount: { type: String, default: "" },
  calendarConnectedAt: { type: Date, default: null },
  calendarError: { type: String, default: "" },
  meetingMinutes: { type: Number, default: 30 },
  timezone: { type: String, default: "Asia/Kolkata" },
  dayStart: { type: Number, default: 10 },
  dayEnd: { type: Number, default: 19 },
}, { timestamps: true });

function model<T extends Schema>(name: string, schema: T) {
  return (mongoose.models[name] as mongoose.Model<mongoose.InferSchemaType<T>>) || mongoose.model(name, schema);
}

export const SupportConversation = model("SupportConversation", ConversationSchema);
export const SupportMessage = model("SupportMessage", MessageSchema);
export const SupportSettings = model("SupportSettings", SettingsSchema);
