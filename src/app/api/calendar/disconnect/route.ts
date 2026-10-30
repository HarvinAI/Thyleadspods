import { NextRequest, NextResponse } from "next/server";
import { disconnect } from "@/lib/enterprise/ae-calendar";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { actor?: string };
  const actor = String(body.actor || "").trim().toLowerCase();
  if (!actor || !actor.includes("@")) {
    return NextResponse.json({ error: "actor required" }, { status: 400 });
  }
  await disconnect(actor);
  return NextResponse.json({ ok: true });
}
