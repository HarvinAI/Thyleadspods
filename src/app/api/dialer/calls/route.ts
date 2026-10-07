import { NextRequest, NextResponse } from "next/server";
import { wrap, invalidateCached } from "@/lib/server-cache";
import { parseDialerTs, listCalls, updateCall, namesByEmail, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { dialerTeamName } from "@/lib/dialer";
import { clientsByNumber, clientFor, manualClientsByCallId } from "@/lib/dialer-clients";
import { ownersForCalls } from "@/lib/dialer-owners";
import { namesByNumber, numberKey } from "@/lib/dialer-contacts";
import { identifyNumbers } from "@/lib/dialer-lookup";
import { notesForCalls } from "@/lib/dialer-call-notes";
import { clientOptionsFor } from "@/lib/dialer-client-list";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { ownAccountTokenFor } from "@/lib/dialer-oauth";
import { isDemoClientName } from "@/lib/demo-data";
import { isDemoEnterpriseActor, demoDialerCalls } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const WIDE_MAX_PAGES = 20;

export async function GET(req: NextRequest) {
  if (await isDemoEnterpriseActor(req.nextUrl.searchParams.get("actor") || "")) {
    const pageSize = Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") || 25));
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || 1));
    return NextResponse.json(demoDialerCalls(pageSize, page));
  }
  const sp = req.nextUrl.searchParams;

  if (isDemoClientName(sp.get("client"))) {
    return NextResponse.json(demoDialerCalls(Number(sp.get("pageSize")) || 25, Number(sp.get("page")) || 1));
  }
  if (!dialerConfigured()) return NextResponse.json({ configured: false, calls: [], count: 0 });

  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim(), sp.get("view") || "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const pageSize = Number(sp.get("pageSize")) || 50;
  const page = Number(sp.get("page")) || 1;

  const memberFilter = (sp.get("user") || "").trim().toLowerCase();

  const seat = scope.scope === "seat" && !scope.number ? scope.seatEmail : "";
  const numberParam = sp.get("number") || "";
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";

  const ownToken = seat ? await ownAccountTokenFor(seat) : "";
  const cacheKey = `dialer:calls:${seat}:${ownToken ? "own" : "main"}:${numberParam}:${from}:${to}`;
  const snapshot = await wrap(cacheKey, 20_000, async () => {
    const results: DialerCall[] = [];
    let platformCount = 0;
    let truncated = false;
    for (let p = 1; p <= WIDE_MAX_PAGES; p++) {
      const r = await listCalls({
        page: p, pageSize: 100,
        userEmail: ownToken ? undefined : (seat || undefined),
        token: ownToken || undefined,
        number: numberParam || undefined,
        from: from || undefined,
        to: to || undefined,
      });
      if (!r.ok) {
        if (p === 1) return { ok: false as const, error: r.error, status: r.status };
        truncated = true;
        break;
      }
      if (p === 1) platformCount = r.data.count || 0;
      results.push(...r.data.results);
      if (!r.data.next) break;
      if (p === WIDE_MAX_PAGES) truncated = true;
    }
    return { ok: true as const, results, platformCount, truncated };
  });

  if (!snapshot.ok) {
    invalidateCached(cacheKey);
    return NextResponse.json({ configured: true, error: snapshot.error, calls: [], count: 0 }, { status: snapshot.status });
  }
  const res = { data: { results: snapshot.results, count: snapshot.platformCount } };

  const team = dialerTeamName();
  const [names, clients, chosen, owners, contactNames, identities, callNotes] = await Promise.all([
    namesByEmail().catch((): Record<string, string> => ({})),
    clientsByNumber(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({})),
    manualClientsByCallId(res.data.results.map((c) => String(c.call_id || c.id || ""))).catch((): Record<string, string> => ({})),
    ownersForCalls(res.data.results).catch((): Record<string, { email: string; name: string; manual: boolean }> => ({})),
    namesByNumber(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({})),
    identifyNumbers(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, { name: string; company: string; role: string }> => ({})),
    notesForCalls(res.data.results, parseDialerTs).catch((): Record<string, { rating: number; notes: string; memberName: string; memberEmail: string; client: string }> => ({})),
  ]);
  const pinned = (scope.number || "").replace(/\D/g, "").slice(-10);
  if (pinned) {
    res.data.results = res.data.results.filter(
      (c) => String(c.virtual_number || "").replace(/\D/g, "").slice(-10) === pinned,
    );
    res.data.count = res.data.results.length;
  }

  const enriched = res.data.results.map((c) => {
      const key = (c.creator || "").toLowerCase();
      const owner = owners[String(c.call_id || c.id || "")];
      const named = contactNames[numberKey(c.candidate_number || "")] || "";
      const known = identities[c.candidate_number || ""];
      return {
        ...c,
        candidate_name: named || c.candidate_name || known?.name || "",
        candidateCompany: known?.company || "",
        candidateRole: known?.role || "",
        contactNamed: !!named,
        team,
        creatorName: names[key] || "",
        client: chosen[String(c.call_id || c.id || "")]
          || callNotes[String(c.call_id || c.id || "")]?.client
          || clientFor(clients, c.candidate_number || ""),
        memberEmail: owner?.email || key,
        memberName: owner?.name || names[key] || "",
        note: callNotes[String(c.call_id || c.id || "")] || null,
      };
  });

  const clientOptions = await clientOptionsFor(scope.scope === "client" ? scope.client : "", sp.get("actor") || "").catch((): string[] => []);

  const inScope = scope.client
    ? enriched.filter((c) => (c.client || "").toLowerCase() === scope.client.toLowerCase())
    : enriched;

  const memberCounts = new Map<string, { email: string; name: string; calls: number }>();
  for (const c of inScope) {
    const email = (c.memberEmail || "").toLowerCase();
    if (!email) continue;
    const hit = memberCounts.get(email);
    if (hit) hit.calls += 1;
    else memberCounts.set(email, { email, name: c.memberName || email.split("@")[0], calls: 1 });
  }
  const members = [...memberCounts.values()].sort((a, b) => b.calls - a.calls);

  const rows = memberFilter
    ? inScope.filter((c) => (c.memberEmail || "").toLowerCase() === memberFilter)
    : inScope;

  const start = (page - 1) * pageSize;
  return NextResponse.json({
    configured: true,
    scope: scope.scope,
    client: scope.client,
    count: snapshot.truncated && !memberFilter && !scope.client
      ? Math.max(rows.length, snapshot.platformCount)
      : rows.length,
    hasMore: start + pageSize < rows.length,
    calls: rows.slice(start, start + pageSize),
    members,
    clients: clientOptions,
    truncated: snapshot.truncated,
  });
}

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
