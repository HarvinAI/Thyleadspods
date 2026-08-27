import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import DialerCallOwner from "@/lib/models/dialer-call-owner";
import UserModel from "@/lib/models/user";
import { attribute } from "@/lib/dialer-owners";
import { renameContact } from "@/lib/dialer-contacts";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";

function tail(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

/** Record who is placing a call, at the moment they place it. */
/**
 * Only our own staff may write here.
 *
 * Both verbs rewrite what the call log says — who called, which client it was for, what
 * the contact is called. A client login reads its own calls and does not get to edit
 * them, and an unknown caller has no business writing at all.
 */
async function staffOnly(actor: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return { ok: false, status: scope.status, error: scope.error };
  if (scope.scope === "client") return { ok: false, status: 403, error: "You can't edit the call log." };
  return { ok: true };
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const number = String(body.number || "");
  const actor = String(body.actor || "");
  if (!number || !actor) return NextResponse.json({ error: "number and actor required" }, { status: 400 });
  const allowed = await staffOnly(actor);
  if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: allowed.status });
  await attribute({ number, actor });
  return NextResponse.json({ ok: true });
}

/**
 * Correct who a call is attributed to.
 *
 * Needed because the automatic record only exists for calls placed from this dashboard.
 * A call made from the platform's own app, or anything from before this existed, has
 * nobody against it — and a call log where the person is always the same account is not
 * worth reading.
 */
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const callId = String(body.callId || "").trim();
  const number = tail(String(body.number || ""));
  const memberEmail = String(body.memberEmail || "").toLowerCase().trim();
  const client = typeof body.client === "string" ? body.client.trim() : undefined;

  const allowed = await staffOnly(String(body.actor || ""));
  if (!allowed.ok) return NextResponse.json({ error: allowed.error }, { status: allowed.status });

  // Naming the contact is keyed on the number, not the call, so it needs no callId and
  // reaches every call that number appears in — including the ones already on screen.
  if (typeof body.contactName === "string") {
    const raw = String(body.number || "");
    if (!raw) return NextResponse.json({ error: "number required" }, { status: 400 });
    const done = await renameContact({ number: raw, name: body.contactName, actor: String(body.actor || "") });
    if (!done) return NextResponse.json({ error: "That number is too short to name." }, { status: 400 });
    return NextResponse.json({ ok: true, contactName: body.contactName.trim() });
  }

  if (!callId) return NextResponse.json({ error: "callId required" }, { status: 400 });

  // Setting the client is its own edit — it can be changed without touching who called,
  // and vice versa, so one control never silently clears the other.
  if (client !== undefined) {
    await connectDB();
    await DialerCallOwner.updateOne(
      { callId },
      { $set: { callId, number, client, manual: true, at: new Date() } },
      { upsert: true },
    );
    if (!memberEmail) return NextResponse.json({ ok: true, client });
  }

  await connectDB();

  // Clearing it is a legitimate correction too — better blank than confidently wrong.
  //
  // Unset the two member fields rather than deleting the row: the client for this call
  // lives on the same document, and dropping it took the client with it — the very thing
  // the two controls are meant not to do to each other. The row is only removed once
  // there is nothing left on it worth keeping.
  if (!memberEmail) {
    await DialerCallOwner.updateOne({ callId }, { $unset: { memberEmail: "", memberName: "" }, $set: { at: new Date() } });
    await DialerCallOwner.deleteOne({ callId, client: { $in: ["", null] } });
    return NextResponse.json({ ok: true, cleared: true });
  }

  const u = await UserModel.findOne({ email: memberEmail }).select("name email role").lean<{ name?: string; role?: string } | null>();
  if (!u) return NextResponse.json({ error: "Not one of your members" }, { status: 404 });
  if (!["superadmin", "admin", "pod"].includes(u.role || "")) {
    return NextResponse.json({ error: "Calls can only be attributed to your own team" }, { status: 400 });
  }

  await DialerCallOwner.updateOne(
    { callId },
    {
      $set: {
        callId,
        number,
        memberEmail,
        memberName: u.name || memberEmail.split("@")[0],
        manual: true,
        at: new Date(),
      },
    },
    { upsert: true },
  );
  return NextResponse.json({ ok: true });
}
