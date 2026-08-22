import { NextRequest, NextResponse } from "next/server";
import { callAnalytics, dialerConfigured } from "@/lib/dialer";
import { teamsByEmail } from "@/lib/dialer-teams";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** Per-user calling totals for the Dialer dashboard. */
export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, rows: [] });
  const sp = req.nextUrl.searchParams;
  const res = await callAnalytics({ from: sp.get("from") || undefined, to: sp.get("to") || undefined });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, rows: [] }, { status: res.status });
  const teams = await teamsByEmail(res.data.map((r) => r.user)).catch((): Record<string, string> => ({}));
  return NextResponse.json({
    configured: true,
    rows: res.data.map((r) => ({ ...r, team: teams[(r.user || "").toLowerCase()] || "" })),
  });
}
