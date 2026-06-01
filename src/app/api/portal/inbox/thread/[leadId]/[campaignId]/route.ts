import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import { syncThreadMessages, refreshThreadCategory } from "@/lib/inbox-sync";
import { fetchAllCampaigns, updateLeadCategory, SmartleadRateLimitedError, replyToEmailThread, fetchLeadMessageHistory } from "@/lib/smartlead";
import { syncPipelineForCategory } from "@/lib/pipeline-leads";
import { enqueueCategoryUpdate } from "@/lib/category-queue";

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

  const force = req.nextUrl.searchParams.get("force") === "1";
  await refreshThreadCategory(leadId, campaignId, { force }).catch(() => {});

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

  if (body.action === "reply") {
    const replyBody = String(body.body || "").trim();
    if (!replyBody) return NextResponse.json({ error: "Reply body is required" }, { status: 400 });
    const cc = String(body.cc || "").trim();
    const bcc = String(body.bcc || "").trim();

    let history;
    try {
      history = await fetchLeadMessageHistory(String(campaignId), String(leadId), { force: true });
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        return NextResponse.json({ error: "Smartlead is rate-limited. Try again in a moment." }, { status: 429 });
      }
      return NextResponse.json({ error: "Couldn't load the conversation to reply to." }, { status: 502 });
    }
    const target = [...history].reverse().find((m) => m.stats_id || m.message_id);
    if (!target) {
      return NextResponse.json({ error: "No email in this thread to reply to yet." }, { status: 400 });
    }

    try {
      await replyToEmailThread(String(campaignId), {
        emailStatsId: target.stats_id || "",
        emailBody: textToHtml(replyBody),
        replyMessageId: target.message_id || "",
        replyEmailTime: target.time || "",
        replyEmailBody: target.email_body || "",
        cc,
        bcc,
      });
    } catch (e) {
      if (e instanceof SmartleadRateLimitedError) {
        return NextResponse.json({ error: "Smartlead is rate-limited. Try again in a moment." }, { status: 429 });
      }
      return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send reply" }, { status: 502 });
    }

    await syncThreadMessages(leadId, campaignId, { force: true }).catch(() => {});
    const messages = await InboxMessage.find({ threadKey }).sort({ time: -1 }).lean();
    return NextResponse.json({ ok: true, messages });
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
        pushError = e instanceof Error ? e.message : "Smartlead clear failed";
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
        pushError = e instanceof Error ? e.message : "Smartlead update failed";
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
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
