import { NextRequest, NextResponse } from "next/server";
import { tenancyOf } from "@/lib/tenancy";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import HeyreachLink from "@/lib/models/heyreach-link";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { clientOwnsProject } from "@/lib/agencies/portal-access";
import { heyreachConfigured, heyreachAllCampaigns, heyreachStatsFor, type HeyreachDayStat } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";
import { isDemoProject } from "@/lib/thyleads/demo-data";
import { isDemoEnterpriseProject, demoLinkedInSummary } from "@/lib/enterprise/demo-linkedin";

export const dynamic = "force-dynamic";

async function canRead(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if ((await tenancyOf(e)).kind === "enterprise") return false;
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

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });
  if (!(await canRead(actor, projectId))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (isDemoEnterpriseProject(projectId)) {
    return NextResponse.json(demoLinkedInSummary(Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30)))));
  }

  await connectDB();
  if (isDemoProject(projectId)) {
    const days = Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30)));
    return NextResponse.json(demoLinkedInSummary(days));
  }
  const link = await HeyreachLink.findOne({ projectId }).lean<{ campaignIds?: number[] }>();
  const campaignIds = (link?.campaignIds || []).filter((n) => Number.isFinite(n));
  if (!heyreachConfigured() || campaignIds.length === 0) {
    return NextResponse.json({ configured: heyreachConfigured(), linked: campaignIds.length > 0, campaignIds });
  }

  const days = Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30)));
  const payload = await wrap(`heyreach-client-summary:${projectId}:${days}`, 60_000, async () => {
    const start = isoDaysAgo(days - 1);
    const end = new Date().toISOString();
    const [byDay, allCampaigns] = await Promise.all([
      heyreachStatsFor(campaignIds, [], start, end),
      wrap("heyreach-all-campaigns", 60_000, () => heyreachAllCampaigns()),
    ]);

    const totals = { connectionsSent: 0, connectionsAccepted: 0, messagesSent: 0, totalMessageStarted: 0, totalMessageReplies: 0, totalInmailStarted: 0, totalInmailReplies: 0, autoTaggedInterested: 0 };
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
      series.push({ date: date.slice(0, 10), connectionsSent: s.connectionsSent || 0, connectionsAccepted: s.connectionsAccepted || 0, replies: (s.totalMessageReplies || 0) + (s.totalInmailReplies || 0) });
    }
    series.sort((a, b) => a.date.localeCompare(b.date));

    const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
    const mine = allCampaigns.filter((c) => campaignIds.includes(c.id));
    const senderIds = new Set<number>();
    mine.forEach((c) => (c.campaignAccountIds || []).forEach((a) => senderIds.add(a)));
    const ranked = mine
      .map((c) => ({ c, totalUsers: c.progressStats?.totalUsers || 0 }))
      .sort((a, b) => b.totalUsers - a.totalUsers)
      .slice(0, 8);
    const perCampaignStats = await Promise.all(
      ranked.map(({ c }) =>
        heyreachStatsFor([c.id], [], start, end).catch(() => null),
      ),
    );
    const topCampaigns = ranked.map(({ c, totalUsers }, i) => {
      const t = { connectionsSent: 0, connectionsAccepted: 0, replies: 0, interested: 0 };
      for (const s of Object.values((perCampaignStats[i] || {}) as Record<string, HeyreachDayStat>)) {
        t.connectionsSent += s.connectionsSent || 0;
        t.connectionsAccepted += s.connectionsAccepted || 0;
        t.replies += (s.totalMessageReplies || 0) + (s.totalInmailReplies || 0);
        t.interested += s.autoTaggedInterested || 0;
      }
      return {
        id: c.id, name: c.name, status: c.status,
        totalUsers, finished: c.progressStats?.totalUsersFinished || 0, inProgress: c.progressStats?.totalUsersInProgress || 0,
        startedAt: c.startedAt || c.creationTime || "",
        connectionsSent: t.connectionsSent,
        connectionsAccepted: t.connectionsAccepted,
        replies: t.replies,
        interested: t.interested,
        acceptanceRate: pct(t.connectionsAccepted, t.connectionsSent),
        replyRate: pct(t.replies, t.connectionsAccepted),
      };
    });

    return {
      configured: true,
      linked: true,
      campaignIds,
      kpis: {
        connectionsAccepted: totals.connectionsAccepted,
        messageReplies: totals.totalMessageReplies,
        inmailReplies: totals.totalInmailReplies,
        interestedLeads: totals.autoTaggedInterested,
        acceptanceRate: pct(totals.connectionsAccepted, totals.connectionsSent),
        replyRate: pct(totals.totalMessageReplies, totals.totalMessageStarted),
        inmailReplyRate: pct(totals.totalInmailReplies, totals.totalInmailStarted),
        connectionsSent: totals.connectionsSent,
        messagesSent: totals.messagesSent,
      },
      series,
      campaignsCount: mine.length,
      activeCampaigns: mine.filter((c) => (c.status || "").toUpperCase().includes("ACTIVE") || (c.status || "").toUpperCase().includes("PROGRESS")).length,
      sendersCount: senderIds.size,
      topCampaigns,
      days,
    };
  });

  return NextResponse.json(payload);
}
