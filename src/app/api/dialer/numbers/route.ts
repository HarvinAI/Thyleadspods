import { NextResponse } from "next/server";
import { listNumbers, dialerConfigured } from "@/lib/dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET() {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, numbers: [] });
  const res = await listNumbers();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, numbers: [] }, { status: res.status });
  return NextResponse.json({ configured: true, numbers: res.data });
}
