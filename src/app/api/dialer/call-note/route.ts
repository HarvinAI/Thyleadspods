import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { numberKey } from "@/lib/dialer-contacts";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const limit = Math.min(100, Math.max(1, Number(sp.get("limit")) || 20));
  const q: Record<string, unknown> = {};
  if (scope.scope !== "all") q.memberEmail = actor;
  const who = (sp.get("member") || "").toLowerCase().trim();
  if (who && scope.scope === "all") q.memberEmail = who;

  await connectDB();
  const rows = await DialerCallFeedback.find(q)
    .sort({ at: -1 })
    .limit(limit)
    .lean<Array<{ _id: unknown; number: string; contactName?: string; memberEmail: string; memberName?: string; rating?: number; notes?: string; client?: string; at?: Date }>>()
    .catch(() => []);

  return NextResponse.json({
    scope: scope.scope,
    notes: rows.map((r) => ({
      id: String(r._id),
      number: r.number,
      contactName: r.contactName || "",
      memberEmail: r.memberEmail,
      memberName: r.memberName || r.memberEmail.split("@")[0],
      rating: r.rating || 0,
      notes: r.notes || "",
      client: r.client || "",
      at: r.at ? new Date(r.at).toISOString() : null,
    })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ error: "Not a calling line." }, { status: 403 });

  const number = numberKey(String(body.number || ""));
  if (!number) return NextResponse.json({ error: "number required" }, { status: 400 });

  const rating = Math.max(0, Math.min(5, Number(body.rating) || 0));
  const notes = String(body.notes || "").trim().slice(0, 2000);
  const client = String(body.client || "").trim();
  if (!rating && !notes && !client) return NextResponse.json({ ok: true, skipped: true });

  const stamped = Date.parse(String(body.at || ""));
  const at = Number.isFinite(stamped) && stamped <= Date.now() ? new Date(stamped) : new Date();

  await connectDB();
  const u = await UserModel.findOne({ email: actor }).select("name").lean<{ name?: string } | null>();
  if (body.replace) {
    await DialerCallFeedback.deleteMany({ number, memberEmail: actor, at: { $gte: new Date(at.getTime() - 60_000), $lte: new Date(at.getTime() + 60 * 60_000) } }).catch(() => undefined);
  }
  await DialerCallFeedback.create({
    number,
    callId: String(body.callId || ""),
    contactName: String(body.contactName || "").trim(),
    client: String(body.client || "").trim(),
    memberEmail: actor,
    memberName: u?.name || actor.split("@")[0],
    rating,
    notes,
    at,
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const id = (sp.get("id") || "").trim();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await connectDB();
  const q: Record<string, unknown> = { _id: id };
  if (scope.scope !== "all") q.memberEmail = actor;
  const res = await DialerCallFeedback.deleteOne(q).catch(() => null);
  if (!res?.deletedCount) return NextResponse.json({ error: "Not yours to remove." }, { status: 403 });
  return NextResponse.json({ ok: true });
}
