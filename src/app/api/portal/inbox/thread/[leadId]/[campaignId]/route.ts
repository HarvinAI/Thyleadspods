import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import { syncThreadMessages, refreshThreadCategory } from "@/lib/inbox-sync";
import { fetchAllCampaigns, updateLeadCategory, SmartleadRateLimitedError, replyToEmailThread, fetchLeadMessageHistory } from "@/lib/smartlead";
import { syncPipelineForCategory } from "@/lib/pipeline-leads";
import { enqueueCategoryUpdate } from "@/lib/category-queue";
import { llm } from "@/lib/onboarding/llm";
import { sendHtmlEmail, isSmtpConfigured } from "@/lib/mailer";
import ScheduledSend from "@/lib/models/scheduled-send";
import { zonedTimeToUtc } from "@/lib/scheduled-send";
import Notification from "@/lib/models/notification";
import { isDemoProject, demoThread } from "@/lib/demo-data";

async function notifyAssignee(assignee: string, threadKey: string): Promise<void> {
  if (!assignee || !/@/.test(assignee)) return;
  const t = await InboxThread.findOne({ threadKey })
    .select("leadFirstName leadLastName leadEmail leadCompany")
    .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string }>();
  const lead = `${t?.leadFirstName || ""} ${t?.leadLastName || ""}`.trim() || t?.leadEmail || "a lead";
  await Notification.create({
    forRole: "pod",
    forPodId: "__assigned__",
    forUserEmail: assignee.toLowerCase(),
    message: `You've been assigned a conversation with ${lead}${t?.leadCompany ? ` (${t.leadCompany})` : ""}. Please review and follow up.`,
  }).catch(() => null);
}

function stripHtml(html: string): string {
  return (html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&[a-z]+;/gi, " ").replace(/\s+/g, " ").trim();
}
function textToReplyHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc.split(/\n{2,}/).map((p) => `<p>${p.trim().replace(/\n/g, "<br>")}</p>`).join("");
}

const STALE_HISTORY_MS = 2 * 60_000;

