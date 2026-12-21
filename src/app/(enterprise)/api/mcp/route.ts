import { NextRequest, NextResponse } from "next/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { actorForKey } from "@/lib/mcp/keys";
import { registerHarvinTools } from "@/lib/mcp/tools";
import { originOf, resourceMetadataUrl, SCOPE } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

const INSTRUCTIONS = "Harvin finds B2B companies and decision-makers, builds prospect lists, and reveals verified work emails and phone numbers. Start with harvin_whoami. Searching and previewing are free. Tools that spend the user's Harvin credits return an estimate first: show it to the user and only call again with confirm: true when they agree.";

function unauthorized(req: NextRequest) {
  const meta = resourceMetadataUrl(originOf(req));
  return NextResponse.json(
    { jsonrpc: "2.0", error: { code: -32001, message: "Missing or invalid Harvin API key. Connect with Harvin sign-in, or create a key in Harvin under Admin settings → API & MCP and send it as 'Authorization: Bearer hvn_…'." }, id: null },
    { status: 401, headers: { ...CORS, "WWW-Authenticate": `Bearer realm="harvin", resource_metadata="${meta}", scope="${SCOPE}"` } },
  );
}

async function handle(req: NextRequest) {
  const me = await actorForKey(req.headers.get("authorization"));
  if (!me) return unauthorized(req);
  const server = new McpServer({ name: "harvin", title: "Harvin", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  registerHarvinTools(server, { me, origin: req.nextUrl.origin });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  } finally {
    void server.close().catch(() => undefined);
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
