import type { NextRequest } from "next/server";
import { originOf, protectedResourceMetadata } from "@/lib/mcp/oauth";
import { json, preflight } from "@/lib/mcp/oauth-http";

export const dynamic = "force-dynamic";
export const GET = (req: NextRequest) => json(protectedResourceMetadata(originOf(req)));
export const OPTIONS = preflight;
