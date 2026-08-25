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
    DialerSeatGrant.find({}).select("memberEmail seatEmail canCall numberId number").lean<Array<{ memberEmail: string; seatEmail?: string; canCall?: boolean; numberId?: string; number?: string }>>(),
    dialerConfigured() ? listUsers() : Promise.resolve({ ok: false as const, status: 0, error: "", data: [] }),
  ]);

  const seatRows = (users.ok ? users.data : []).filter((u) => u.email);
  const seats = seatRows.map((u) => ({
    email: (u.email || "").toLowerCase(),
    name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || (u.email || "").split("@")[0],
    numbers: (u.virtual_numbers || []).map((n) => `${String(n.country_code || "")}${String(n.number || "")}`),
  }));

  // The lines themselves are what gets handed out — a seat is a licence, a line is the
  // thing two people can share.
  const lines = seatRows.flatMap((u) =>
    (u.virtual_numbers || []).map((n) => {
      const nn = n as { virtual_number_id?: string; number?: string | number; country_code?: string; name?: string };
      return {
        numberId: String(nn.virtual_number_id || ""),
        number: `${String(nn.country_code || "")}${String(nn.number || "")}`,
        label: String(nn.name || ""),
        seatEmail: (u.email || "").toLowerCase(),
        seatName: `${u.first_name || ""} ${u.last_name || ""}`.trim() || (u.email || "").split("@")[0],
      };
    }),
  ).filter((l) => l.numberId);
  const seatEmails = new Set(seats.map((s) => s.email));
  const grantBy = new Map(grants.map((g) => [(g.memberEmail || "").toLowerCase(), g]));

  return NextResponse.json({
    manageable: true,
    seats,
    lines,
    members: staff
      .filter((u) => u.email)
      .map((u) => {
        const email = (u.email || "").toLowerCase();
        return {
          email,
          name: u.name || email.split("@")[0],
          role: u.role || "",
          // A superadmin or admin sees the whole account regardless — a grant cannot
          // narrow that. It can still say which line they call out on, so the control is
          // offered; only the "sees" half is fixed.
          accountWide: ["superadmin", "admin"].includes(u.role || ""),
          hasSeat: seatEmails.has(email),
          viewsSeat: (grantBy.get(email)?.seatEmail || "").toLowerCase(),
          canCall: !!grantBy.get(email)?.canCall,
          numberId: grantBy.get(email)?.numberId || "",
          number: grantBy.get(email)?.number || "",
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

  // Naming your own seat with no line is a no-op and probably a mistake. Naming a LINE on
  // your own seat is not — it is exactly how somebody is put on one of several numbers
  // their seat holds, and how a pair sharing a line is described when one of them owns the
  // seat it sits on.
  if (seatEmail === memberEmail && !String(body.numberId || "").trim()) {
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

  // A line implies its seat: the caller picks a number, we work out whose licence it
  // rides on. Two members can name the same line — that is the point.
  let numberId = String(body.numberId || "").trim();
  let number = String(body.number || "").trim();
  if (numberId && users.ok) {
    const holder = users.data.find((u) =>
      (u.virtual_numbers || []).some((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "") === numberId));
    if (!holder) return NextResponse.json({ error: "That line is not on the account." }, { status: 400 });
    const line = (holder.virtual_numbers || []).find((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "") === numberId) as { number?: string | number; country_code?: string } | undefined;
    number = `${String(line?.country_code || "")}${String(line?.number || "")}`;
  } else {
    numberId = "";
    number = "";
  }

  await DialerSeatGrant.updateOne(
    { memberEmail },
    {
      $set: {
        memberEmail, seatEmail, numberId, number,
        // Changing which seat somebody looks at drops calling rights back to off: they
        // were granted for a particular seat, and carrying them silently onto a different
        // one is not something anybody asked for.
        canCall: typeof body.canCall === "boolean" ? body.canCall : false,
        grantedBy: String(body.actor || "").toLowerCase(),
      },
    },
    { upsert: true },
  );
  return NextResponse.json({ ok: true, memberEmail, seatEmail, numberId, number, canCall: !!body.canCall });
}
