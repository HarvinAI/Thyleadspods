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
  if (!identity) return NextResponse.json({ configured: true, connected: false });

  const t = await accessTokenFor(identity.email);
  if (!t?.token) return NextResponse.json({ configured: true, connected: false, email: identity.email });

  return NextResponse.json({
    configured: true,
    connected: true,
    email: t.email,
    token: t.token,
    connectedAt: identity.connectedAt,
  });
}
