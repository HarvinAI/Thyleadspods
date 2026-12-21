import type { NextRequest } from "next/server";
import { exchangeToken } from "@/lib/mcp/oauth";
import { formOf, json, oauthFailure, preflight } from "@/lib/mcp/oauth-http";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try { return json(await exchangeToken(req, await formOf(req))); } catch (e) { return oauthFailure(e); }
}
export const OPTIONS = preflight;
