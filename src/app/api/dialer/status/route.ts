import { NextResponse } from "next/server";
import { dialerConfigured } from "@/lib/dialer";

export const dynamic = "force-dynamic";

/** Whether calling is wired up at all — lets the tab show a setup state instead of errors. */
export async function GET() {
  return NextResponse.json({ configured: dialerConfigured() });
}
