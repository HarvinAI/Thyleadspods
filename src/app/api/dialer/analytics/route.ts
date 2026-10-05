import { NextRequest, NextResponse } from "next/server";
import { callAnalytics, dialerTeamName, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { isDemoEnterpriseActor, demoDialerAnalytics } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  if (await isDemoEnterpriseActor(req.nextUrl.searchParams.get("actor") || "")) {
    return NextResponse.json(demoDialerAnalytics());
  }
  if (!dialerConfigured()) return NextResponse.json({ configured: false, rows: [] });
  const sp = req.nextUrl.searchParams;
  const scope = await resolveDialerScope(sp.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ configured: true, rows: [], scope: "client" });
  const res = await callAnalytics({ from: sp.get("from") || undefined, to: sp.get("to") || undefined });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, rows: [] }, { status: res.status });
  const team = dialerTeamName();
  const seat = scope.scope === "seat" ? scope.seatEmail.toLowerCase() : "";
  const rows = res.data.filter((r) => !seat || String(r.user || "").toLowerCase() === seat);
  return NextResponse.json({
    configured: true,
    scope: scope.scope,
    rows: rows.map((r) => ({ ...r, team })),
  });
}
