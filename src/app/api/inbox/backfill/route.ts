import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import InboxThread from "@/lib/models/inbox-thread";
import { syncThreadMessages } from "@/lib/inbox-sync";
import { fetchLeadByEmail, fetchAllCampaigns } from "@/lib/smartlead";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

// Recover a reply whose inbox thread was never created (webhook missed it AND the
// lead sat beyond the master-sync page cap). Looks up the lead globally by email,
// then force-syncs its thread in each candidate campaign so the reply is ingested.
// Body/query: { actor, email, projectId? , campaignIds? }
async function run(actor: string, email: string, projectId: string, explicitCampaignIds: number[]) {
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  const lead = await fetchLeadByEmail(email);
  if (!lead) {
    return NextResponse.json({ email, found: false, note: "No lead with this email on the sending platform (check spelling / that it's in a campaign)." });
  }

  // Candidate campaigns: explicit list → project's campaigns → all campaigns.
  await connectDB();
  let campaignIds = explicitCampaignIds;
  if (campaignIds.length === 0 && projectId) {
    const project = await Project.findOne({ id: projectId }).select("smartleadCampaignIds").lean<{ smartleadCampaignIds?: Array<string | number> }>();
    campaignIds = (project?.smartleadCampaignIds || []).map((c) => Number(c)).filter((n) => Number.isFinite(n));
  }
  if (campaignIds.length === 0) {
    const all = await fetchAllCampaigns().catch(() => []);
    campaignIds = all.map((c) => Number(c.id)).filter((n) => Number.isFinite(n));
  }

  const results: Array<{ campaignId: number; messages: number; error?: string }> = [];
  for (const campaignId of campaignIds) {
    const r = await syncThreadMessages(lead.id, campaignId, { force: true }).catch((e) => ({ messages: 0, error: e instanceof Error ? e.message : "sync failed" }));
    results.push({ campaignId, messages: r.messages, error: (r as { error?: string }).error });
  }

  const created = results.filter((r) => r.messages > 0);
  const threads = await InboxThread.find({ leadId: lead.id })
    .select("campaignId campaignName leadEmail replyCount lastReplyAt lastReplyPreview category")
    .lean<{ campaignId: number; campaignName?: string; leadEmail?: string; replyCount?: number; lastReplyAt?: Date | null; lastReplyPreview?: string; category?: string }[]>();

  return NextResponse.json({
    email,
    found: true,
    leadId: lead.id,
    scanned: campaignIds.length,
    recovered: created.length,
    threads: threads.map((t) => ({
      campaignId: t.campaignId,
      campaignName: t.campaignName,
      leadEmail: t.leadEmail,
      replyCount: t.replyCount,
      lastReplyAt: t.lastReplyAt,
      category: t.category,
      preview: (t.lastReplyPreview || "").slice(0, 140),
    })),
  });
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const email = (req.nextUrl.searchParams.get("email") || "").toLowerCase().trim();
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  const campaignIds = (req.nextUrl.searchParams.get("campaignIds") || "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
  return run(actor, email, projectId, campaignIds);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const email = String(body.email || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();
  const campaignIds = (Array.isArray(body.campaignIds) ? body.campaignIds : []).map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0);
  return run(actor, email, projectId, campaignIds);
}
