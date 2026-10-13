import { NextRequest, NextResponse } from "next/server";
import { aeIdentity } from "@/lib/enterprise/ae-scope";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await aeIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  return NextResponse.json(me);
}
