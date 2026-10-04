import { NextRequest, NextResponse } from "next/server";
import { placeCall, defaultDialerUser, dialerConfigured, listUsers } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";
import { attribute } from "@/lib/dialer-owners";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

export async function POST(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  const number = toE164(String(body.number || ""));
  const actor = String(body.actor || "").trim().toLowerCase();
  const name = String(body.name || "").trim();
  if (!number) return NextResponse.json({ error: "A number is required" }, { status: 400 });

  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  if (scope.scope === "client") {
    return NextResponse.json({ error: "Calling isn't available on a client login." }, { status: 403 });
  }

  const shared = scope.scope === "seat" && scope.seatEmail !== actor ? scope.seatEmail : "";
  if (shared && !scope.seatCanCall) {
    return NextResponse.json({ error: "You're viewing someone else's calls. Calling from their number isn't allowed." }, { status: 403 });
  }

  let from = "";
  const users = await listUsers();
  if (shared) {
    from = users.ok ? (users.data.find((u) => (u.email || "").toLowerCase() === shared && u.is_active)?.email || "") : "";
  } else if (users.ok && actor) {
    from = users.data.find((u) => (u.email || "").toLowerCase() === actor && u.is_active)?.email || "";
  }
  if (!from) from = await defaultDialerUser();
  if (!from) return NextResponse.json({ error: "No calling user is set up on the account." }, { status: 400 });

  const line = scope.number || "";
  let res = await placeCall({
    userEmail: from,
    number,
    name: name || undefined,
    virtualNumber: line || undefined,
  });
  if (!res.ok && line && /virtual[_\s-]?number/i.test(res.error || "")) {
    res = await placeCall({ userEmail: from, number, name: name || undefined });
  }
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  if (actor) void attribute({ number, actor });
  return NextResponse.json({ ok: true, from, number, shared: !!shared });
}
