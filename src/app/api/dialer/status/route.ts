import { NextRequest, NextResponse } from "next/server";
import { dialerConfigured, listUsers } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { isDemoClientName } from "@/lib/thyleads/demo-data";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (isDemoClientName(req.nextUrl.searchParams.get("client"))) {
    return NextResponse.json({ configured: true });
  }
  const configured = dialerConfigured();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!configured || !actor) return NextResponse.json({ configured });

  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok || scope.scope !== "seat") return NextResponse.json({ configured });

  const seat = scope.seatEmail.toLowerCase();
  if (seat === actor.toLowerCase().trim()) return NextResponse.json({ configured });

  const users = await listUsers();
  const match = users.ok ? users.data.find((u) => (u.email || "").toLowerCase() === seat) : null;
  const name = match ? `${match.first_name || ""} ${match.last_name || ""}`.trim() : "";

  return NextResponse.json({
    configured,
    viewing: { seat, name: name || seat.split("@")[0], canCall: !!scope.seatCanCall },
  });
}
