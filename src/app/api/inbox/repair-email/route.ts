import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import InboxThread from "@/lib/models/inbox-thread";
import { syncThreadMessages } from "@/lib/inbox-sync";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

// Force-pull the latest messages (incl. missed replies) from Smartlead for every
// thread of a given lead email. Recovers a reply the webhook never delivered.
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const email = (req.nextUrl.searchParams.get("email") || "").toLowerCase().trim();
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  await connectDB();
  const threads = await InboxThread.find({ leadEmail: email })
    .select("leadId campaignId campaignName threadKey replyCount lastReplyAt category")
    .lean<{ leadId: number; campaignId: number; campaignName?: string; threadKey: string; replyCount?: number; lastReplyAt?: Date | null; category?: string }[]>();

  if (threads.length === 0) {
    return NextResponse.json({ email, threads: 0, note: "No inbox thread exists for this lead. The webhook never created one — the lead may not be in a tracked campaign, or the reply hasn't been ingested. Open the lead in a campaign's inbox to trigger a live fetch." });
  }

  const results = [];
  for (const t of threads) {
    const before = { replyCount: t.replyCount || 0, lastReplyAt: t.lastReplyAt || null, category: t.category || "" };
    const sync = await syncThreadMessages(t.leadId, t.campaignId, { force: true }).catch((e) => ({ messages: 0, error: e instanceof Error ? e.message : "sync failed" }));
    const after = await InboxThread.findOne({ threadKey: t.threadKey }).select("replyCount lastReplyAt category lastReplyPreview").lean<{ replyCount?: number; lastReplyAt?: Date | null; category?: string; lastReplyPreview?: string }>();
    results.push({
      campaignId: t.campaignId,
      campaignName: t.campaignName || "",
      messagesFetched: sync.messages,
      error: (sync as { error?: string }).error,
      before,
      after: { replyCount: after?.replyCount || 0, lastReplyAt: after?.lastReplyAt || null, category: after?.category || "", preview: after?.lastReplyPreview || "" },
    });
  }
  return NextResponse.json({ email, threads: threads.length, results });
}
