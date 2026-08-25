import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerCallClaim from "@/lib/models/dialer-call-claim";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { attribute } from "@/lib/dialer-owners";

export const dynamic = "force-dynamic";

/**
 * First to answer a shared line wins it.
 *
 * A claim is short-lived and keyed on the line plus the caller, which is all both
 * browsers can agree on while the phone is still ringing.
 */

/** How long a ringing call stays claimable. Longer than any ring, shorter than a callback. */
const RING_WINDOW_MS = 3 * 60_000;

function keyFor(numberId: string, from: string): string {
  const caller = String(from || "").replace(/\D/g, "").slice(-10) || "unknown";
  return `${numberId || "seat"}|${caller}`;
}

/** Who holds this ringing call, if anyone — polled by the browsers that are still ringing. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const scope = await resolveDialerScope(sp.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const numberId = sp.get("numberId") || (scope.scope === "seat" ? scope.numberId : "");
  const from = sp.get("from") || "";
  if (!from) return NextResponse.json({ error: "from required" }, { status: 400 });

  await connectDB();
  const row = await DialerCallClaim.findOne({ callKey: keyFor(numberId, from) })
    .lean<{ memberEmail?: string; memberName?: string; at?: Date } | null>()
    .catch(() => null);

  if (!row || Date.now() - new Date(row.at || 0).getTime() > RING_WINDOW_MS) {
    return NextResponse.json({ claimed: false });
  }
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  return NextResponse.json({
    claimed: true,
    mine: (row.memberEmail || "") === actor,
    by: { email: row.memberEmail || "", name: row.memberName || "" },
  });
}

/** Take the call, or be told who already has it. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ error: "Not a calling line." }, { status: 403 });

  const from = String(body.from || "");
  if (!from) return NextResponse.json({ error: "from required" }, { status: 400 });
  const numberId = String(body.numberId || (scope.scope === "seat" ? scope.numberId : ""));
  const callKey = keyFor(numberId, from);

  await connectDB();
  const u = await UserModel.findOne({ email: actor }).select("name").lean<{ name?: string } | null>();
  const memberName = u?.name || actor.split("@")[0];

  // A claim older than a ring is a release that never arrived; clearing it here means a
  // caller ringing back is not refused by a ghost.
  await DialerCallClaim.deleteOne({ callKey, at: { $lt: new Date(Date.now() - RING_WINDOW_MS) } }).catch(() => undefined);

  try {
    await DialerCallClaim.create({ callKey, memberEmail: actor, memberName, numberId, fromNumber: from, at: new Date() });
    // Answering is the inbound equivalent of pressing dial, so it attributes the same
    // way. Without this an incoming call on a shared line has no member against it at
    // all — the platform only knows the seat, which is what both people share.
    void attribute({ number: from, actor });
    return NextResponse.json({ ok: true, claimed: true, by: { email: actor, name: memberName } });
  } catch {
    // The unique index refused it: somebody got there first. Say who, so the person who
    // reached for it sees an explanation and not a phone that just stopped.
    const row = await DialerCallClaim.findOne({ callKey })
      .lean<{ memberEmail?: string; memberName?: string } | null>()
      .catch(() => null);
    if (row && (row.memberEmail || "") === actor) {
      return NextResponse.json({ ok: true, claimed: true, by: { email: actor, name: memberName } });
    }
    return NextResponse.json({
      ok: false,
      claimed: true,
      by: { email: row?.memberEmail || "", name: row?.memberName || "someone else" },
      error: `${row?.memberName || "Someone else"} answered this call.`,
    }, { status: 409 });
  }
}

/** Let the line go when the call ends, so the next one is claimable at once. */
export async function DELETE(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const from = sp.get("from") || "";
  if (!from) return NextResponse.json({ error: "from required" }, { status: 400 });
  const numberId = sp.get("numberId") || (scope.scope === "seat" ? scope.numberId : "");

  await connectDB();
  // Only the holder releases it — otherwise the person who lost the race could free the
  // line out from under the one actually on the call.
  await DialerCallClaim.deleteOne({ callKey: keyFor(numberId, from), memberEmail: actor }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
