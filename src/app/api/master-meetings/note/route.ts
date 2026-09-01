import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { tenantScope, detailScope } from "@/lib/meeting-scope";

export const maxDuration = 30;

/**
 * Write a note onto a meeting.
 *
 * The permission question is deliberately not a new one: you may write a note on a
 * meeting exactly when you may see it. Reusing `tenantScope` rather than inventing a
 * second rule means an AE cannot annotate a meeting outside their region, and cannot
 * discover one exists by trying — the update simply matches nothing, and a caller who
 * may not see the row gets the same answer as one asking about a row that is not there.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").trim().toLowerCase();
  const id = String(body.id || "").trim();
  const text = String(body.text || "").trim();

  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 401 });
  if (!id) return NextResponse.json({ error: "meeting id required" }, { status: 400 });
  if (!text) return NextResponse.json({ error: "Write something first" }, { status: 400 });
  if (text.length > 5000) return NextResponse.json({ error: "Note is too long" }, { status: 400 });

  await connectDB();
  const me = await UserModel.findOne({ email: actor }).select("name email").lean<{ name?: string; email?: string } | null>();
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const note = { by: actor, byName: me.name || actor.split("@")[0], text, at: new Date() };

  // A meeting lives in one of two places: ClientDetail (booked in the product, which is
  // where every enterprise meeting is) or MasterMeeting (imported from a sheet). The
  // caller knows an id, not a collection, so try the record's own home first and fall
  // back — each guarded by the scope that decides whether they may see it at all.
  const detailFilter = await detailScope(actor);
  if (detailFilter) {
    const r = await ClientDetail.updateOne(
      { $and: [{ id }, detailFilter] },
      { $push: { notes: note } },
    );
    if (r.matchedCount) {
      return NextResponse.json({ ok: true, note: { ...note, at: note.at.toISOString() } });
    }
  }

  const res = await MasterMeeting.updateOne(
    { $and: [{ id }, await tenantScope(actor)] },
    { $push: { notes: note } },
  );
  if (!res.matchedCount) {
    return NextResponse.json({ error: "That meeting isn't one of yours" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, note: { ...note, at: note.at.toISOString() } });
}
