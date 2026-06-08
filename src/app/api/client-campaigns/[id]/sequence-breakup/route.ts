import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import { fetchCampaignStatistics } from "@/lib/smartlead";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SeqRow = { step: number; sent: number; opened: number; clicked: number; replied: number; bounced: number; unsubscribed: number };

// Per-sequence-step breakup. Smartlead has no native rollup, so we aggregate
// /statistics rows — fetched in PARALLEL batches and shared-cached (10 min) so the
// expensive pass runs once, not on every tab open.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const campaign = await ClientCampaign.findOne({ id }).lean<{ smartleadCampaignId?: number | null } | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const slId = campaign.smartleadCampaignId;
  if (!slId) return NextResponse.json({ configured: false, sequenceBreakup: [] });
  const cid = String(slId);

  const data = await wrap(`camp-seq:${cid}`, 10 * 60_000, async () => {
    const seq = new Map<number, SeqRow>();
    const BATCH = 6;
    const MAX_PAGES = 60;
    let sampled = false;
    let rowsSeen = 0;
    for (let base = 0; base < MAX_PAGES; base += BATCH) {
      const pages = await Promise.all(
        Array.from({ length: BATCH }, (_, i) =>
          fetchCampaignStatistics(cid, { limit: 100, offset: (base + i) * 100 }).catch(() => null),
        ),
      );
      let anyFull = false;
      for (const resp of pages) {
        const rows = (resp?.data as Array<Record<string, unknown>> | undefined) || [];
        if (rows.length === 100) anyFull = true;
        for (const r of rows) {
          rowsSeen++;
          const step = Number(r.sequence_number) || 1;
          if (!seq.has(step)) seq.set(step, { step, sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0, unsubscribed: 0 });
          const s = seq.get(step)!;
          if (r.sent_time) s.sent++;
          if (r.open_time) s.opened++;
          if (r.click_time) s.clicked++;
          if (r.reply_time) s.replied++;
          if (r.is_bounced) s.bounced++;
          if (r.is_unsubscribed) s.unsubscribed++;
        }
      }
      if (!anyFull) break;
      if (base + BATCH >= MAX_PAGES) sampled = true;
    }
    return {
      sequenceBreakup: Array.from(seq.values()).sort((a, b) => a.step - b.step),
      statsSampled: sampled,
      rowsSeen,
    };
  });

  return NextResponse.json({ configured: true, ...data });
}
