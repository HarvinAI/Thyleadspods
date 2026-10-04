import { NextRequest, NextResponse } from "next/server";
import {
  listUsers, listNumbers, listRoles, assignNumbers, updateDialerUser,
  dialerTeamName, dialerConfigured,
} from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, users: [] });

  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") return NextResponse.json({ configured: true, users: [], numbers: [], roles: [] });

  const [users, numbers, roles] = await Promise.all([
    listUsers(),
    listNumbers(),
    listRoles(),
  ]);
  if (!users.ok) return NextResponse.json({ configured: true, error: users.error, users: [] }, { status: users.status });

  const team = dialerTeamName();
  const seat = scope.scope === "seat" ? scope.seatEmail.toLowerCase() : "";

  const rows = users.data.filter((u) => !seat || (u.email || "").toLowerCase() === seat);
  const mine = new Set(
    rows.flatMap((u) => (u.virtual_numbers || []).map((n) => String((n as { virtual_number_id?: string }).virtual_number_id || ""))).filter(Boolean),
  );
  const visibleNumbers = (numbers.ok ? numbers.data : []).filter((n) => !seat || mine.has(n.virtual_number_id));

  return NextResponse.json({
    configured: true,
    team,
    scope: scope.scope,
    numbers: visibleNumbers,
    roles: seat ? [] : (roles.ok ? roles.data : []),
    users: rows.map((u) => ({
      ...u,
      name: `${u.first_name || ""} ${u.last_name || ""}`.trim() || (u.email || "").split("@")[0],
      team,
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const scope = await resolveDialerScope(String(body.actor || ""), "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope !== "all") {
    return NextResponse.json({ error: "Only an admin can change calling seats or numbers." }, { status: 403 });
  }

  const action = String(body.action || "").trim();

  if (action === "numbers") {
    const userId = String(body.userId || "").trim();
    const operation = body.operation === "remove" ? "remove" : "add";
    const outbound = Array.isArray(body.outbound) ? body.outbound.map(String).filter(Boolean) : [];
    const inbound = Array.isArray(body.inbound) ? body.inbound.map(String).filter(Boolean) : [];
    if (!userId) return NextResponse.json({ error: "Pick a user" }, { status: 400 });
    if (outbound.length === 0 && inbound.length === 0) {
      return NextResponse.json({ error: "Pick at least one number" }, { status: 400 });
    }
    const res = await assignNumbers({ userId, outbound, inbound, operation });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json({ ok: true });
  }

  if (action === "user") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });
    const patch: Record<string, unknown> = {};
    if (typeof body.first_name === "string") patch.first_name = body.first_name;
    if (typeof body.last_name === "string") patch.last_name = body.last_name;
    if (typeof body.is_active === "boolean") patch.is_active = body.is_active;
    if (typeof body.browser_calls === "boolean") patch.browser_calls = body.browser_calls;
    if (typeof body.license === "string" && body.license) patch.license = body.license;
    if (Array.isArray(body.roles) && body.roles.length) patch.roles = body.roles;
    if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
    const res = await updateDialerUser(email, patch);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
