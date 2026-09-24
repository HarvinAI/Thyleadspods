import { NextRequest, NextResponse } from "next/server";
import { exchangeCode, publicOrigin } from "@/lib/dialer-oauth";
import { connectDB } from "@/lib/mongodb";
import DialerOauthAttempt from "@/lib/models/dialer-oauth-attempt";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const code = (sp.get("code") || "").trim();
  const email = (sp.get("email") || "").trim();
  const stateRaw = sp.get("state") || "";

  let actor = "";
  try {
    const parsed = JSON.parse(Buffer.from(stateRaw, "base64url").toString()) as { actor?: string };
    actor = String(parsed.actor || "");
  } catch {  }

  const back = async (status: string, why = "") => {
    try {
      await connectDB();
      await DialerOauthAttempt.create({ actor, email, status, why: why.slice(0, 300), hadCode: !!code, at: new Date() });
    } catch {  }
    return NextResponse.redirect(`${publicOrigin(req)}/dialer?calling=${status}${why ? `&why=${encodeURIComponent(why.slice(0, 160))}` : ""}`);
  };

  if (!code) return await back("declined");
  if (!email) return await back("noemail");

  const res = await exchangeCode(code, email, actor);
  return await back(res.ok ? "connected" : "failed", res.ok ? "" : (res.error || ""));
}