function textToHtml(text: string): string {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function normalize(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function projectCampaignIds(projectId: string): Promise<number[]> {
  await connectDB();
  const project = await Project.findOne({ id: projectId })
    .select("id clientName smartleadCampaignIds")
    .lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>();
  if (!project) return [];

  const explicit = (project.smartleadCampaignIds || [])
    .map((s) => Number(String(s).trim()))
    .filter((n) => Number.isFinite(n));
  if (explicit.length > 0) return explicit;

  const clientName = (project.clientName || "").trim();
  if (!clientName || !process.env.SMARTLEAD_API_KEY) return [];
  try {
    const all = await fetchAllCampaigns();
    const needle = normalize(clientName);
    return all
      .filter((c) => needle && normalize(c.name || "").includes(needle))
      .map((c) => Number(c.id))
      .filter((n) => Number.isFinite(n));
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ leadId: string; campaignId: string }> }) {
  const { leadId: leadIdStr, campaignId: campaignIdStr } = await params;
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }

  const leadId = Number(leadIdStr);
  const campaignId = Number(campaignIdStr);
  if (!Number.isFinite(leadId) || !Number.isFinite(campaignId)) {
    return NextResponse.json({ error: "invalid ids" }, { status: 400 });
  }

  if (isDemoProject(projectId)) return NextResponse.json(demoThread(leadId, campaignId));

  const allowed = await projectCampaignIds(projectId);
  if (!allowed.includes(campaignId)) {
    return NextResponse.json({ error: "Forbidden — campaign not in this project" }, { status: 403 });
  }

  await connectDB();
  const threadKey = `${leadId}:${campaignId}`;
  const thread = await InboxThread.findOne({ threadKey }).lean<{ messageHistorySyncedAt?: Date | null }>();

  const stale = !thread?.messageHistorySyncedAt || Date.now() - new Date(thread.messageHistorySyncedAt).getTime() > STALE_HISTORY_MS;
  if (stale) {
    const hasAny = await InboxMessage.exists({ threadKey });
    if (!hasAny) {
      await syncThreadMessages(leadId, campaignId);
    } else {
      void syncThreadMessages(leadId, campaignId);
    }
  }

  // Only block on the Smartlead refresh for an explicit ?force=1; otherwise
  // fire-and-forget so the thread never waits on a rate-limited Smartlead call
  // (categories arrive via the webhook).
  const force = req.nextUrl.searchParams.get("force") === "1";
  if (force) {
    await refreshThreadCategory(leadId, campaignId, { force: true }).catch(() => {});
  } else {
    void refreshThreadCategory(leadId, campaignId, {}).catch(() => {});
  }

  const [updatedThread, messages] = await Promise.all([
    InboxThread.findOne({ threadKey }).lean(),
    InboxMessage.find({ threadKey }).sort({ time: -1 }).lean(),
  ]);

  return NextResponse.json({ thread: updatedThread, messages });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ leadId: string; campaignId: string }> }) {
  const { leadId: leadIdStr, campaignId: campaignIdStr } = await params;
  const body = await req.json().catch(() => ({}));
  const projectId = String(body.projectId || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }

  const leadId = Number(leadIdStr);
  const campaignId = Number(campaignIdStr);
  const threadKey = `${leadId}:${campaignId}`;

  const allowed = await projectCampaignIds(projectId);
  if (!allowed.includes(campaignId)) {
    return NextResponse.json({ error: "Forbidden — campaign not in this project" }, { status: 403 });
  }

  await connectDB();

  const actor = String(body.actor || "").toLowerCase().trim();
  let actorRoleVal = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!actorRoleVal && actor) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    actorRoleVal = u?.role || "";
  }
  const isInternalActor = ["superadmin", "admin", "pod"].includes(actorRoleVal);
  const READ_ONLY_ACTIONS = new Set(["mark-read", "mark-unread"]);
  if (!isInternalActor && !READ_ONLY_ACTIONS.has(String(body.action || ""))) {
    return NextResponse.json({ error: "The client portal is read-only." }, { status: 403 });
  }

  if (body.action === "reply") {
    const replyBody = String(body.body || "").trim();
    if (!replyBody) return NextResponse.json({ error: "Reply body is required" }, { status: 400 });
    const toOverride = String(body.to || "").trim();
    const cc = String(body.cc || "").trim();
    const bcc = String(body.bcc || "").trim();
    const isHtml = body.isHtml === true;
    const attachments = Array.isArray(body.attachments)
      ? (body.attachments as Array<{ name?: string; type?: string; dataBase64?: string }>)
          .filter((a) => a && a.dataBase64)
          .map((a) => ({ name: String(a.name || "attachment"), type: String(a.type || "application/octet-stream"), content: String(a.dataBase64 || "") }))
      : [];

    let history;
    try {
      history = await fetchLeadMessageHistory(String(campaignId), String(leadId), { force: true, interactive: true });
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        return NextResponse.json({ error: "The sending platform is rate-limited. Try again in a moment." }, { status: 429 });
      }
      return NextResponse.json({ error: "Couldn't load the conversation to reply to." }, { status: 502 });
    }
    const wantId = String(body.replyToMessageId || "").trim();
    const target = (wantId && history.find((m) => m.message_id === wantId || m.stats_id === wantId))
      || [...history].reverse().find((m) => m.stats_id || m.message_id);
    if (!target) {
      // The reply came from a colleague on the same account (not the lead itself), so
      // it's not in the lead's Smartlead history. Fall back to a direct SMTP reply to
      // the actual replier so it's still possible to respond.
      let recipient = toOverride;
      if (!recipient) {
        const lastReply = await InboxMessage.find({ threadKey, type: { $regex: /reply/i } })
          .sort({ time: -1 }).limit(1).lean<{ fromEmail?: string }[]>();
        recipient = (lastReply[0]?.fromEmail || "").trim();
      }
      if (!recipient || !isSmtpConfigured()) {
        return NextResponse.json({ error: "No email in this thread to reply to yet." }, { status: 400 });
      }
      const t = await InboxThread.findOne({ threadKey }).select("lastReplySubject").lean<{ lastReplySubject?: string }>();
      const subj = t?.lastReplySubject ? (/^re:/i.test(t.lastReplySubject) ? t.lastReplySubject : `Re: ${t.lastReplySubject}`) : "Re: your message";
      const html = isHtml ? replyBody : textToHtml(replyBody);
      const extra = [cc, bcc].join(",").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      const sent = await sendHtmlEmail({ to: [recipient, ...extra], subject: subj, html });
      if (!sent.ok) return NextResponse.json({ error: sent.error || "Failed to send reply" }, { status: 502 });
      await InboxMessage.updateOne(
        { messageId: `manual-${threadKey}-${Date.now()}` },
        { $set: { threadKey, leadId, campaignId, time: new Date(), type: "SENT", manualReply: true, sentBy: actor, subject: subj, body: html, fromEmail: "", toEmail: recipient, syncedAt: new Date() } },
        { upsert: true },
      ).catch(() => {});
      await InboxThread.updateOne({ threadKey }, { $set: { lastReplyAt: new Date(), hasSentReply: true } });
      const messages = await InboxMessage.find({ threadKey }).sort({ time: -1 }).lean();
      return NextResponse.json({ ok: true, messages, viaSmtp: true });
    }

    try {
      await replyToEmailThread(String(campaignId), {
        emailStatsId: target.stats_id || "",
        emailBody: isHtml ? replyBody : textToHtml(replyBody),
        replyMessageId: target.message_id || "",
        replyEmailTime: target.time || "",
        replyEmailBody: target.email_body || "",
        to: toOverride,
        cc,
        bcc,
        attachments: attachments.length ? attachments : undefined,
      });
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        return NextResponse.json({ error: "The sending platform is rate-limited. Try again in a moment." }, { status: 429 });
      }
      return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send reply" }, { status: 502 });
    }

    await syncThreadMessages(leadId, campaignId, { force: true }).catch(() => {});
    const sentHtml = isHtml ? replyBody : textToHtml(replyBody);
    await InboxMessage.updateOne(
      { messageId: `manual-${threadKey}-${Date.now()}` },
      { $set: {
        threadKey, leadId, campaignId, time: new Date(),
        type: "SENT", manualReply: true, sentBy: actor,
        subject: target.subject || "", body: sentHtml,
        fromEmail: target.to || "", toEmail: toOverride || target.from || "",
        syncedAt: new Date(),
      } },
      { upsert: true },
    ).catch(() => {});
    await InboxThread.updateOne({ threadKey }, { $set: { lastReplyAt: new Date(), hasSentReply: true } });
    const messages = await InboxMessage.find({ threadKey }).sort({ time: -1 }).lean();
    return NextResponse.json({ ok: true, messages });
  }

  if (body.action === "toggle-star") {
    const starred = body.starred === true;
    await InboxThread.updateOne({ threadKey }, { $set: { starred } });
    return NextResponse.json({ ok: true, starred });
  }
  if (body.action === "toggle-archive") {
    const archived = body.archived === true;
    await InboxThread.updateOne({ threadKey }, { $set: { archivedAt: archived ? new Date() : null } });
    return NextResponse.json({ ok: true, archived });
  }
  if (body.action === "assign") {
    const assignee = typeof body.assignee === "string" ? body.assignee.trim() : "";
    await InboxThread.updateOne({ threadKey }, { $set: { assignedTo: assignee } });
    if (assignee) await notifyAssignee(assignee, threadKey);
    return NextResponse.json({ ok: true, assignedTo: assignee });
  }
  if (body.action === "schedule-send") {
    const html = String(body.body || "");
    if (!stripHtml(html)) return NextResponse.json({ error: "Message body is required." }, { status: 400 });
    const sendAt = zonedTimeToUtc(String(body.whenISO || ""), String(body.timezone || "UTC"));
    if (Number.isNaN(sendAt.getTime())) return NextResponse.json({ error: "Invalid schedule time." }, { status: 400 });
    if (sendAt.getTime() < Date.now() - 60_000) return NextResponse.json({ error: "Pick a time in the future." }, { status: 400 });
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    await ScheduledSend.create({
      threadKey, leadId, campaignId, body: html,
      cc: String(body.cc || "").trim(), bcc: String(body.bcc || "").trim(),
      replyToMessageId: String(body.replyToMessageId || "").trim(),
      attachments, sendAt, timezone: String(body.timezone || "UTC"), createdBy: projectId,
    });
    return NextResponse.json({ ok: true, scheduledAt: sendAt.toISOString() });
  }
  if (body.action === "set-reminder") {
    const raw = typeof body.remindAt === "string" ? body.remindAt : "";
    const at = raw ? new Date(raw) : new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (Number.isNaN(at.getTime())) return NextResponse.json({ error: "Invalid reminder time" }, { status: 400 });
    await InboxThread.updateOne({ threadKey }, { $set: { reminderAt: at } });
    return NextResponse.json({ ok: true, reminderAt: at.toISOString() });
  }
  if (body.action === "generate-reply") {
    const thread = await InboxThread.findOne({ threadKey })
      .select("leadFirstName leadLastName leadEmail leadCompany leadTitle campaignName")
      .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string; leadTitle?: string; campaignName?: string }>();
    const history = await InboxMessage.find({ threadKey }).sort({ time: 1 }).lean<Array<{ type?: string; body?: string }>>();
    if (history.length === 0) return NextResponse.json({ error: "No conversation to reply to yet." }, { status: 400 });
    const leadName = `${thread?.leadFirstName || ""} ${thread?.leadLastName || ""}`.trim() || (thread?.leadEmail || "the lead");
    const transcript = history.slice(-8).map((m) => `${(m.type || "").toUpperCase() === "REPLY" ? leadName : "Us"}: ${stripHtml(m.body || "").slice(0, 1200)}`).join("\n\n");
    const result = await llm({
      model: "sonnet",
      maxTokens: 700,
      system: "You are an expert B2B sales development representative. Draft a concise, warm, professional email reply that moves the conversation forward without being pushy. Plain text only — no subject line, no markdown, no placeholders; use the real recipient name. Under 130 words, end with a clear friendly call to action.",
      user: `Recipient: ${leadName}${thread?.leadTitle ? `, ${thread.leadTitle}` : ""}${thread?.leadCompany ? ` at ${thread.leadCompany}` : ""}.\nCampaign: ${thread?.campaignName || ""}.\n\nConversation so far (most recent last):\n${transcript}\n\nWrite only the body of our next reply.`,
      mockOutput: `Hi ${leadName.split(" ")[0] || "there"},\n\nThanks so much for getting back to me. Would you be open to a quick 15-minute call this week? Happy to work around your schedule.\n\nBest regards`,
    });
    const text = (result.text || "").trim();
    if (!text) return NextResponse.json({ error: "Couldn't generate a reply. Try again." }, { status: 502 });
    return NextResponse.json({ ok: true, html: textToReplyHtml(text), text, live: result.isLive });
  }
  if (body.action === "mark-read") {
    await InboxThread.updateOne({ threadKey }, { $set: { locallyReadAt: new Date() } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "mark-unread") {
    await InboxThread.updateOne({ threadKey }, { $set: { locallyReadAt: null } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "clear-category") {
    let pushed = false;
    let queued = false;
    let pushError = "";
    try {
      await updateLeadCategory(String(campaignId), String(leadId), null, { failFast: true });
      pushed = true;
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        await enqueueCategoryUpdate({ leadId, campaignId, categoryId: null, categoryName: "" });
        queued = true;
      } else {
        pushError = e instanceof Error ? e.message : "Clear failed on the sending platform";
      }
    }
    await InboxThread.updateOne({ threadKey }, { $set: { category: "", categorySyncedAt: new Date() } });
    const pipelineSync = await syncPipelineForCategory({
      leadId,
      campaignId,
      category: "",
      source: "dashboard",
    }).catch(() => ({ action: "noop" as const }));
    return NextResponse.json({ ok: true, category: "", pushed, queued, pushError, pipelineAction: pipelineSync.action });
  }
  if (body.action === "set-category") {
    const categoryId = Number(body.categoryId);
    const categoryName = String(body.categoryName || "");
    if (!Number.isFinite(categoryId) || categoryId <= 0) {
      return NextResponse.json({ error: "categoryId required (positive number)" }, { status: 400 });
    }
    let pushed = false;
    let queued = false;
    let pushError = "";
    try {
      await updateLeadCategory(String(campaignId), String(leadId), categoryId, { failFast: true });
      pushed = true;
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        await enqueueCategoryUpdate({ leadId, campaignId, categoryId, categoryName });
        queued = true;
      } else {
        pushError = e instanceof Error ? e.message : "Update failed on the sending platform";
      }
    }
    await InboxThread.updateOne({ threadKey }, { $set: { category: categoryName } });
    const thread = await InboxThread.findOne({ threadKey })
      .select("leadFirstName leadLastName leadEmail leadCompany leadTitle leadPhone")
      .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string; leadTitle?: string; leadPhone?: string }>();
    const pipelineSync = await syncPipelineForCategory({
      leadId,
      campaignId,
      category: categoryName,
      source: "dashboard",
      lead: thread?.leadEmail ? {
        first_name: thread.leadFirstName,
        last_name: thread.leadLastName,
        email: thread.leadEmail,
        company_name: thread.leadCompany,
        job_title: thread.leadTitle,
        phone_number: thread.leadPhone,
      } : null,
    }).catch(() => ({ action: "noop" as const }));
    return NextResponse.json({ ok: true, category: categoryName, pushed, queued, pushError, pipelineAction: pipelineSync.action });
  }
  if (body.action === "forward") {
    const to = String(body.to || "").trim();
    if (!to) return NextResponse.json({ error: "A recipient (To) is required to forward." }, { status: 400 });
    if (!isSmtpConfigured()) return NextResponse.json({ error: "Forwarding needs SMTP configured (SMTP_USER / SMTP_PASS)." }, { status: 503 });
    const html = String(body.body || "");
    if (!stripHtml(html)) return NextResponse.json({ error: "Message body is required." }, { status: 400 });
    const subject = String(body.subject || "Fwd: conversation");
    const extra = [String(body.cc || ""), String(body.bcc || "")].join(",").split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    const recipients = [to, ...extra];
    const sent = await sendHtmlEmail({ to: recipients, subject, html });
    if (!sent.ok) return NextResponse.json({ error: sent.error || "Failed to forward." }, { status: 502 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
