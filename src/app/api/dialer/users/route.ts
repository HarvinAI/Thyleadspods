import { NextResponse } from "next/server";
import { listUsers, dialerConfigured } from "@/lib/dialer";
import { teamsByEmail } from "@/lib/dialer-teams";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET() {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, users: [] });
  const res = await listUsers();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, users: [] }, { status: res.status });
  const teams = await teamsByEmail(res.data.map((u) => u.email)).catch((): Record<string, string> => ({}));
  return NextResponse.json({
    configured: true,
    users: res.data.map((u) => ({ ...u, team: teams[(u.email || "").toLowerCase()] || "" })),
  });
}
