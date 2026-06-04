import { connectDB } from "@/lib/mongodb";
import ScheduledSend from "@/lib/models/scheduled-send";
import InboxMessage from "@/lib/models/inbox-message";
import InboxThread from "@/lib/models/inbox-thread";
import { replyToEmailThread, fetchLeadMessageHistory } from "@/lib/smartlead";
import { syncThreadMessages } from "@/lib/inbox-sync";

export function zonedTimeToUtc(localISO: string, timezone: string): Date {
  const naive = new Date(localISO);
  if (Number.isNaN(naive.getTime())) return new Date(NaN);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    const parts = Object.fromEntries(fmt.formatToParts(naive).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour === "24" ? "0" : parts.hour), Number(parts.minute), Number(parts.second),
    );
    const offset = asUtc - naive.getTime();
    return new Date(naive.getTime() - offset);
  } catch {
    return naive;
  }
}

async function processOne(doc: { _id: unknown; threadKey: string; leadId: number; campaignId: number; body: string; cc: string; bcc: string; replyToMessageId: string; attachments?: Array<{ name?: string; type?: string; dataBase64?: string }> }): Promise<void> {
  const history = await fetchLeadMessageHistory(String(doc.campaignId), String(doc.leadId), { force: true });
  const wantId = (doc.replyToMessageId || "").trim();
  const target = (wantId && history.find((m) => m.message_id === wantId || m.stats_id === wantId))
    || [...history].reverse().find((m) => m.stats_id || m.message_id);
  if (!target) throw new Error("No email in thread to reply to");
  const attachments = Array.isArray(doc.attachments)
    ? doc.attachments.filter((a) => a && a.dataBase64).map((a) => ({ name: String(a.name || "attachment"), type: String(a.type || "application/octet-stream"), content: String(a.dataBase64 || "") }))
    : [];
  await replyToEmailThread(String(doc.campaignId), {
    emailStatsId: target.stats_id || "",
    emailBody: doc.body,
    replyMessageId: target.message_id || "",
    replyEmailTime: target.time || "",
    replyEmailBody: target.email_body || "",
    cc: doc.cc || "",
    bcc: doc.bcc || "",
    attachments: attachments.length ? attachments : undefined,
  });
  await syncThreadMessages(doc.leadId, doc.campaignId, { force: true }).catch(() => {});
  await InboxThread.updateOne({ threadKey: doc.threadKey }, { $set: { lastReplyAt: new Date(), hasSentReply: true } }).catch(() => {});
  void InboxMessage;
}

let running = false;
export async function processDueScheduledSends(): Promise<{ processed: number; failed: number }> {
  if (running) return { processed: 0, failed: 0 };
  running = true;
  let processed = 0, failed = 0;
  try {
    await connectDB();
    const due = await ScheduledSend.find({ status: "pending", sendAt: { $lte: new Date() } }).limit(10).lean<Array<{ _id: unknown; threadKey: string; leadId: number; campaignId: number; body: string; cc: string; bcc: string; replyToMessageId: string; attachments?: Array<{ name?: string; type?: string; dataBase64?: string }> }>>();
    for (const doc of due) {
      try {
        await processOne(doc);
        await ScheduledSend.updateOne({ _id: doc._id }, { $set: { status: "sent" } });
        processed++;
      } catch (e) {
        await ScheduledSend.updateOne({ _id: doc._id }, { $set: { status: "failed", error: e instanceof Error ? e.message : "send failed" } });
        failed++;
      }
    }
  } finally {
    running = false;
  }
  return { processed, failed };
}

declare global {
  var __scheduledSendTimer: ReturnType<typeof setInterval> | undefined;
}
if (!globalThis.__scheduledSendTimer && process.env.NODE_ENV === "production") {
  globalThis.__scheduledSendTimer = setInterval(() => { void processDueScheduledSends().catch(() => {}); }, 30_000);
}
