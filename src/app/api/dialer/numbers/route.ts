import { NextRequest, NextResponse } from "next/server";
import { listNumbers, listUsers, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, numbers: [] });
  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "", req.nextUrl.searchParams.get("view") || "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  // Virtual numbers belong to the agency's account; a client has no view of them.
  if (scope.scope === "client") return NextResponse.json({ configured: true, numbers: [] });

  const res = await listNumbers();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, numbers: [] }, { status: res.status });

  /**
   * Everything the numbers list shows that the numbers endpoint does not send.
   *
   * Where the line is and what kind it is ride on the *users* payload, not this one — the
   * same number, described twice by the platform, more fully in the other place. And who
   * is on a line is ours to answer, not the platform's: it knows which seats hold the
   * number, we know which people were put on it.
   */
  const [allUsers, grants] = await Promise.all([
    listUsers().catch(() => null),
    (async () => {
      await connectDB();
      const rows = await DialerSeatGrant.find({ numberId: { $ne: "" } })
        .select("memberEmail numberId")
        .lean<Array<{ memberEmail: string; numberId?: string }>>()
        .catch(() => []);
      if (rows.length === 0) return [] as Array<{ numberId: string; name: string }>;
      const people = await UserModel.find({ email: { $in: rows.map((r) => r.memberEmail) } })
        .select("name email")
        .lean<Array<{ name?: string; email?: string }>>()
        .catch(() => []);
      const nameOf = new Map(people.map((p) => [(p.email || "").toLowerCase(), p.name || (p.email || "").split("@")[0]]));
      return rows.map((r) => ({ numberId: r.numberId || "", name: nameOf.get(r.memberEmail) || r.memberEmail.split("@")[0] }));
    })().catch(() => [] as Array<{ numberId: string; name: string }>),
  ]);

  const detail = new Map<string, { location: string; type: string }>();
  for (const u of allUsers?.ok ? allUsers.data : []) {
    for (const n of u.virtual_numbers || []) {
      const v = n as { virtual_number_id?: string; location?: string; type?: string };
      if (v.virtual_number_id) detail.set(v.virtual_number_id, { location: v.location || "", type: v.type || "" });
    }
  }

  const assigned = new Map<string, string[]>();
  for (const g of grants) {
    const list = assigned.get(g.numberId) || [];
    if (!list.includes(g.name)) list.push(g.name);
    assigned.set(g.numberId, list);
  }

  const decorate = (n: (typeof res.data)[number]) => {
    const d = detail.get(n.virtual_number_id) || { location: "", type: "" };
    // "Bengaluru, India" is a place and a region in one string; split so each column says
    // one thing.
    const bits = d.location.split(",").map((x) => x.trim()).filter(Boolean);
    const people = assigned.get(n.virtual_number_id) || [];
    const holders = (n as unknown as { outbound_user_ids?: unknown[] }).outbound_user_ids?.length || 0;
    return {
      ...n,
      location: bits[0] || "",
      region: bits.length > 1 ? bits[bits.length - 1] : "",
      lineType: d.type || "",
      assignedTo: people,
      // The numbers endpoint sends no status field. What is knowable is that the line is
      // provisioned on the account — which is exactly what the platform's own interface
      // means by "Active" — so that is what this says, and "Assigned to" carries whether
      // anybody is actually working it.
      status: holders > 0 || people.length > 0 ? "Active" : "Idle",
    };
  };

  // A member sees the numbers assigned to them and no others — the same line they call
  // from, not the account's inventory.
  if (scope.scope === "seat") {
    const users = await listUsers();
    const mine = new Set(
      (users.ok ? users.data : [])
        .filter((u) => (u.email || "").toLowerCase() === scope.seatEmail.toLowerCase())
        .flatMap((u) => (u.virtual_numbers || []).map((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "")))
        .filter(Boolean),
    );
    // Pinned to one line, that is the only one they get — sharing a seat is not the same
    // as having the run of it.
    const visible = res.data
      .filter((n) => mine.has(n.virtual_number_id))
      .filter((n) => !scope.numberId || n.virtual_number_id === scope.numberId);
    return NextResponse.json({ configured: true, scope: "seat", numbers: visible.map(decorate) });
  }

  // An admin put on a line sees that line's number and no other.
  if (scope.numberId) {
    return NextResponse.json({ configured: true, numbers: res.data.filter((n) => n.virtual_number_id === scope.numberId).map(decorate) });
  }
  return NextResponse.json({ configured: true, numbers: res.data.map(decorate) });
}
