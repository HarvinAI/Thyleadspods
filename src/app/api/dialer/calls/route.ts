import { NextRequest, NextResponse } from "next/server";
import { listCalls, updateCall, namesByEmail, dialerConfigured } from "@/lib/dialer";
import { teamsByEmail } from "@/lib/dialer-teams";
import { clientsByNumber, clientFor } from "@/lib/dialer-clients";
import { ownersForCalls } from "@/lib/dialer-owners";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

/**
 * The call log, with the one column the calling platform cannot answer.
 *
 * Team is joined on here rather than in the browser: it needs our user and pod
 * collections, and sending those to the client to do a lookup would be shipping the org
 * chart to render a column.
 */
export async function GET(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ configured: false, calls: [], count: 0 });
  const sp = req.nextUrl.searchParams;
  const res = await listCalls({
    page: Number(sp.get("page")) || 1,
    pageSize: Number(sp.get("pageSize")) || 50,
    userEmail: sp.get("user") || undefined,
    number: sp.get("number") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
  });
  if (!res.ok) return NextResponse.json({ configured: true, error: res.error, calls: [], count: 0 }, { status: res.status });

  const [teams, names, clients, owners] = await Promise.all([
    teamsByEmail(res.data.results.map((c) => c.creator)).catch((): Record<string, string> => ({})),
    namesByEmail().catch((): Record<string, string> => ({})),
    clientsByNumber(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({})),
    ownersForCalls(res.data.results).catch((): Record<string, { email: string; name: string; manual: boolean }> => ({})),
  ]);
  return NextResponse.json({
    configured: true,
    count: res.data.count,
    hasMore: !!res.data.next,
    calls: res.data.results.map((c) => {
      const key = (c.creator || "").toLowerCase();
      const owner = owners[String(c.call_id || c.id || "")];
      return {
        ...c,
        team: teams[key] || "",
        // The seat the platform saw, kept for reference; the member is who actually called.
        creatorName: names[key] || "",
        client: clientFor(clients, c.candidate_number || ""),
        memberEmail: owner?.email || "",
        memberName: owner?.name || "",
      };
    }),
  });
}

/** Set a call's reason, outcome, note or tags. */
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch((): Record<string, string> => ({}));
  const callId = body.callId;
  if (callId === undefined || callId === null || callId === "") {
    return NextResponse.json({ error: "callId required" }, { status: 400 });
  }
  const res = await updateCall({
    callId,
    number: typeof body.number === "string" ? body.number : undefined,
    callReason: typeof body.callReason === "string" ? body.callReason : undefined,
    callOutcome: typeof body.callOutcome === "string" ? body.callOutcome : undefined,
    notes: typeof body.notes === "string" ? body.notes : undefined,
    tagIds: Array.isArray(body.tagIds) ? body.tagIds.map(Number).filter(Number.isFinite) : undefined,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ ok: true });
}
