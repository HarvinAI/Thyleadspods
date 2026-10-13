import { NextRequest, NextResponse } from "next/server";
import { placeCall, dialerConfigured, listUsers } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";
import { attribute } from "@/lib/dialer-owners";
import { sdrDialerContext } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await sdrDialerContext(String(body.actor || ""));
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.demo) return NextResponse.json({ error: "Sample workspace: calls are not placed." }, { status: 400 });
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  if (!ctx.seat.canCall) return NextResponse.json({ error: ctx.me.viaImpersonation ? "You are viewing as this SDR. Calls can't be placed from their line." : "You can view this line but not call from it." }, { status: 403 });

  const number = toE164(String(body.number || ""));
  if (number.replace(/\D/g, "").length < 10) return NextResponse.json({ error: "Enter a valid phone number." }, { status: 400 });

  const users = await listUsers();
  const from = users.ok ? users.data.find((u) => (u.email || "").toLowerCase() === ctx.seat.seat && u.is_active)?.email || "" : "";
  if (!from) return NextResponse.json({ error: "Your calling seat is not set up yet. Ask your admin to add you as a Dialer user." }, { status: 400 });

  const name = String(body.name || "").trim();
  let res = await placeCall({ userEmail: from, number, name: name || undefined, virtualNumber: ctx.seat.number || undefined });
  if (!res.ok && ctx.seat.number && /virtual[_\s-]?number/i.test(res.error || "")) {
    res = await placeCall({ userEmail: from, number, name: name || undefined });
  }
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  void attribute({ number, actor: ctx.me.email });
  return NextResponse.json({ ok: true, from, number });
}
