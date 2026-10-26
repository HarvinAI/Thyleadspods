import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Notification from "@/lib/models/notification";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { SupportConversation, SupportMessage, SupportSettings } from "@/lib/models/support";
import { sendHtmlEmail } from "@/lib/mailer";

export type Audience = "head" | "sdr" | "ae" | "client";
export type Who = { email: string; name: string; role: string; audience: Audience; company: string; companyId: string };
export type Action = { type: "navigate"; href: string; label: string } | { type: "handoff"; label: string } | { type: "schedule"; label: string };
export type MessageOut = { id: string; from: string; authorName: string; text: string; actions: Action[]; at: string };

export const newId = (p: string) => `${p}_${crypto.randomBytes(8).toString("hex")}`;

export async function settings() {
  await connectDB();
  let s = await SupportSettings.findOne({ key: "global" }).lean<SettingsDoc | null>();
  if (!s) { await SupportSettings.updateOne({ key: "global" }, { $setOnInsert: { key: "global" } }, { upsert: true }); s = await SupportSettings.findOne({ key: "global" }).lean<SettingsDoc | null>(); }
  return s!;
}
export type SettingsDoc = {
  agents: Array<{ email: string; name: string }>; calendarEmail: string; calendarToken: string; calendarAccount: string; calendarConnectedAt: Date | null; calendarError: string;
  meetingMinutes: number; timezone: string; dayStart: number; dayEnd: number;
};

export async function whoIs(actor: string): Promise<Who | null> {
  const email = String(actor || "").toLowerCase().trim();
  if (!email) return null;
  await connectDB();
  const u = await UserModel.findOne({ email }).select("name email role accountType entRole companyId clientName company projectId").lean<Record<string, unknown> | null>();
  if (!u) return null;
  const role = String(u.role || "");
  const ent = u.accountType === "enterprise";
  const entRole = String(u.entRole || "");
  const audience: Audience = role === "client" ? "client" : ent && entRole === "ent_admin" ? "head" : ent && entRole === "ae" ? "ae" : ent ? "sdr" : "client";
  let company = String(u.clientName || u.company || "");
  const companyId = String(u.companyId || "");
  if (!ent && role === "client" && u.projectId && !company) {
    const Project = (await import("@/lib/models/project")).default;
    const pr = await Project.findOne({ id: String(u.projectId) }).select("clientName").lean<{ clientName?: string } | null>();
    company = pr?.clientName || "";
  }
  if (ent && companyId && !company) {
    const EnterpriseCompany = (await import("@/lib/models/enterprise-company")).default;
    const c = await EnterpriseCompany.findOne({ companyId }).select("name").lean<{ name?: string } | null>();
    company = c?.name || "";
  }
  return { email, name: String(u.name || email.split("@")[0]), role: ent ? entRole || "enterprise" : role, audience, company, companyId };
}

export async function isAgent(actor: string): Promise<{ ok: boolean; name: string; superadmin: boolean }> {
  const email = String(actor || "").toLowerCase().trim();
  if (!email) return { ok: false, name: "", superadmin: false };
  const superadmin = email === SUPERADMIN_EMAIL;
  const s = await settings();
  const a = s.agents.find((x) => x.email === email);
  if (superadmin || a) {
    const u = await UserModel.findOne({ email }).select("name").lean<{ name?: string } | null>();
    return { ok: true, name: a?.name || u?.name || email.split("@")[0], superadmin };
  }
  return { ok: false, name: "", superadmin: false };
}

type MsgDoc = { _id: unknown; from: string; authorName?: string; text: string; actions?: Action[]; createdAt?: Date };
export const msgOut = (m: MsgDoc): MessageOut => ({ id: String(m._id), from: m.from, authorName: m.authorName || "", text: m.text, actions: m.actions || [], at: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString() });

export async function addMessage(conversationId: string, m: { from: "user" | "bot" | "agent" | "system"; text: string; authorEmail?: string; authorName?: string; actions?: Action[] }) {
  const doc = await SupportMessage.create({ conversationId, ...m, actions: m.actions || [] });
  const inc: Record<string, number> = {};
  if (m.from === "user") inc.unreadForAgent = 1;
  if (m.from === "agent") inc.unreadForUser = 1;
  await SupportConversation.updateOne({ id: conversationId }, { $set: { lastMessage: m.text.slice(0, 200), lastMessageAt: new Date() }, ...(Object.keys(inc).length ? { $inc: inc } : {}) });
  return msgOut(doc.toObject() as MsgDoc);
}

export async function history(conversationId: string, limit = 40) {
  const list = await SupportMessage.find({ conversationId }).sort({ createdAt: -1 }).limit(limit).lean<MsgDoc[]>();
  return list.reverse();
}

export async function notifyAgents(conv: { id: string; userName: string; company: string; subject: string; url?: string }, kind: "handoff" | "message") {
  const s = await settings();
  const emails = Array.from(new Set([...s.agents.map((a) => a.email), SUPERADMIN_EMAIL].filter(Boolean)));
  const message = kind === "handoff"
    ? `${conv.userName}${conv.company ? ` (${conv.company})` : ""} wants to chat with the support team${conv.subject ? `: ${conv.subject}` : ""}`
    : `New message from ${conv.userName}${conv.company ? ` (${conv.company})` : ""}`;
  await Promise.all(emails.map((e) => Notification.create({
    forRole: e === SUPERADMIN_EMAIL ? "superadmin" : "admin", forUserEmail: e, kind: "support_chat", important: kind === "handoff",
    message, actionLabel: conv.url ? "Open ticket" : "Open chat", actionUrl: conv.url || `/support?c=${conv.id}`, meta: { conversationId: conv.id },
  }).catch(() => null)));
  if (kind === "handoff" && s.agents.length) {
    const url = `${(process.env.APP_URL || "https://portal-thyleads.com").replace(/\/+$/, "")}${conv.url || `/support?c=${conv.id}`}`;
    await sendHtmlEmail({
      to: s.agents.map((a) => a.email), subject: `Support chat: ${conv.userName}${conv.company ? ` from ${conv.company}` : ""}`,
      html: `<p>${conv.userName}${conv.company ? ` from <b>${conv.company}</b>` : ""} asked to talk to the support team.</p>${conv.subject ? `<p><i>${conv.subject.replace(/</g, "&lt;")}</i></p>` : ""}<p><a href="${url}">Open the chat</a></p>`,
    }).catch(() => null);
  }
}
