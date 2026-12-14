import { NextRequest, NextResponse } from "next/server";
import { subtrackGuard } from "@/lib/subtrack/access";
import { runReminders } from "@/lib/subtrack/reminders";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const denied = await subtrackGuard(body.actor);
  if (denied) return denied;
  return NextResponse.json(await runReminders(true));
}
