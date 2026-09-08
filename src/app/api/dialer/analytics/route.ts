import { NextRequest, NextResponse } from "next/server";
import { callAnalytics, dialerTeamName, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { isDemoEnterpriseActor, demoDialerAnalytics } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/** Per-user calling totals for the Dialer dashboard. */
export async function GET(req: NextRequest) {
  // Same reason as the call log: this company has no seat on the calling platform.
  if (await isDemoEnterpriseActor(req.nextUrl.searchParams.get("actor") || "")) {
    return NextResponse.json(demoDialerAnalytics());
  }
  if (!dialerConfigured()) return NextResponse.json({ configured: false, rows: [] });
  const sp = req.nextUrl.searchParams;
  // Per-user totals cannot be split by client, so a client login is sent to the dashboard
  // endpoint instead of being handed the whole account's numbers.
  const scope = await resolveDialerScope(sp.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ configured: true, rows: [], scope: "client" });
  const res = await callAnalytics({ from: sp.get("from") || undefined, to: sp.get("to") || undefined });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, rows: [] }, { status: res.status });
  const team = dialerTeamName();
  // A member's dashboard is their own calling, so the per-user table is their own row —
  // otherwise the seat scoping on every other panel is undone by this one.
  const seat = scope.scope === "seat" ? scope.seatEmail.toLowerCase() : "";
  const rows = res.data.filter((r) => !seat || String(r.user || "").toLowerCase() === seat);
  return NextResponse.json({
    configured: true,
    scope: scope.scope,
    rows: rows.map((r) => ({ ...r, team })),
  });
}
