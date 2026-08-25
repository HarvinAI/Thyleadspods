import { NextRequest, NextResponse } from "next/server";
import { identifyNumber } from "@/lib/dialer-lookup";
import { resolveDialerScope } from "@/lib/dialer-scope";

export const dynamic = "force-dynamic";

/**
 * Who a number belongs to.
 *
 * Called while a phone is ringing, so it answers from a held phonebook rather than
 * querying per call — a name that arrives after the call has been answered is no use.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const scope = await resolveDialerScope(sp.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const number = (sp.get("number") || "").trim();
  if (!number) return NextResponse.json({ error: "number required" }, { status: 400 });

  const who = await identifyNumber(number).catch(() => null);
  return NextResponse.json({ number, identity: who });
}
