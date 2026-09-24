import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerCallClaim from "@/lib/models/dialer-call-claim";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { attribute } from "@/lib/dialer-owners";

export const dynamic = "force-dynamic";

const RING_WINDOW_MS = 3 * 60_000;

function keyFor(numberId: string, from: string): string {
  const caller = String(from || "").replace(/\D/g, "").slice(-10) || "unknown";
  return `${numberId || "seat"}|${caller}`;
}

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

  await DialerCallClaim.deleteOne({ callKey, at: { $lt: new Date(Date.now() - RING_WINDOW_MS) } }).catch(() => undefined);

  try {
    await DialerCallClaim.create({ callKey, memberEmail: actor, memberName, numberId, fromNumber: from, at: new Date() });
    void attribute({ number: from, actor });
    return NextResponse.json({ ok: true, claimed: true, by: { email: actor, name: memberName } });
  } catch {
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

export async function DELETE(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const scope = await resolveDialerScope(actor, "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const from = sp.get("from") || "";
  if (!from) return NextResponse.json({ error: "from required" }, { status: 400 });
  const numberId = sp.get("numberId") || (scope.scope === "seat" ? scope.numberId : "");

  await connectDB();
  await DialerCallClaim.deleteOne({ callKey: keyFor(numberId, from), memberEmail: actor }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
