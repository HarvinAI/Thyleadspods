import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import { numberKey } from "@/lib/dialer-contacts";
import { CALL_OUTCOMES, NOT_INTERESTED_REASONS } from "@/lib/enterprise/sdr-demo-dialer";
import { invalidateCached } from "@/lib/server-cache";
import { sdrDialerContext } from "../shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await sdrDialerContext(String(body.actor || ""));
  if (ctx instanceof NextResponse) return ctx;
  const { me } = ctx;

  const number = numberKey(String(body.number || ""));
  if (number.length < 8) return NextResponse.json({ error: "Pick a call or contact first." }, { status: 400 });

  const outcome = String(body.outcome || "").trim();
  if (outcome && !(CALL_OUTCOMES as readonly string[]).includes(outcome)) return NextResponse.json({ error: "Unknown outcome" }, { status: 400 });
  const reason = String(body.reason || "").trim();
  if (outcome === "Not Interested" && !(NOT_INTERESTED_REASONS as readonly string[]).includes(reason)) {
    return NextResponse.json({ error: "Pick a reason for Not Interested." }, { status: 400 });
  }
  const reasonOther = String(body.reasonOther || "").trim().slice(0, 200);
  const callNotes = String(body.callNotes || "").trim().slice(0, 4000);
  const nextStep = String(body.nextStep || "").trim().slice(0, 1000);
  const dueRaw = Date.parse(String(body.nextStepAt || ""));
  const nextStepAt = Number.isFinite(dueRaw) ? new Date(dueRaw) : null;
  if (!outcome && !callNotes && !nextStep) return NextResponse.json({ error: "Nothing to save yet." }, { status: 400 });

  const stamped = Date.parse(String(body.at || ""));
  const at = Number.isFinite(stamped) && stamped <= Date.now() ? new Date(stamped) : new Date();
  const callId = String(body.callId || "").trim();

  const notes = [
    outcome ? `Outcome: ${outcome}${reason ? ` (${reason === "Other" && reasonOther ? reasonOther : reason})` : ""}` : "",
    callNotes,
    nextStep ? `Next step: ${nextStep}${nextStepAt ? ` (by ${nextStepAt.toISOString().slice(0, 10)})` : ""}` : "",
  ].filter(Boolean).join("\n");

  const doc = {
    number,
    callId,
    contactName: String(body.contactName || "").trim().slice(0, 200),
    client: String(body.client || "").trim().slice(0, 200),
    memberEmail: me.email,
    memberName: me.name,
    rating: 0,
    notes,
    outcome,
    reason: reason === "Other" && reasonOther ? "Other" : reason,
    reasonOther,
    callNotes,
    nextStep,
    nextStepAt,
    source: "sdr-dialer",
    recordedBy: me.actor,
    at,
    updatedAt: new Date(),
  };

  await connectDB();
  const col = DialerCallFeedback.collection;
  const existing = callId
    ? await col.findOne({ memberEmail: me.email, callId })
    : await col.findOne({ memberEmail: me.email, number, source: "sdr-dialer", at: { $gte: new Date(at.getTime() - 10 * 60_000), $lte: new Date(at.getTime() + 10 * 60_000) } });
  if (existing) {
    await col.updateOne({ _id: existing._id }, { $set: doc });
  } else {
    await col.insertOne({ ...doc, createdAt: new Date() });
  }
  invalidateCached(`sdr-dialer:queue:${me.email}`);
  return NextResponse.json({ ok: true, updated: !!existing });
}
