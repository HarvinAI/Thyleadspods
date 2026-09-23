import { NextRequest, NextResponse } from "next/server";
import { drainJobs } from "@/lib/execution";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Lets an operator (or a test) push the queue forward without waiting for the worker tick.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const processed = await drainJobs(Number(body.max) || 25);
  return NextResponse.json({ processed });
}
