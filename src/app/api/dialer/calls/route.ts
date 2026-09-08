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
import { isDemoEnterpriseActor, demoDialerCalls } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";
// A filtered read now walks as many pages as the dashboard does, so it needs the same
// room to do it in.
export const maxDuration = 40;

/**
 * How deep a filtered read goes.
 *
 * Matched to the dashboard's own cap on purpose: the two views count the same calls with
 * the same attribution, so if one of them reads further than the other they will disagree
 * again the moment somebody has more calls than the shallower one fetches.
 */
const WIDE_MAX_PAGES = 20;

/**
 * The call log, with the one column the calling platform cannot answer.
 *
 * Team is joined on here rather than in the browser: it needs our user and pod
 * collections, and sending those to the client to do a lookup would be shipping the org
 * chart to render a column.
 */
export async function GET(req: NextRequest) {
  // The demo workspace answers for itself. The dialer reads straight through to the
  // calling platform, where that company has no seat and never will — so there is no row
  // to seed and nothing for the real path to find.
  if (await isDemoEnterpriseActor(req.nextUrl.searchParams.get("actor") || "")) {
    const pageSize = Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") || 25));
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || 1));
    return NextResponse.json(demoDialerCalls(pageSize, page));
  }
  if (!dialerConfigured()) return NextResponse.json({ configured: false, calls: [], count: 0 });
  const sp = req.nextUrl.searchParams;

  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim(), sp.get("view") || "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const pageSize = Number(sp.get("pageSize")) || 50;
  const page = Number(sp.get("page")) || 1;

  /**
   * Narrowing to one person cannot be delegated either, and for a sharper reason.
   *
   * The platform only knows its own `creator`, which is the seat the call went out on.
   * Everyone sharing a line comes back under the seat owner, so asking it for Viswas's
   * calls returns the handful he happened to place from his own seat and none of the ones
   * he made from Akash's. Who actually called is our record, not theirs.
   *
   * It was not being asked at all, either: the log fetched one page of fifty and the
   * member filter was applied to that page in the browser. So the answer was "how many of
   * the last fifty calls were this person's" — 7 of Viswas's 74, 1 of Akash's 129, and a
   * flat zero for anyone whose last call was more than fifty calls ago.
   */
  const memberFilter = (sp.get("user") || "").trim().toLowerCase();

  // A seat is filtered by the platform itself, which is both cheaper and stricter than
  // filtering here — the calls never leave their account.
  // A line can now sit on two seats, so when somebody is pinned to one the LINE is the
  // unit, not the seat. Filtering at the platform by seat would hide the calls they made
  // from their own seat on the very line they share.
  const seat = scope.scope === "seat" && !scope.number ? scope.seatEmail : "";
  const numberParam = sp.get("number") || "";
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";

  /**
   * The whole range, once, and every answer derived from it.
   *
   * There used to be two paths: a cheap one that let the platform page an unfiltered log,
   * and a wide one for when we had to filter ourselves. That split is what produced a
   * member list counted from fifty rows sitting next to a filter that searched all of
   * them — the counts and the rows came from different reads, so they disagreed.
   *
   * One read now feeds the rows, the counts and the paging alike, so they cannot. It is
   * cached for a few seconds because paging and switching between people are the two
   * things people do most here, and both would otherwise re-walk the same pages.
   */
  const cacheKey = `dialer:calls:${seat}:${numberParam}:${from}:${to}`;
  const snapshot = await wrap(cacheKey, 20_000, async () => {
    const results: DialerCall[] = [];
    let platformCount = 0;
    let truncated = false;
    for (let p = 1; p <= WIDE_MAX_PAGES; p++) {
      const r = await listCalls({
        page: p, pageSize: 100,
        userEmail: seat || undefined,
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
    // Not left in the cache: a transient upstream failure should not stick for the
    // full TTL and make the log look broken for twenty seconds.
    invalidateCached(cacheKey);
    return NextResponse.json({ configured: true, error: snapshot.error, calls: [], count: 0 }, { status: snapshot.status });
  }
  const res = { data: { results: snapshot.results, count: snapshot.platformCount } };

  // Team is the calling organisation, not a pod. Pods are how the agency splits its own
  // staff across clients; that says nothing about which telephony account a call went out
  // on, which is what this column means.
  const team = dialerTeamName();
  const [names, clients, chosen, owners, contactNames, identities, callNotes] = await Promise.all([
    namesByEmail().catch((): Record<string, string> => ({})),
    clientsByNumber(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({})),
    manualClientsByCallId(res.data.results.map((c) => String(c.call_id || c.id || ""))).catch((): Record<string, string> => ({})),
    ownersForCalls(res.data.results).catch((): Record<string, { email: string; name: string; manual: boolean }> => ({})),
    namesByNumber(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({})),
    // Whatever else we know about these numbers — a teammate's own phone, one of our
    // lines, or a name the same number was called under before. The platform only knows
    // a name if one was supplied at dial time, which for anything inbound is never.
    identifyNumbers(res.data.results.map((c) => c.candidate_number || "")).catch((): Record<string, { name: string; company: string; role: string }> => ({})),
    // The wrap-up the caller left after hanging up, matched back by number and time.
    notesForCalls(res.data.results, parseDialerTs).catch((): Record<string, { rating: number; notes: string; memberName: string; memberEmail: string; client: string }> => ({})),
  ]);
  // A grant can pin somebody to one line of a shared seat. The platform filters by seat,
  // not by number, so the narrowing happens here — two people on the same line see the
  // same calls, and neither sees the rest of the seat's.
  // Whoever is put on a line sees that line — an admin included. Being an admin means
  // you CAN see everything; being placed on a line says this one is your job. Clearing
  // the line gives the whole account back.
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
      // A name somebody typed here beats the platform's, which is only ever whatever was
      // supplied at dial time — blank for anything keyed in or rung in.
      const named = contactNames[numberKey(c.candidate_number || "")] || "";
      // A typed name wins, then whatever the platform recorded, then what we can work
      // out — so a recognised number never shows as bare digits.
      const known = identities[c.candidate_number || ""];
      return {
        ...c,
        candidate_name: named || c.candidate_name || known?.name || "",
        candidateCompany: known?.company || "",
        candidateRole: known?.role || "",
        contactNamed: !!named,
        team,
        // The seat the platform saw, kept for reference; the member is who actually called.
        creatorName: names[key] || "",
        // A client chosen on this exact call wins over one inferred from the number.
        // Chosen on this call, then said at hang-up, then inferred from where the number
        // was imported — most specific answer first.
        client: chosen[String(c.call_id || c.id || "")]
          || callNotes[String(c.call_id || c.id || "")]?.client
          || clientFor(clients, c.candidate_number || ""),
        // Falls back to the platform's seat when nobody was recorded, exactly as the
        // dashboard does. Without the fallback the two disagreed: the dashboard counted
        // five calls for Krishna while filtering the log by him found none, because the
        // log left those rows blank rather than saying who the platform thought made them.
        // It is a guess either way — the Member dropdown is how it gets corrected.
        memberEmail: owner?.email || key,
        memberName: owner?.name || names[key] || "",
        note: callNotes[String(c.call_id || c.id || "")] || null,
      };
  });

  const clientOptions = await clientOptionsFor(scope.scope === "client" ? scope.client : "", sp.get("actor") || "").catch((): string[] => []);

  // This client's calls only. Done before the member list is built so the counts beside
  // each name are the counts for what is actually on screen.
  const inScope = scope.client
    ? enriched.filter((c) => (c.client || "").toLowerCase() === scope.client.toLowerCase())
    : enriched;

  /**
   * Everyone with a call in this range, and how many.
   *
   * Built here rather than in the browser because the browser only ever had the page it
   * was looking at: members whose last call fell outside it were missing from the filter
   * entirely, so there was no way to even ask for them. Shipping the count alongside the
   * name also makes a recurrence visible — the number next to the name and the number of
   * rows after picking it are the same number, and if they ever drift the filter is
   * lying again.
   */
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

  // Filtered here, so paged here — the count is the filtered count, not the platform's
  // grand total, which is what made the pager read "6 of 388".
  const start = (page - 1) * pageSize;
  return NextResponse.json({
    configured: true,
    scope: scope.scope,
    client: scope.client,
    // What we actually hold. Beyond the read cap the platform's own total is the honest
    // number for an unfiltered log, since nothing here has narrowed it.
    count: snapshot.truncated && !memberFilter && !scope.client
      ? Math.max(rows.length, snapshot.platformCount)
      : rows.length,
    hasMore: start + pageSize < rows.length,
    calls: rows.slice(start, start + pageSize),
    members,
    clients: clientOptions,
    // Said out loud rather than silently showing a short total as if it were everything.
    truncated: snapshot.truncated,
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
