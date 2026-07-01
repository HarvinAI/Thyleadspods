import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/portal-access";
import { heyreachConfigured, heyreachCampaignById, heyreachStatsFor, heyreachConversationsFor, heyreachAllSenders, type HeyreachDayStat } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function canRead(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  const r = u?.role || "";
  if (r === "superadmin" || r === "admin" || r === "pod") return true;
  return clientOwnsProject(e, projectId);
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

type SeqStep = { type: string; message: string; subject: string; delayDays: number };

// HeyReach's GetById returns a branching sequence tree whose exact shape varies.
// Pull a flat, best-effort list of steps out of whatever shape is present.
function extractSteps(detail: Record<string, unknown>): SeqStep[] {
  const seq = (detail.sequence || detail.campaignSequence || detail.emailSequence) as Record<string, unknown> | undefined;
  const raw = Array.isArray(seq?.steps) ? (seq!.steps as unknown[])
    : Array.isArray(detail.steps) ? (detail.steps as unknown[])
    : Array.isArray(seq) ? (seq as unknown[])
    : [];
  const str = (o: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) { const v = o[k]; if (typeof v === "string" && v.trim()) return v.trim(); }
    return "";
  };
  const num = (o: Record<string, unknown>, keys: string[]): number => {
    for (const k of keys) { const v = o[k]; if (typeof v === "number" && Number.isFinite(v)) return v; }
    return 0;
  };
  return raw.filter((s): s is Record<string, unknown> => !!s && typeof s === "object").map((s) => ({
    type: str(s, ["type", "actionType", "messageType", "action"]) || "STEP",
    message: str(s, ["message", "body", "text", "content"]),
    subject: str(s, ["subject", "inMailSubject"]),
    delayDays: num(s, ["delayInDays", "delayDays", "delay", "waitDays"]),
  }));
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaignId = Number(id);
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!Number.isFinite(campaignId)) return NextResponse.json({ error: "Invalid campaign id" }, { status: 400 });
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(await canRead(actor, projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const link = await HeyreachLink.findOne({ projectId }).lean<{ campaignIds?: number[] }>();
  const campaignIds = (link?.campaignIds || []).filter((n) => Number.isFinite(n));
  if (!campaignIds.includes(campaignId)) return NextResponse.json({ error: "Campaign not assigned to this client" }, { status: 404 });
  if (!heyreachConfigured()) return NextResponse.json({ configured: false });

  const days = Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30)));
  const payload = await wrap(`heyreach-campaign-intel:${campaignId}:${days}`, 60_000, async () => {
    const start = isoDaysAgo(days - 1);
    const end = new Date().toISOString();
    const [detailRaw, byDay, convos, senders] = await Promise.all([
      heyreachCampaignById(campaignId),
      heyreachStatsFor([campaignId], [], start, end),
      heyreachConversationsFor([campaignId], 0, 30),
      wrap("heyreach-all-senders", 60_000, () => heyreachAllSenders()),
    ]);

    const totals = { connectionsSent: 0, connectionsAccepted: 0, messagesSent: 0, totalMessageStarted: 0, totalMessageReplies: 0, totalInmailStarted: 0, totalInmailReplies: 0, autoTaggedInterested: 0, uniqueLeadsContacted: 0 };
    const series: Array<{ date: string; connectionsSent: number; connectionsAccepted: number; replies: number }> = [];
    for (const [date, s] of Object.entries((byDay || {}) as Record<string, HeyreachDayStat>)) {
      totals.connectionsSent += s.connectionsSent || 0;
      totals.connectionsAccepted += s.connectionsAccepted || 0;
      totals.messagesSent += s.messagesSent || 0;
      totals.totalMessageStarted += s.totalMessageStarted || 0;
      totals.totalMessageReplies += s.totalMessageReplies || 0;
      totals.totalInmailStarted += s.totalInmailStarted || 0;
      totals.totalInmailReplies += s.totalInmailReplies || 0;
      totals.autoTaggedInterested += s.autoTaggedInterested || 0;
      totals.uniqueLeadsContacted += s.uniqueLeadsContacted || 0;
      series.push({ date: date.slice(0, 10), connectionsSent: s.connectionsSent || 0, connectionsAccepted: s.connectionsAccepted || 0, replies: (s.totalMessageReplies || 0) + (s.totalInmailReplies || 0) });
    }
    series.sort((a, b) => a.date.localeCompare(b.date));

    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
    const detail = (detailRaw || {}) as Record<string, unknown>;
    const progress = (detail.progressStats || {}) as Record<string, number>;
    const accountIds = Array.isArray(detail.campaignAccountIds) ? (detail.campaignAccountIds as number[]) : [];
    const senderList = accountIds.map((aid) => {
      const s = senders.find((x) => x.id === aid);
      return {
        id: aid,
        name: s ? ([s.firstName, s.lastName].filter(Boolean).join(" ") || s.emailAddress || `#${aid}`) : `#${aid}`,
        authIsValid: s?.authIsValid ?? null,
        active: s?.isActive ?? null,
        activeCampaigns: s?.activeCampaigns ?? null,
      };
    });

    const replies = totals.totalMessageReplies + totals.totalInmailReplies;
    return {
      configured: true,
      campaign: {
        id: campaignId,
        name: (detail.name as string) || `Campaign ${campaignId}`,
        status: (detail.status as string) || "",
        creationTime: (detail.creationTime as string) || null,
        startedAt: (detail.startedAt as string) || null,
        listName: (detail.linkedInUserListName as string) || "",
        totalUsers: progress.totalUsers || 0,
        finished: progress.totalUsersFinished || 0,
        inProgress: progress.totalUsersInProgress || 0,
        failed: progress.totalUsersFailed || 0,
      },
      kpis: {
        connectionsSent: totals.connectionsSent,
        connectionsAccepted: totals.connectionsAccepted,
        messageReplies: totals.totalMessageReplies,
        inmailReplies: totals.totalInmailReplies,
        interestedLeads: totals.autoTaggedInterested,
        acceptanceRate: pct(totals.connectionsAccepted, totals.connectionsSent),
        replyRate: pct(totals.totalMessageReplies, totals.totalMessageStarted),
        inmailReplyRate: pct(totals.totalInmailReplies, totals.totalInmailStarted),
      },
      funnel: {
        sent: totals.connectionsSent,
        accepted: totals.connectionsAccepted,
        messaged: totals.totalMessageStarted,
        replied: replies,
        interested: totals.autoTaggedInterested,
      },
      series,
      senders: senderList,
      steps: extractSteps(detail),
      conversations: convos.items.slice(0, 30),
      conversationsTotal: convos.totalCount,
      days,
    };
  });

  return NextResponse.json(payload);
}
