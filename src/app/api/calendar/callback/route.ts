import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getOAuth2Client, appOrigin } from "@/lib/google-calendar";
import { accountEmailFromIdToken, readState, saveConnection } from "@/lib/enterprise/ae-calendar";
import { SUPPORT_STATE_PREFIX, saveSupportCalendar } from "@/lib/support/calendar";

function originFromReq(req: NextRequest): string {
  const envOrigin = appOrigin();
  if (envOrigin && !envOrigin.startsWith("http://localhost")) return envOrigin;
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (host && !host.startsWith("localhost:8080")) return `${proto}://${host}`;
  return envOrigin;
}

function backTo(req: NextRequest, path: string): URL {
  return new URL(path, originFromReq(req));
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const userId = req.nextUrl.searchParams.get("state");
  const signed = readState(userId || "");
  if (signed && signed.email.startsWith(SUPPORT_STATE_PREFIX)) {
    const ret = signed.ret || "/support";
    const sep = ret.includes("?") ? "&" : "?";
    if (!code) return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=denied`));
    try {
      const { tokens } = await getOAuth2Client().getToken(code);
      if (!tokens.refresh_token) return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=no_refresh`));
      const account = await accountEmailFromIdToken(tokens.id_token);
      await connectDB();
      await saveSupportCalendar(tokens.refresh_token, account || signed.email.slice(SUPPORT_STATE_PREFIX.length));
      return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=connected`));
    } catch {
      return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=failed`));
    }
  }
  if (signed) {
    const ret = signed.ret || "/ae";
    const sep = ret.includes("?") ? "&" : "?";
    if (!code) return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=denied`));
    try {
      const { tokens } = await getOAuth2Client().getToken(code);
      if (!tokens.refresh_token) return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=no_refresh`));
      const account = await accountEmailFromIdToken(tokens.id_token);
      await saveConnection(signed.email, tokens.refresh_token, account || signed.email);
      return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=connected`));
    } catch {
      return NextResponse.redirect(backTo(req, `${ret}${sep}calendar=failed`));
    }
  }

  return NextResponse.redirect(backTo(req, "/attendance?error=auth_failed"));
}
