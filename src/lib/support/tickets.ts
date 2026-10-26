import { connectDB } from "@/lib/mongodb";
import { SupportSettings, SupportTicket } from "@/lib/models/support";
import { newId, notifyAgents, settings } from "@/lib/support/core";
import { sendHtmlEmail } from "@/lib/mailer";

export const KIND_LABEL: Record<string, string> = { call: "Call request", problem: "Problem report", billing: "Billing question", other: "Support request" };
export const STATUS_LABEL: Record<string, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved" };

export type TicketDoc = {
  id: string; number: number; userEmail: string; userName: string; company: string; conversationId: string; kind: string; subject: string; details: string; preferred: string;
  status: string; assignedTo: string; assignedName: string; meetingLink: string; meetingAt: string; events: Array<{ at: Date; by: string; text: string }>; unreadForUser: number; createdAt?: Date; updatedAt?: Date;
};

export const ticketOut = (t: TicketDoc) => ({
  id: t.id, number: t.number, kind: t.kind, kindLabel: KIND_LABEL[t.kind] || "Support request", subject: t.subject, details: t.details, preferred: t.preferred,
  status: t.status, statusLabel: STATUS_LABEL[t.status] || t.status, assignedName: t.assignedName, meetingLink: t.meetingLink, meetingAt: t.meetingAt,
  userEmail: t.userEmail, userName: t.userName, company: t.company, conversationId: t.conversationId, unread: t.unreadForUser || 0,
  events: (t.events || []).map((e) => ({ at: e.at ? new Date(e.at).toISOString() : null, by: e.by, text: e.text })),
  createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : null, updatedAt: t.updatedAt ? new Date(t.updatedAt).toISOString() : null,
});

export async function createTicket(input: { userEmail: string; userName: string; company: string; conversationId: string; kind: string; subject: string; details: string; preferred: string }) {
  await connectDB();
  await settings();
  const seq = await SupportSettings.findOneAndUpdate({ key: "global" }, { $inc: { ticketSeq: 1 } }, { new: true }).lean<{ ticketSeq: number } | null>();
  const number = seq?.ticketSeq || Math.floor(100000 + Math.random() * 900000);
  const kind = ["call", "problem", "billing", "other"].includes(input.kind) ? input.kind : "other";
  const t = await SupportTicket.create({
    id: newId("tk"), number, ...input, kind, status: "open",
    events: [{ at: new Date(), by: input.userName, text: "Ticket raised" }],
  });
  await notifyAgents({ id: input.conversationId, userName: input.userName, company: input.company, subject: `Ticket #${number}: ${input.subject}`, url: `/support?tab=tickets&t=${t.id}` }, "handoff");
  return t.toObject() as TicketDoc;
}

export async function sendMeetingLink(t: TicketDoc, link: string, when: string, note: string, agentName: string) {
  const subject = `Your Harvin call${when ? ` on ${when}` : ""}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
<p>Hi ${t.userName.split(" ")[0] || "there"},</p>
<p>${agentName} from Harvin customer success has set up your call${when ? ` for <b>${when}</b>` : ""} (ticket #${t.number}).</p>
<p><a href="${link}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:8px;text-decoration:none">Join the meeting</a></p>
<p style="color:#555">${link}</p>${note ? `<p>${note.replace(/</g, "&lt;")}</p>` : ""}<p>Harvin customer success</p></div>`;
  return sendHtmlEmail({ to: t.userEmail, subject, html });
}
