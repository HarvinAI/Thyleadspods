import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { TelephonyCall } from "@/lib/models/telephony";
import { asScope, telephonyActor } from "@/lib/telephony/tenant";
import { accountOf, credsOf } from "@/lib/telephony/service";
import { fetchRecording } from "@/lib/telephony/exotel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = await telephonyActor(sp.get("actor") || "", asScope(sp.get("scope")));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = sp.get("id") || "";
  if (!/^[a-f0-9]{24}$/.test(id)) return NextResponse.json({ error: "Unknown call." }, { status: 400 });
  await connectDB();
  const filter: Record<string, unknown> = { _id: id, tenant: actor.tenant };
  if (!actor.admin) filter.actorEmail = actor.email;
  const c = await TelephonyCall.findOne(filter).select("recordingUrl").lean<{ recordingUrl?: string } | null>();
  if (!c?.recordingUrl) return NextResponse.json({ error: "No recording for this call." }, { status: 404 });
  const a = await accountOf(actor.tenant);
  if (!a || a.status === "disconnected") return NextResponse.json({ error: "The calling account is disconnected." }, { status: 400 });
  const res = await fetchRecording(credsOf(a), c.recordingUrl);
  if (!res?.body) return NextResponse.json({ error: "The recording isn't available yet." }, { status: 502 });
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": res.headers.get("content-type") || "audio/mpeg",
      ...(res.headers.get("content-length") ? { "Content-Length": res.headers.get("content-length")! } : {}),
      "Cache-Control": "private, max-age=600",
      ...(sp.get("download") === "1" ? { "Content-Disposition": `attachment; filename="call-${id}.mp3"` } : {}),
    },
  });
}
