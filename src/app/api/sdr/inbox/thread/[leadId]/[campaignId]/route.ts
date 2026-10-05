import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import { syncThreadMessages } from "@/lib/inbox-sync";
import { syncPipelineForCategory } from "@/lib/pipeline-leads";
import { invalidateCached } from "@/lib/server-cache";
import { POST as sharedThreadPost } from "@/app/api/inbox/thread/[leadId]/[campaignId]/route";
import { sdrInboxScope } from "../../../scope";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ leadId: string; campaignId: string }> };

type ThreadDoc = {
  threadKey: string; leadId: number; campaignId: number; leadFirstName?: string; leadLastName?: string; leadEmail?: string;
  leadCompany?: string; leadTitle?: string; leadPhone?: string; messageHistorySyncedAt?: Date | null; lastReplySubject?: string;
};

const STALE_MS = 2 * 60_000;
const DELEGATED = new Set(["reply", "forward", "schedule-send", "generate-reply", "clear-category", "assign"]);

async function resolve(actor: string, params: Params["params"]) {
  const { leadId: l, campaignId: c } = await params;
  const leadId = Number(l);
  const campaignId = Number(c);
  if (!Number.isFinite(leadId) || !Number.isFinite(campaignId)) return { error: NextResponse.json({ error: "invalid ids" }, { status: 400 }) };
  const scope = await sdrInboxScope(actor);
  if (!scope) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  if (!scope.campaignIds.includes(campaignId)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  await connectDB();
  const thread = await InboxThread.findOne({ leadId, campaignId }).lean<ThreadDoc | null>();
  if (!thread) return { error: NextResponse.json({ error: "Conversation not found" }, { status: 404 }) };
  return { scope, leadId, campaignId, thread, live: thread.threadKey === `${leadId}:${campaignId}` };
}

function htmlToText(html: string): string {
  return (html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

export async function GET(req: NextRequest, { params }: Params) {
  const r = await resolve(req.nextUrl.searchParams.get("actor") || "", params);
  if ("error" in r) return r.error;
  const { thread, leadId, campaignId, live } = r;
  if (live) {
    const synced = thread.messageHistorySyncedAt ? new Date(thread.messageHistorySyncedAt).getTime() : 0;
    if (Date.now() - synced > STALE_MS) void syncThreadMessages(leadId, campaignId).catch(() => null);
  }
  const [fresh, messages] = await Promise.all([
    InboxThread.findOne({ threadKey: thread.threadKey }).lean(),
    InboxMessage.find({ threadKey: thread.threadKey }).sort({ time: -1 }).lean(),
  ]);
  return NextResponse.json({ thread: fresh, messages, syncing: live && messages.length === 0 });
}

export async function POST(req: NextRequest, { params }: Params) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = String(body.actor || "");
  const r = await resolve(actor, params);
  if ("error" in r) return r.error;
  const { thread, leadId, campaignId, live, scope } = r;
  const key = thread.threadKey;
  const action = String(body.action || "");
  invalidateCached(`sdr-inbox-facts:${scope.me.email}`);

  const categoryId = Number(body.categoryId);
  if (live && (DELEGATED.has(action) || (action === "set-category" && Number.isFinite(categoryId) && categoryId > 0))) {
    const forwarded = new NextRequest(req.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, actor: scope.me.email }),
    });
    return sharedThreadPost(forwarded, { params: Promise.resolve({ leadId: String(leadId), campaignId: String(campaignId) }) });
  }

  const set = async (fields: Record<string, unknown>) => InboxThread.updateOne({ threadKey: key }, { $set: fields });

  switch (action) {
    case "mark-read": await set({ locallyReadAt: new Date() }); return NextResponse.json({ ok: true });
    case "mark-unread": await set({ locallyReadAt: null }); return NextResponse.json({ ok: true });
    case "toggle-star": await set({ starred: body.starred === true }); return NextResponse.json({ ok: true, starred: body.starred === true });
    case "toggle-archive": await set({ archivedAt: body.archived === true ? new Date() : null }); return NextResponse.json({ ok: true });
    case "assign": await set({ assignedTo: String(body.assignee || "").trim() }); return NextResponse.json({ ok: true });
    case "snooze": {
      const until = body.until ? new Date(String(body.until)) : null;
      if (until && Number.isNaN(until.getTime())) return NextResponse.json({ error: "Invalid snooze time" }, { status: 400 });
      await set({ snoozedUntil: until });
      return NextResponse.json({ ok: true, snoozedUntil: until });
    }
    case "set-reminder": {
      const raw = String(body.remindAt || "");
      const at = raw ? new Date(raw) : null;
      if (at && Number.isNaN(at.getTime())) return NextResponse.json({ error: "Invalid reminder time" }, { status: 400 });
      await set({ reminderAt: at, reminderNote: String(body.note || "").slice(0, 500) });
      return NextResponse.json({ ok: true, reminderAt: at });
    }
    case "save-note": {
      const note = String(body.note || "").slice(0, 4000);
      await set({ sdrNote: note, sdrNoteBy: scope.me.email, sdrNoteAt: new Date() });
      return NextResponse.json({ ok: true, note });
    }
    case "set-labels": {
      const labels = Array.isArray(body.labels) ? Array.from(new Set((body.labels as unknown[]).map((l) => String(l).trim()).filter(Boolean))).slice(0, 12) : [];
      await set({ labels });
      return NextResponse.json({ ok: true, labels });
    }
    case "set-category":
    case "clear-category": {
      const categoryName = action === "clear-category" ? "" : String(body.categoryName || "").trim();
      if (action === "set-category" && !categoryName) return NextResponse.json({ error: "categoryName required" }, { status: 400 });
      await set({ category: categoryName });
      const pipeline = live
        ? await syncPipelineForCategory({
            leadId, campaignId, category: categoryName, source: "dashboard",
            lead: thread.leadEmail ? {
              first_name: thread.leadFirstName, last_name: thread.leadLastName, email: thread.leadEmail,
              company_name: thread.leadCompany, job_title: thread.leadTitle, phone_number: thread.leadPhone,
            } : null,
          }).catch(() => ({ action: "noop" as const }))
        : { action: "noop" as const };
      return NextResponse.json({ ok: true, category: categoryName, pipelineAction: pipeline.action });
    }
    case "reply": {
      const html = String(body.body || "");
      if (!htmlToText(html)) return NextResponse.json({ error: "Reply body is required" }, { status: 400 });
      const subj = thread.lastReplySubject ? (/^re:/i.test(thread.lastReplySubject) ? thread.lastReplySubject : `Re: ${thread.lastReplySubject}`) : "Re: your message";
      await InboxMessage.updateOne(
        { messageId: `manual-${key}-${Date.now()}` },
        { $set: { threadKey: key, leadId, campaignId, time: new Date(), type: "SENT", manualReply: true, sentBy: scope.me.email, subject: subj, body: html, fromEmail: scope.me.email, toEmail: String(body.to || thread.leadEmail || ""), syncedAt: new Date() } },
        { upsert: true },
      );
      await set({ lastReplyAt: new Date(), hasSentReply: true, locallyReadAt: new Date() });
      const messages = await InboxMessage.find({ threadKey: key }).sort({ time: -1 }).lean();
      return NextResponse.json({ ok: true, messages, recordedOnly: true });
    }
    default:
      return NextResponse.json({ error: "This action isn't available on this conversation." }, { status: 400 });
  }
}
