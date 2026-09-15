import { NextRequest, NextResponse } from "next/server";
import { dialerConfigured, listUsers } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { isDemoClientName } from "@/lib/demo-data";

export const dynamic = "force-dynamic";

/**
 * Whether calling is wired up at all — lets the tab show a setup state instead of errors.
 *
 * Also reports whether the person asking is looking at somebody else's seat. They can be
 * given a view of a colleague's calls, and the page needs to say whose they are and stop
 * offering to dial from a number that is not theirs.
 */
export async function GET(req: NextRequest) {
  // The demo client has a dialer in the demo and no seat in reality; without this the
  // whole tab renders its "not set up" state instead of the call log.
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

  // Only look the name up once we know there is somebody to name.
  const users = await listUsers();
  const match = users.ok ? users.data.find((u) => (u.email || "").toLowerCase() === seat) : null;
  const name = match ? `${match.first_name || ""} ${match.last_name || ""}`.trim() : "";

  return NextResponse.json({
    configured,
    viewing: { seat, name: name || seat.split("@")[0], canCall: !!scope.seatCanCall },
  });
}
