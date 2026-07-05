import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getRedis, isCluster } from "@/lib/redis";

export const dynamic = "force-dynamic";

async function probeRedis(): Promise<{ redis: string; cluster: boolean; redisMs: number; redisErr?: string }> {
  const r = getRedis();
  if (!r) return { redis: "off", cluster: false, redisMs: 0 };
  const t = Date.now();
  try {
    const pong = await Promise.race([
      r.ping(),
      new Promise<string>((_, rej) => setTimeout(() => rej(new Error("ping timeout")), 1500)),
    ]);
    return { redis: pong === "PONG" ? "up" : "unexpected", cluster: isCluster(), redisMs: Date.now() - t };
  } catch (e) {
    return { redis: "down", cluster: isCluster(), redisMs: Date.now() - t, redisErr: e instanceof Error ? e.message : "err" };
  }
}

export async function GET() {
  const startedAt = Date.now();
  try {
    await connectDB();
    const redis = await probeRedis();
    return NextResponse.json({ ok: true, db: "up", ...redis, ms: Date.now() - startedAt, ts: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ ok: false, db: "down", error: e instanceof Error ? e.message : "db error" }, { status: 503 });
  }
}
