import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import { isDemoCampaignLocalId, demoCampaignSeqBreakup } from "@/lib/demo-data";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

// DB-only: per-step sequence breakup from the worker-maintained snapshot.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignSeqBreakup(id));
  await connectDB();
  const snap = await CampaignSnapshot.findOne({ localId: id }).select("sequenceBreakup statsSampled syncedAt").lean<{ sequenceBreakup?: unknown[]; statsSampled?: boolean; syncedAt?: Date } | null>();
  return NextResponse.json({
    configured: true,
    syncing: !snap?.syncedAt,
    sequenceBreakup: snap?.sequenceBreakup || [],
    statsSampled: !!snap?.statsSampled,
  });
}
