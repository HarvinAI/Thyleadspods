import { NextRequest, NextResponse } from "next/server";
import { callAnalytics, dialerTeamName, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { ownAccountTokenFor, ownAccountMembers } from "@/lib/dialer-oauth";
import { isDemoEnterpriseActor, demoDialerAnalytics } from "@/lib/enterprise/demo-linkedin";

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
  const range = { from: sp.get("from") || undefined, to: sp.get("to") || undefined };
  const seat = scope.scope === "seat" ? scope.seatEmail.toLowerCase() : "";
  const ownToken = seat ? await ownAccountTokenFor(seat).catch(() => "") : "";
  const res = await callAnalytics({ ...range, token: ownToken || undefined });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, rows: [] }, { status: res.status });
  const team = dialerTeamName();
  let all = res.data;
  if (!seat) {
    const members = await ownAccountMembers().catch(() => []);
    const extra = await Promise.all(members.map((m) => callAnalytics({ ...range, token: m.token }).catch(() => null)));
    const have = new Set(all.map((r) => String(r.user || "").toLowerCase()));
    for (const r of extra) if (r?.ok) all = all.concat(r.data.filter((x) => !have.has(String(x.user || "").toLowerCase())));
  }
  const rows = all.filter((r) => !seat || String(r.user || "").toLowerCase() === seat);
  return NextResponse.json({
    configured: true,
    scope: scope.scope,
    rows: rows.map((r) => ({ ...r, team })),
  });
}
