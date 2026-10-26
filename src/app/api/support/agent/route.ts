import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { SupportConversation, SupportMessage } from "@/lib/models/support";
import { addMessage, history, isAgent, msgOut } from "@/lib/support/core";

export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
type Conv = Record<string, unknown> & { id: string; status: string; lastMessageAt?: Date; handoffAt?: Date | null; createdAt?: Date; closedAt?: Date | null };

const out = (c: Conv) => ({
  id: c.id, userEmail: c.userEmail, userName: c.userName, userRole: c.userRole, company: c.company, page: c.page, status: c.status,
  assignedTo: c.assignedTo || "", assignedName: c.assignedName || "", subject: c.subject || "", lastMessage: c.lastMessage || "",
  lastMessageAt: iso(c.lastMessageAt), handoffAt: iso(c.handoffAt || null), createdAt: iso(c.createdAt), unread: Number(c.unreadForAgent || 0), rating: c.rating ?? null, meeting: c.meeting || null,
});

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase();
  const me = await isAgent(actor);
  if (sp.get("view") === "me") {
    if (!me.ok) return NextResponse.json({ agent: false, waiting: 0 });
    await connectDB();
    const waiting = await SupportConversation.countDocuments({ status: "waiting" });
    const unread = await SupportConversation.countDocuments({ status: "open", assignedTo: actor, unreadForAgent: { $gt: 0 } });
    return NextResponse.json({ agent: true, superadmin: me.superadmin, waiting: waiting + unread });
  }
  if (!me.ok) return bad("You're not on the support team.", 403);
  await connectDB();
  const id = sp.get("id") || "";
  if (id) {
    const c = await SupportConversation.findOne({ id }).lean<Conv | null>();
    if (!c) return bad("Not found", 404);
    const after = sp.get("after");
    const msgs = after
      ? await SupportMessage.find({ conversationId: id, createdAt: { $gt: new Date(after) } }).sort({ createdAt: 1 }).limit(200).lean()
      : await history(id, 200);
    if (Number(c.unreadForAgent || 0) > 0 && (c.assignedTo === actor || !c.assignedTo)) await SupportConversation.updateOne({ id }, { $set: { unreadForAgent: 0 } });
    const past = await SupportConversation.countDocuments({ userEmail: String(c.userEmail || ""), id: { $ne: id } });
    return NextResponse.json({ conversation: out(c), messages: (msgs as Array<Parameters<typeof msgOut>[0]>).map(msgOut), past });
  }
  const box = sp.get("box") || "waiting";
  const q = (sp.get("q") || "").trim();
  const filter: Record<string, unknown> =
    box === "waiting" ? { status: "waiting" }
      : box === "mine" ? { status: "open", assignedTo: actor }
        : box === "open" ? { status: "open" }
          : box === "bot" ? { status: "bot" }
            : { status: "closed" };
  if (q) { const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" }; filter.$or = [{ userName: rx }, { userEmail: rx }, { company: rx }, { subject: rx }]; }
  const [list, counts] = await Promise.all([
    SupportConversation.find(filter).sort({ lastMessageAt: -1 }).limit(100).lean<Conv[]>(),
    Promise.all([
      SupportConversation.countDocuments({ status: "waiting" }),
      SupportConversation.countDocuments({ status: "open", assignedTo: actor }),
      SupportConversation.countDocuments({ status: "open" }),
      SupportConversation.countDocuments({ status: "bot", lastMessageAt: { $gte: new Date(Date.now() - 7 * 86_400_000) } }),
    ]),
  ]);
  return NextResponse.json({ items: list.map(out), counts: { waiting: counts[0], mine: counts[1], open: counts[2], bot: counts[3] }, me: { name: me.name, superadmin: me.superadmin } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "").toLowerCase();
  const me = await isAgent(actor);
  if (!me.ok) return bad("You're not on the support team.", 403);
  await connectDB();
  const id = String(body.id || "");
  const c = await SupportConversation.findOne({ id }).lean<Conv | null>();
  if (!c) return bad("Not found", 404);
  const action = String(body.action || "");
  const claim = async () => {
    if (c.assignedTo === actor) return null;
    await SupportConversation.updateOne({ id }, { $set: { assignedTo: actor, assignedName: me.name, status: "open", ...(c.firstReplyAt ? {} : {}) } });
    return addMessage(id, { from: "system", text: `${me.name} from Harvin customer success joined the chat.` });
  };
  if (action === "claim") {
    const m = await claim();
    return NextResponse.json({ ok: true, messages: m ? [m] : [] });
  }
  if (action === "reply") {
    const text = String(body.text || "").trim().slice(0, 4000);
    if (!text) return bad("Type a reply.");
    const joined = await claim();
    const m = await addMessage(id, { from: "agent", text, authorEmail: actor, authorName: me.name });
    if (!c.firstReplyAt) await SupportConversation.updateOne({ id }, { $set: { firstReplyAt: new Date() } });
    return NextResponse.json({ ok: true, messages: [...(joined ? [joined] : []), m] });
  }
  if (action === "close") {
    await SupportConversation.updateOne({ id }, { $set: { status: "closed", closedAt: new Date() } });
    const m = await addMessage(id, { from: "system", text: `${me.name} closed this chat. Reply anytime to start a new one.` });
    return NextResponse.json({ ok: true, messages: [m] });
  }
  if (action === "reopen") {
    await SupportConversation.updateOne({ id }, { $set: { status: "open", assignedTo: actor, assignedName: me.name, closedAt: null } });
    return NextResponse.json({ ok: true, messages: [] });
  }
  return bad("Unknown action");
}
