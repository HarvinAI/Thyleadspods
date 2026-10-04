import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import DialerCallState from "@/lib/models/dialer-call-state";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const number = (req.nextUrl.searchParams.get("number") || "").trim();
  const since = Number(req.nextUrl.searchParams.get("since")) || 0;
  if (!number) return NextResponse.json({ error: "number required" }, { status: 400 });

  await connectDB();
  const row = await DialerCallState.findOne({
    number,
    ...(since ? { updatedAt: { $gte: new Date(since - 120_000) } } : {}),
  })
    .sort({ updatedAt: -1 })
    .lean<{ callId: string; status?: string; answered?: boolean; completed?: boolean; answerTime?: Date | null; endTime?: Date | null; durationSeconds?: number } | null>();

  if (!row) return NextResponse.json({ state: null });
  return NextResponse.json({
    state: {
      callId: row.callId,
      status: row.status || "",
      answered: !!row.answered,
      completed: !!row.completed,
      answerTime: row.answerTime ? new Date(row.answerTime).toISOString() : null,
      endTime: row.endTime ? new Date(row.endTime).toISOString() : null,
      durationSeconds: Number(row.durationSeconds) || 0,
    },
  });
}
