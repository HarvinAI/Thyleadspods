import { NextRequest, NextResponse } from "next/server";
import { listNumbers, listUsers, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, numbers: [] });
  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  // Virtual numbers belong to the agency's account; a client has no view of them.
  if (scope.scope === "client") return NextResponse.json({ configured: true, numbers: [] });

  const res = await listNumbers();
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, numbers: [] }, { status: res.status });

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
    return NextResponse.json({ configured: true, scope: "seat", numbers: visible });
  }

  // An admin put on a line sees that line's number and no other.
  if (scope.numberId) {
    return NextResponse.json({ configured: true, numbers: res.data.filter((n) => n.virtual_number_id === scope.numberId) });
  }
  return NextResponse.json({ configured: true, numbers: res.data });
}
