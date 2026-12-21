import { NextResponse, type NextRequest } from "next/server";
import { originOf, startAuthorization, OAuthError } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

function page(title: string, body: string, status = 400) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] || c);
  return new NextResponse(`<!doctype html><meta charset="utf-8"><title>Harvin</title><div style="font-family:system-ui,sans-serif;max-width:420px;margin:15vh auto;text-align:center;color:#1d1b24"><h1 style="font-size:18px">${esc(title)}</h1><p style="font-size:14px;color:#64748b">${esc(body)}</p></div>`, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function GET(req: NextRequest) {
  try {
    const { redirect } = await startAuthorization(req.nextUrl.searchParams, originOf(req));
    return NextResponse.redirect(redirect, 302);
  } catch (e) {
    return page("Couldn't start the connection", e instanceof OAuthError ? e.message : "Something went wrong. Try connecting again from your AI assistant.");
  }
}
