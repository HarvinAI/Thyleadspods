import { NextRequest, NextResponse } from "next/server";
import { accessTokenFor, identityFor, oauthConfigured } from "@/lib/dialer-oauth";

export const dynamic = "force-dynamic";

/**
 * A short-lived softphone token for the person asking.
 *
 * Handed to the browser because that is where the softphone runs — it registers as this
 * user and carries their audio. Refresh tokens never leave the server; only the access
 * token does, and only for whoever it belongs to.
 */
export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!oauthConfigured()) return NextResponse.json({ configured: false, connected: false });
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 400 });

  const identity = await identityFor(actor);
  // Nothing linked. Distinguished from an error so the badge can invite them to connect
  // rather than accuse the audio of being broken.
  if (!identity) return NextResponse.json({ configured: true, connected: false });

  const t = await accessTokenFor(identity.email);
  // Linked, but the authorisation no longer works. Said plainly so the badge can ask for a
  // reconnect rather than offering a retry that cannot succeed.
  if (!t?.token) {
    return NextResponse.json({ configured: true, connected: false, needsReconnect: true, email: identity.email });
  }

  return NextResponse.json({
    configured: true,
    connected: true,
    email: t.email,
    token: t.token,
    connectedAt: identity.connectedAt,
    // Set when this browser is registering as somebody else's seat, which only one
    // browser at a time can do. The badge says so, instead of reporting a bare failure
    // when the other person got there first.
    shared: identity.shared || "",
  });
}
