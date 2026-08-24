import { NextRequest, NextResponse } from "next/server";
import { callAnalytics, dialerConfigured } from "@/lib/dialer";
import { teamsByEmail } from "@/lib/dialer-teams";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** Per-user calling totals for the Dialer dashboard. */
export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, rows: [] });
  const sp = req.nextUrl.searchParams;
  // Per-user totals cannot be split by client, so a client login is sent to the dashboard
  // endpoint instead of being handed the whole account's numbers.
  const scope = await resolveDialerScope(sp.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ configured: true, rows: [], scope: "client" });
  const res = await callAnalytics({ from: sp.get("from") || undefined, to: sp.get("to") || undefined });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, rows: [] }, { status: res.status });
  const teams = await teamsByEmail(res.data.map((r) => r.user)).catch((): Record<string, string> => ({}));
  return NextResponse.json({
    configured: true,
    rows: res.data.map((r) => ({ ...r, team: teams[(r.user || "").toLowerCase()] || "" })),
  });
}
