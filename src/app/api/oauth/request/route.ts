import { NextResponse, type NextRequest } from "next/server";
import { denyRequest, requestInfo } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const info = await requestInfo(req.nextUrl.searchParams.get("id") || "");
  return info ? NextResponse.json(info) : NextResponse.json({ error: "This connection request expired. Start again from your AI assistant." }, { status: 404 });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { id?: string };
  const redirect = await denyRequest(String(body.id || ""));
  return redirect ? NextResponse.json({ redirect }) : NextResponse.json({ error: "This connection request expired." }, { status: 404 });
}
