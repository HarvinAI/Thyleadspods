import { NextRequest, NextResponse } from "next/server";
import { reconcileCampaigns } from "@/lib/execution";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Manual trigger; the worker also runs this on a schedule.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const result = await reconcileCampaigns({ limit: Number(body.limit) || 200, apply: body.apply !== false });
  return NextResponse.json(result);
}
