import { NextRequest, NextResponse } from "next/server";
import { authorizeUrl, oauthConfigured, publicOrigin } from "@/lib/dialer-oauth";

export const dynamic = "force-dynamic";

/** Send the user to the calling platform to authorise their softphone. */
export async function GET(req: NextRequest) {
  if (!oauthConfigured()) {
    return NextResponse.json({ error: "Browser calling is not configured on this server." }, { status: 503 });
  }
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 400 });

  // The redirect is built from the request's own origin, so stage authorises back to
  // stage and prod to prod without needing an app registered for each.
  const origin = publicOrigin(req);
  const redirectUri = `${origin}/api/dialer/oauth/callback`;
  // State carries who asked, so the callback knows whose identity to file the tokens
  // under without trusting anything the redirect hands back.
  const state = Buffer.from(JSON.stringify({ actor, o: origin })).toString("base64url");
  return NextResponse.redirect(authorizeUrl(redirectUri, state));
}
