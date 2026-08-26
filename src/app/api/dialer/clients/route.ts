import { NextRequest, NextResponse } from "next/server";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { clientOptionsFor } from "@/lib/dialer-client-list";

export const dynamic = "force-dynamic";

/** The clients a call can be put against — asked for by the wrap-up prompt and the log. */
export async function GET(req: NextRequest) {
  const scope = await resolveDialerScope(req.nextUrl.searchParams.get("actor") || "", "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const clients = await clientOptionsFor(scope.scope === "client" ? scope.client : "", req.nextUrl.searchParams.get("actor") || "").catch((): string[] => []);
  return NextResponse.json({ clients });
}
