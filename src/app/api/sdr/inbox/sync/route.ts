import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxThread from "@/lib/models/inbox-thread";
import { syncThreadMessages } from "@/lib/inbox-sync";
import { invalidateCached } from "@/lib/server-cache";
import { campaignClause, sdrInboxScope } from "../scope";

export const dynamic = "force-dynamic";

const RUNNING = new Set<string>();

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const scope = await sdrInboxScope(String(body.actor || ""));
  if (!scope) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const rows = await InboxThread.find({ ...campaignClause(scope), archivedAt: null })
    .sort({ lastReplyAt: -1 }).limit(30)
    .select("threadKey leadId campaignId")
    .lean<Array<{ threadKey: string; leadId: number; campaignId: number }>>();
  const live = rows.filter((t) => t.threadKey === `${t.leadId}:${t.campaignId}`);
  const owner = scope.me.email;
  if (!RUNNING.has(owner) && live.length) {
    RUNNING.add(owner);
    void (async () => {
      try {
        for (const t of live) await syncThreadMessages(t.leadId, t.campaignId).catch(() => null);
      } finally {
        RUNNING.delete(owner);
        invalidateCached(`sdr-inbox-facts:${owner}`);
      }
    })();
  }
  invalidateCached(`sdr-inbox-facts:${owner}`);
  return NextResponse.json({ ok: true, queued: live.length, checked: rows.length, syncedAt: new Date().toISOString() });
}
