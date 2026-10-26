import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { SupportConversation, SupportMessage } from "@/lib/models/support";
import { addMessage, history, msgOut, newId, notifyAgents, settings, whoIs } from "@/lib/support/core";
import { answer } from "@/lib/support/assistant";
import { SupportTicket } from "@/lib/models/support";
import { createTicket, ticketOut, type TicketDoc } from "@/lib/support/tickets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
type Conv = { id: string; userEmail: string; userName: string; company: string; status: string; assignedName?: string; subject?: string; meeting?: unknown; unreadForUser?: number; createdAt?: Date };

function convOut(c: Conv | null) {
  return c ? { id: c.id, status: c.status, agentName: c.assignedName || "", meeting: c.meeting || null, unread: c.unreadForUser || 0 } : null;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const who = await whoIs(sp.get("actor") || "");
  if (!who) return bad("Unauthorized", 403);
  await connectDB();
  const view = sp.get("view") || "";
  if (view === "home") {
    const s = await settings();
    const [unread, openTickets] = await Promise.all([
      SupportConversation.aggregate<{ n: number }>([{ $match: { userEmail: who.email } }, { $group: { _id: null, n: { $sum: "$unreadForUser" } } }]),
      SupportTicket.countDocuments({ userEmail: who.email, unreadForUser: { $gt: 0 } }),
    ]);
    return NextResponse.json({ team: s.agents.slice(0, 3).map((a) => a.name || a.email), unread: unread[0]?.n || 0, ticketUpdates: openTickets, name: who.name, email: who.email });
  }
  if (view === "list") {
    const list = await SupportConversation.find({ userEmail: who.email }).sort({ lastMessageAt: -1 }).limit(50).lean<Array<Conv & { lastMessage?: string; lastMessageAt?: Date }>>();
    return NextResponse.json({ items: list.map((c) => ({ id: c.id, title: c.subject || "Conversation", status: c.status, agentName: c.assignedName || "", lastMessage: c.lastMessage || "", at: c.lastMessageAt ? new Date(c.lastMessageAt).toISOString() : null, unread: c.unreadForUser || 0 })) });
  }
  if (view === "tickets") {
    const list = await SupportTicket.find({ userEmail: who.email }).sort({ updatedAt: -1 }).limit(50).lean<TicketDoc[]>();
    return NextResponse.json({ items: list.map(ticketOut) });
  }
  if (view === "ticket") {
    const t = await SupportTicket.findOne({ id: sp.get("id") || "", userEmail: who.email }).lean<TicketDoc | null>();
    if (!t) return bad("Ticket not found", 404);
    if (t.unreadForUser) await SupportTicket.updateOne({ id: t.id }, { $set: { unreadForUser: 0 } });
    return NextResponse.json({ ticket: ticketOut(t) });
  }
  const id = sp.get("id") || "";
  const conv = id
    ? await SupportConversation.findOne({ id, userEmail: who.email }).lean<Conv | null>()
    : await SupportConversation.findOne({ userEmail: who.email, status: { $ne: "closed" } }).sort({ lastMessageAt: -1 }).lean<Conv | null>();
  if (!conv) return NextResponse.json({ conversation: null, messages: [] });
  const after = sp.get("after");
  const msgs = after
    ? await SupportMessage.find({ conversationId: conv.id, createdAt: { $gt: new Date(after) } }).sort({ createdAt: 1 }).limit(100).lean()
    : await history(conv.id, 60);
  if (sp.get("seen") === "1" && (conv.unreadForUser || 0) > 0) await SupportConversation.updateOne({ id: conv.id }, { $set: { unreadForUser: 0 } });
  return NextResponse.json({ conversation: convOut(conv), messages: (msgs as Array<Parameters<typeof msgOut>[0]>).map(msgOut) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const who = await whoIs(String(body.actor || ""));
  if (!who) return bad("Unauthorized", 403);
  await connectDB();
  const action = String(body.action || "send");
  const page = String(body.page || "").slice(0, 200);

  let conv = body.id && action !== "new" ? await SupportConversation.findOne({ id: String(body.id), userEmail: who.email }).lean<Conv | null>() : null;
  if (conv && conv.status === "closed" && action === "send") conv = null;
  if (action === "ticket") {
    const subject = String(body.subject || "").trim().slice(0, 160);
    const details = String(body.details || "").trim().slice(0, 4000);
    const kind = String(body.kind || "other");
    if (!subject) return bad("Add a short subject.");
    const t = await createTicket({ userEmail: who.email, userName: who.name, company: who.company, conversationId: conv?.id || "", kind, subject, details, preferred: String(body.preferred || "").trim().slice(0, 300) });
    if (conv) await addMessage(conv.id, { from: "system", text: `Ticket #${t.number} raised: ${subject}. Our team will follow up by email at ${who.email}.` });
    return NextResponse.json({ ok: true, ticket: ticketOut(t) });
  }
  if (!conv) {
    if (action === "new" || action === "send" || action === "handoff" || action === "book") {
      const id = newId("sc");
      await SupportConversation.create({ id, userEmail: who.email, userName: who.name, userRole: who.role, company: who.company, companyId: who.companyId, page, status: "bot" });
      conv = await SupportConversation.findOne({ id }).lean<Conv | null>();
      await addMessage(id, { from: "bot", authorName: "Harvin Assistant", text: `Hi ${who.name.split(" ")[0]}, I'm Harvin Assistant. Ask me anything about Harvin, I can take you to any page, connect you with our customer success team, or book a call.`, actions: [] });
    } else return bad("Conversation not found", 404);
  }
  const c = conv!;
  if (action === "new") return NextResponse.json({ conversation: convOut(c), messages: (await history(c.id)).map(msgOut) });

  if (action === "send") {
    const text = String(body.text || "").trim().slice(0, 4000);
    if (!text) return bad("Type a message.");
    const mine = await addMessage(c.id, { from: "user", text, authorEmail: who.email, authorName: who.name });
    await SupportConversation.updateOne({ id: c.id }, { $set: { page, ...(c.subject ? {} : { subject: text.slice(0, 140) }) } });
    if (c.status === "bot") {
      const turns = (await history(c.id, 14)).map((m) => ({ from: m.from, text: m.text }));
      const a = await answer(who, page, turns);
      const reply = await addMessage(c.id, { from: "bot", authorName: "Harvin Assistant", text: a.text, actions: a.actions });
      return NextResponse.json({ conversation: convOut(c), messages: [mine, reply] });
    }
    if (c.status === "waiting" || c.status === "open") await notifyAgents({ id: c.id, userName: c.userName, company: c.company, subject: text }, "message");
    return NextResponse.json({ conversation: convOut(c), messages: [mine] });
  }

  if (action === "handoff") {
    if (c.status === "waiting" || c.status === "open") return NextResponse.json({ conversation: convOut(c), messages: [] });
    const s = await settings();
    await SupportConversation.updateOne({ id: c.id }, { $set: { status: "waiting", handoffAt: new Date() } });
    const m = await addMessage(c.id, { from: "system", text: s.agents.length ? "Connecting you with our customer success team. Someone will reply here shortly, and you'll get their replies even if you close this window." : "Our customer success team has been notified and will reply here shortly." });
    await notifyAgents({ id: c.id, userName: c.userName, company: c.company, subject: String(body.reason || c.subject || "") }, "handoff");
    const fresh = await SupportConversation.findOne({ id: c.id }).lean<Conv | null>();
    return NextResponse.json({ conversation: convOut(fresh), messages: [m] });
  }

  if (action === "rate") {
    const n = Math.max(1, Math.min(5, Number(body.rating) || 0));
    await SupportConversation.updateOne({ id: c.id }, { $set: { rating: n } });
    return NextResponse.json({ ok: true });
  }

  if (action === "close") {
    await SupportConversation.updateOne({ id: c.id }, { $set: { status: "closed", closedAt: new Date() } });
    const m = await addMessage(c.id, { from: "system", text: `${who.name} ended the chat.` });
    return NextResponse.json({ conversation: { ...convOut(c), status: "closed" }, messages: [m] });
  }

  return bad("Unknown action");
}
