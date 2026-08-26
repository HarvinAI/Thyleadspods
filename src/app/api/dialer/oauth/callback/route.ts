import { NextRequest, NextResponse } from "next/server";
import { exchangeCode, publicOrigin } from "@/lib/dialer-oauth";
import { connectDB } from "@/lib/mongodb";
import DialerOauthAttempt from "@/lib/models/dialer-oauth-attempt";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

/**
 * Where the calling platform sends the user back after they accept.
 *
 * Arrives as ?code=…&email=…&state=…, and a decline arrives with an empty code. Either
 * way the user ends up back on the Dialer with a plain message — an OAuth callback is a
 * page a human is looking at, not an API response for them to read.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const code = (sp.get("code") || "").trim();
  const email = (sp.get("email") || "").trim();
  const stateRaw = sp.get("state") || "";

  let actor = "";
  try {
    const parsed = JSON.parse(Buffer.from(stateRaw, "base64url").toString()) as { actor?: string };
    actor = String(parsed.actor || "");
  } catch { /* an unreadable state simply means we cannot attribute it */ }

  const back = async (status: string, why = "") => {
    // Recorded before redirecting, so "did the platform send them back at all" is a
    // question with an answer on this side.
    try {
      await connectDB();
      await DialerOauthAttempt.create({ actor, email, status, why: why.slice(0, 300), hadCode: !!code, at: new Date() });
    } catch { /* a lost breadcrumb must never break the redirect */ }
    return NextResponse.redirect(`${publicOrigin(req)}/dialer?calling=${status}${why ? `&why=${encodeURIComponent(why.slice(0, 160))}` : ""}`);
  };

  if (!code) return await back("declined");
  if (!email) return await back("noemail");

  const res = await exchangeCode(code, email, actor);
  return await back(res.ok ? "connected" : "failed", res.ok ? "" : (res.error || ""));
}
