import type { NextRequest } from "next/server";
import { authServerMetadata, originOf } from "@/lib/mcp/oauth";
import { json, preflight } from "@/lib/mcp/oauth-http";

export const dynamic = "force-dynamic";
export const GET = (req: NextRequest) => json(authServerMetadata(originOf(req)));
export const OPTIONS = preflight;
