import { NextResponse } from "next/server";
import { OAuthError } from "@/lib/mcp/oauth";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version",
};

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
export const preflight = () => new Response(null, { status: 204, headers: CORS });

export function oauthFailure(e: unknown) {
  if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, e.status);
  return json({ error: "server_error", error_description: "Something went wrong. Try again." }, 500);
}

export async function formOf(req: Request): Promise<URLSearchParams> {
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v ?? "")]));
  }
  return new URLSearchParams(await req.text().catch(() => ""));
}
