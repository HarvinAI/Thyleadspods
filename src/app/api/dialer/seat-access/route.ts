import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import { listUsers, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Who looks at whose calling seat.
 *
 * There are a handful of calling seats and a great many portal members, so most people
 * have no seat of their own and would open the Dialer to an empty page. A grant points
 * one of them at somebody else's seat: they see those calls, that number, that dashboard,
 * and nothing else. It is a view, not a licence — it does not let them dial.
 */
export async function GET(req: NextRequest) {
  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  // Only somebody who can see the whole account can decide who sees what.
  if (scope.scope !== "all") return NextResponse.json({ manageable: false, members: [], seats: [] });

  await connectDB();
  const [staff, grants, users] = await Promise.all([
    UserModel.find({ role: { $in: ["superadmin", "admin", "pod"] } })
      .select("name email role")
      .sort({ name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string }>>(),
    DialerSeatGrant.find({}).select("memberEmail seatEmail canCall").lean<Array<{ memberEmail: string; seatEmail?: string; canCall?: boolean }>>(),
    dialerConfigured() ? listUsers() : Promise.resolve({ ok: false as const, status: 0, error: "", data: [] }),
  ]);

  const seatRows = (users.ok ? users.data : []).filter((u) => u.email);
  const seats = seatRows.map((u) => ({
    email: (u.email || "").toLowerCase(),
    name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || (u.email || "").split("@")[0],
    numbers: (u.virtual_numbers || []).map((n) => `${String(n.country_code || "")}${String(n.number || "")}`),
  }));
  const seatEmails = new Set(seats.map((s) => s.email));
  const grantBy = new Map(grants.map((g) => [(g.memberEmail || "").toLowerCase(), g]));

  return NextResponse.json({
    manageable: true,
    seats,
    members: staff
      .filter((u) => u.email)
      .map((u) => {
        const email = (u.email || "").toLowerCase();
        return {
          email,
          name: u.name || email.split("@")[0],
          role: u.role || "",
          // A superadmin or admin sees the whole account regardless, so a grant would do
          // nothing for them — say so rather than offering a control that has no effect.
          accountWide: ["superadmin", "admin"].includes(u.role || ""),
          hasSeat: seatEmails.has(email),
          viewsSeat: (grantBy.get(email)?.seatEmail || "").toLowerCase(),
          canCall: !!grantBy.get(email)?.canCall,
        };
      }),
  });
}

/** Point a member at a seat, or send them back to their own by clearing it. */
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const scope = await resolveDialerScope(String(body.actor || ""), "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope !== "all") {
    return NextResponse.json({ error: "Only an admin can change who sees which seat." }, { status: 403 });
  }

  const memberEmail = String(body.email || "").toLowerCase().trim();
  const seatEmail = String(body.seatEmail || "").toLowerCase().trim();
  if (!memberEmail) return NextResponse.json({ error: "Which member?" }, { status: 400 });

  // Toggling calling rights on an existing grant, without restating which seat it is for.
  if (typeof body.canCall === "boolean" && !seatEmail) {
    const existing = await (async () => { await connectDB(); return DialerSeatGrant.findOne({ memberEmail }).lean<{ seatEmail?: string } | null>(); })();
    if (!existing?.seatEmail) return NextResponse.json({ error: "Give them a seat first." }, { status: 400 });
    await DialerSeatGrant.updateOne({ memberEmail }, { $set: { canCall: body.canCall } });
    return NextResponse.json({ ok: true, memberEmail, seatEmail: existing.seatEmail, canCall: body.canCall });
  }

  if (seatEmail === memberEmail) {
    return NextResponse.json({ error: "That is already their own seat." }, { status: 400 });
  }

  await connectDB();
  if (!seatEmail) {
    await DialerSeatGrant.deleteOne({ memberEmail });
    return NextResponse.json({ ok: true, cleared: true });
  }

  // Only a real seat can be granted — a typo would otherwise silently show nothing.
  const users = await listUsers();
  if (users.ok && !users.data.some((u) => (u.email || "").toLowerCase() === seatEmail)) {
    return NextResponse.json({ error: "That is not a calling seat on the account." }, { status: 400 });
  }

  await DialerSeatGrant.updateOne(
    { memberEmail },
    {
      $set: {
        memberEmail, seatEmail,
        // Changing which seat somebody looks at drops calling rights back to off: they
        // were granted for a particular seat, and carrying them silently onto a different
        // one is not something anybody asked for.
        canCall: typeof body.canCall === "boolean" ? body.canCall : false,
        grantedBy: String(body.actor || "").toLowerCase(),
      },
    },
    { upsert: true },
  );
  return NextResponse.json({ ok: true, memberEmail, seatEmail, canCall: !!body.canCall });
}
