import type { NextRequest } from "next/server";
import { registerClient } from "@/lib/mcp/oauth";
import { json, oauthFailure, preflight } from "@/lib/mcp/oauth-http";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    return json(await registerClient((await req.json().catch(() => ({}))) as Record<string, unknown>), 201);
  } catch (e) { return oauthFailure(e); }
}
export const OPTIONS = preflight;
