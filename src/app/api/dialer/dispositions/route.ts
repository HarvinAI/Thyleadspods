import { NextResponse } from "next/server";
import { listDispositions, dialerConfigured } from "@/lib/dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET() {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, call_reason: [], call_outcome: [], call_tag: [] });
  const res = await listDispositions();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, call_reason: [], call_outcome: [], call_tag: [] }, { status: res.status });
  return NextResponse.json({ configured: true, ...res.data });
}
