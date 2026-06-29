import { NextResponse } from "next/server";
import { heyreachConfigured, checkHeyreachKey } from "@/lib/heyreach";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

export async function GET() {
  const configured = heyreachConfigured();
  if (!configured) return NextResponse.json({ configured: false, connected: false });
  const connected = await wrap("heyreach-status", 30_000, () => checkHeyreachKey());
  return NextResponse.json({ configured, connected });
}
