import { NextRequest, NextResponse } from "next/server";
import { placeCall, defaultDialerUser, dialerConfigured, listUsers } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";
import { attribute } from "@/lib/dialer-owners";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

/**
 * Place a single call from the dashboard.
 *
 * Two-legged: the platform rings the caller's own phone first, then bridges to the
 * number. So "call" here means "ring me, then them" — which is why the caller's identity
 * matters and is resolved rather than assumed.
 *
 * The acting user is matched to a calling user by email; if they do not have a calling
 * seat we fall back to the account's first active one, because the alternative is a dead
 * button for everyone who is not set up on the calling platform.
 */
export async function POST(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  // Normalised here too, not just in the browser: the network path validates the same way
  // and a ten-digit number is what anyone types.
  const number = toE164(String(body.number || ""));
  const actor = String(body.actor || "").trim().toLowerCase();
  const name = String(body.name || "").trim();
  if (!number) return NextResponse.json({ error: "A number is required" }, { status: 400 });

  // Somebody looking at a colleague's seat is a viewer, not a caller. Without this they
  // could dial from a number that is not theirs, and the call would be logged against the
  // person they were only supposed to be reading.
  const scope = await resolveDialerScope(actor, "");
  if (scope.ok && scope.scope === "seat" && scope.seatEmail !== actor) {
    return NextResponse.json({ error: "You're viewing someone else's calls. Calling from their number isn't allowed." }, { status: 403 });
  }

  let from = "";
  const users = await listUsers();
  if (users.ok && actor) {
    from = users.data.find((u) => (u.email || "").toLowerCase() === actor && u.is_active)?.email || "";
  }
  if (!from) from = await defaultDialerUser();
  if (!from) return NextResponse.json({ error: "No calling user is set up on the account." }, { status: 400 });

  const res = await placeCall({ userEmail: from, number, name: name || undefined });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  // Remember which of our people placed it — the platform only ever reports its one seat.
  if (actor) void attribute({ number, actor });
  return NextResponse.json({ ok: true, from, number });
}
