import type { NextRequest } from "next/server";
import { revokeToken } from "@/lib/mcp/oauth";
import { formOf, json, oauthFailure, preflight } from "@/lib/mcp/oauth-http";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try { await revokeToken(req, await formOf(req)); return json({}); } catch (e) { return oauthFailure(e); }
}
export const OPTIONS = preflight;
