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

  // Somebody looking at a colleague's seat is a viewer unless they were given the seat to
  // call from as well. Without this check they could dial from a number that is not
  // theirs on the strength of being allowed to read it.
  const scope = await resolveDialerScope(actor, "");
  // Placing a call spends money on the agency's account, so an unknown or absent caller is
  // refused outright. This route used to resolve a seat and dial without ever asking who
  // was asking, which made it a way for anyone to make calls on the account.
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  // A client login watches its own calls; it does not get to make them.
  if (scope.scope === "client") {
    return NextResponse.json({ error: "Calling isn't available on a client login." }, { status: 403 });
  }

  const shared = scope.scope === "seat" && scope.seatEmail !== actor ? scope.seatEmail : "";
  if (shared && !scope.seatCanCall) {
    return NextResponse.json({ error: "You're viewing someone else's calls. Calling from their number isn't allowed." }, { status: 403 });
  }

  let from = "";
  const users = await listUsers();
  // A shared seat is the seat itself — that is the whole point of it, and it is what the
  // number the far end sees belongs to.
  if (shared) {
    from = users.ok ? (users.data.find((u) => (u.email || "").toLowerCase() === shared && u.is_active)?.email || "") : "";
  } else if (users.ok && actor) {
    from = users.data.find((u) => (u.email || "").toLowerCase() === actor && u.is_active)?.email || "";
  }
  if (!from) from = await defaultDialerUser();
  if (!from) return NextResponse.json({ error: "No calling user is set up on the account." }, { status: 400 });

  // Out on the line they were given, not the seat's default — the point of sharing a
  // line is that the far end sees it whoever placed the call.
  // A seat's pinned line, or an admin's chosen one — both mean "call out on this".
  // (A client login was already refused above.)
  const line = scope.number || "";
  let res = await placeCall({
    userEmail: from,
    number,
    name: name || undefined,
    virtualNumber: line || undefined,
  });
  // The platform documents the field but not the format it wants, and there is no way to
  // find out that does not involve ringing somebody. If it turns out to object to the
  // line, place the call without it rather than hand the people this feature exists for a
  // button that does nothing — the seat's default line is a worse caller ID, not a
  // failure.
  if (!res.ok && line && /virtual[_\s-]?number/i.test(res.error || "")) {
    res = await placeCall({ userEmail: from, number, name: name || undefined });
  }
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  // Attributed to whoever actually pressed dial, never to the seat. On a shared seat the
  // platform will report the owner's email for every call on it, which is exactly the
  // confusion the Member column exists to clear up.
  if (actor) void attribute({ number, actor });
  return NextResponse.json({ ok: true, from, number, shared: !!shared });
}
