import { NextRequest, NextResponse } from "next/server";
import { listNumbers, listUsers, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { ownAccountStatus, RECONNECT_MESSAGE } from "@/lib/dialer-oauth";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, numbers: [] });
  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "", req.nextUrl.searchParams.get("view") || "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ configured: true, numbers: [] });

  if (scope.scope === "seat") {
    const ownState = await ownAccountStatus(scope.seatEmail);
    if (ownState.own && !ownState.token) return NextResponse.json({ configured: true, scope: "seat", ownAccount: true, needsReconnect: true, error: RECONNECT_MESSAGE, numbers: [] });
    const ownToken = ownState.token;
    if (ownToken) {
      const me = scope.seatEmail.toLowerCase();
      const [own, ownUsers] = await Promise.all([listNumbers(ownToken), listUsers(ownToken)]);
      const mineUser = ownUsers.ok ? ownUsers.data.find((u) => (u.email || "").toLowerCase() === me) : undefined;
      const mineIds = new Set((mineUser?.virtual_numbers || []).map((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "")).filter(Boolean));
      if (own.ok) {
        const rows = own.data.filter((n) => mineIds.size === 0 || mineIds.has(n.virtual_number_id));
        return NextResponse.json({ configured: true, scope: "seat", ownAccount: true, numbers: rows.map((n) => ({ ...n, location: "", region: "", lineType: "", assignedTo: [mineUser ? `${mineUser.first_name || ""} ${mineUser.last_name || ""}`.trim() || me : me], status: "Active" })) });
      }
      if (mineUser) {
        const rows = (mineUser.virtual_numbers || []).map((n) => {
          const v = n as { virtual_number_id?: string; number?: string | number; country_code?: string; name?: string };
          return { name: v.name || "", number: String(v.number || ""), country_code: v.country_code || "", virtual_number_id: v.virtual_number_id || "", created_at: "", inbound_user_id: null, outbound_user_ids: [], location: "", region: "", lineType: "", assignedTo: [me], status: "Active" };
        });
        return NextResponse.json({ configured: true, scope: "seat", ownAccount: true, numbers: rows });
      }
      return NextResponse.json({ configured: true, scope: "seat", ownAccount: true, error: own.error || "Your own calling account did not return any numbers.", numbers: [] }, { status: 200 });
    }
  }

  const res = await listNumbers();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, numbers: [] }, { status: res.status });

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
    const bits = d.location.split(",").map((x) => x.trim()).filter(Boolean);
    const people = assigned.get(n.virtual_number_id) || [];
    const holders = (n as unknown as { outbound_user_ids?: unknown[] }).outbound_user_ids?.length || 0;
    return {
      ...n,
      location: bits[0] || "",
      region: bits.length > 1 ? bits[bits.length - 1] : "",
      lineType: d.type || "",
      assignedTo: people,
      status: holders > 0 || people.length > 0 ? "Active" : "Idle",
    };
  };

  if (scope.scope === "seat") {
    const users = await listUsers();
    const mine = new Set(
      (users.ok ? users.data : [])
        .filter((u) => (u.email || "").toLowerCase() === scope.seatEmail.toLowerCase())
        .flatMap((u) => (u.virtual_numbers || []).map((n) => String((n as { virtual_number_id?: string }).virtual_number_id || "")))
        .filter(Boolean),
    );
    const visible = res.data
      .filter((n) => mine.has(n.virtual_number_id))
      .filter((n) => !scope.numberId || n.virtual_number_id === scope.numberId);
    return NextResponse.json({ configured: true, scope: "seat", numbers: visible.map(decorate) });
  }

  if (scope.numberId) {
    return NextResponse.json({ configured: true, numbers: res.data.filter((n) => n.virtual_number_id === scope.numberId).map(decorate) });
  }
  return NextResponse.json({ configured: true, numbers: res.data.map(decorate) });
}
