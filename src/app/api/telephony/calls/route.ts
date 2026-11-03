import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { TelephonyCall, type CallDoc } from "@/lib/models/telephony";
import { asScope, telephonyActor, tenantMembers } from "@/lib/telephony/tenant";
import { callView, OUTCOMES, placeCall } from "@/lib/telephony/service";
import { publicBase } from "@/lib/thyleads/twilio";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PAGE = 50;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = await telephonyActor(sp.get("actor") || "", asScope(sp.get("scope")));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const q: Record<string, unknown> = { tenant: actor.tenant };
  const who = (sp.get("who") || "").toLowerCase().trim();
  if (!actor.admin) q.actorEmail = actor.email;
  else if (who === "me") q.actorEmail = actor.email;
  else if (who) q.actorEmail = who;
  const status = sp.get("status") || "";
  if (status === "answered") q.talkSeconds = { $gt: 0 };
  else if (status === "missed") { q.final = true; q.talkSeconds = { $lte: 0 }; }
  else if (status === "live") q.final = false;
  const country = (sp.get("country") || "").toUpperCase();
  if (country) q.toCountry = country;
  const direction = sp.get("direction") || "";
  if (direction === "inbound" || direction === "outbound") q.direction = direction;
  const days = Math.min(365, Math.max(1, Number(sp.get("days")) || 30));
  q.createdAt = { $gte: new Date(Date.now() - days * 24 * 3600_000) };
  const text = (sp.get("q") || "").trim();
  if (text) {
    const re = new RegExp(escapeRe(text), "i");
    q.$or = [{ to: re }, { contactName: re }, { company: re }, { notes: re }];
  }
  const page = Math.max(0, Number(sp.get("page")) || 0);
  const [rows, total, agg, members] = await Promise.all([
    TelephonyCall.find(q).sort({ createdAt: -1 }).skip(page * PAGE).limit(PAGE).lean<CallDoc[]>(),
    TelephonyCall.countDocuments(q),
    TelephonyCall.aggregate([
      { $match: q },
      { $group: {
        _id: "$actorEmail", calls: { $sum: 1 },
        answered: { $sum: { $cond: [{ $gt: ["$talkSeconds", 0] }, 1, 0] } },
        talk: { $sum: "$talkSeconds" }, cost: { $sum: { $ifNull: ["$price", 0] } },
      } },
    ]),
    tenantMembers(actor),
  ]);
  const names = new Map(members.map((m) => [m.email, m.name]));
  const byAgent = (agg as Array<{ _id: string; calls: number; answered: number; talk: number; cost: number }>).map((r) => ({
    email: r._id || "", name: names.get(r._id) || (r._id ? r._id : "Unassigned"), calls: r.calls, answered: r.answered, talkSeconds: r.talk, cost: Math.round(r.cost * 100) / 100,
  })).sort((a, b) => b.calls - a.calls);
  const totals = byAgent.reduce((t, r) => ({ calls: t.calls + r.calls, answered: t.answered + r.answered, talkSeconds: t.talkSeconds + r.talkSeconds, cost: Math.round((t.cost + r.cost) * 100) / 100 }), { calls: 0, answered: 0, talkSeconds: 0, cost: 0 });
  return NextResponse.json({ calls: rows.map((c) => callView(c, names)), total, page, pageSize: PAGE, totals, byAgent: actor.admin ? byAgent : [] });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = await telephonyActor(String(body.actor || ""), asScope(body.scope));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const r = await placeCall(actor, publicBase(req), {
    to: String(body.to || ""), contactName: String(body.contactName || ""), company: String(body.company || ""),
    leadRef: String(body.leadRef || ""), callerId: String(body.callerId || ""),
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ call: callView(r.call, new Map([[actor.email, actor.name]])) });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = await telephonyActor(String(body.actor || ""), asScope(body.scope));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = String(body.id || "");
  if (!/^[a-f0-9]{24}$/.test(id)) return NextResponse.json({ error: "Unknown call." }, { status: 400 });
  await connectDB();
  const set: Record<string, unknown> = {};
  if (body.notes !== undefined) set.notes = String(body.notes || "").slice(0, 4000);
  if (body.outcome !== undefined) {
    const o = String(body.outcome || "");
    if (o && !OUTCOMES.includes(o)) return NextResponse.json({ error: "Pick an outcome from the list." }, { status: 400 });
    set.outcome = o;
  }
  if (body.contactName !== undefined) set.contactName = String(body.contactName || "").slice(0, 120);
  const filter: Record<string, unknown> = { _id: id, tenant: actor.tenant };
  if (!actor.admin) filter.actorEmail = actor.email;
  const r = await TelephonyCall.updateOne(filter, { $set: set });
  if (!r.matchedCount) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const c = await TelephonyCall.findById(id).lean<CallDoc>();
  return NextResponse.json({ call: callView(c!, new Map([[actor.email, actor.name]])) });
}
