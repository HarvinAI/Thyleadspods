import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { TelephonyCall, type CallDoc } from "@/lib/models/telephony";
import { asScope, telephonyActor } from "@/lib/telephony/tenant";
import { callView, refreshCall } from "@/lib/telephony/service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sp = req.nextUrl.searchParams;
  const actor = await telephonyActor(sp.get("actor") || "", asScope(sp.get("scope")));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!/^[a-f0-9]{24}$/.test(id)) return NextResponse.json({ error: "Unknown call." }, { status: 400 });
  await connectDB();
  const filter: Record<string, unknown> = { _id: id, tenant: actor.tenant };
  if (!actor.admin) filter.actorEmail = actor.email;
  let c = await TelephonyCall.findOne(filter).lean<CallDoc & { checkedAt?: Date | null } | null>();
  if (!c) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const stale = !c.checkedAt || Date.now() - new Date(c.checkedAt).getTime() > 4000;
  if (!c.final && c.callSid && stale) {
    await refreshCall(actor.tenant, c.callSid);
    c = await TelephonyCall.findOne(filter).lean<CallDoc & { checkedAt?: Date | null } | null>();
  }
  return NextResponse.json({ call: callView(c!, new Map([[actor.email, actor.name]])) });
}
