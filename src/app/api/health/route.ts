import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  try {
    await connectDB();
    return NextResponse.json({ ok: true, db: "up", ms: Date.now() - startedAt, ts: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ ok: false, db: "down", error: e instanceof Error ? e.message : "db error" }, { status: 503 });
  }
}
