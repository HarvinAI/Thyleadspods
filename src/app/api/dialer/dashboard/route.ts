import { NextRequest, NextResponse } from "next/server";
import { listCalls, namesByEmail, parseDialerTs, dialerTeamName, dialerConfigured, type DialerCall } from "@/lib/dialer";

import { clientsByNumber, clientFor } from "@/lib/dialer-clients";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { ownersForCalls } from "@/lib/dialer-owners";
import { isDemoClientName } from "@/lib/demo-data";
import { demoDialerAnalytics, demoDialerCalls } from "@/lib/demo-linkedin";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

function istDay(iso: string | null): string {
  const d = parseDialerTs(iso);
  if (!d) return "";
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

function answered(c: DialerCall): boolean {
  if (String(c.recording_url || "").trim()) return true;
  return /^answer/i.test(c.status || "") || (Number(c.call_duration) || 0) > 0;
}

export async function GET(req: NextRequest) {
  if (isDemoClientName(req.nextUrl.searchParams.get("client"))) {
    const a = demoDialerAnalytics();
    const calls = demoDialerCalls(500, 1).calls;
    return NextResponse.json({
      configured: true,
      truncated: false,
      range: { from: a.byDay[0]?.date || "", to: a.byDay[a.byDay.length - 1]?.date || "" },
      scope: "client",
      client: (req.nextUrl.searchParams.get("client") || "").trim(),
      totals: {
        users: 2,
        totalCalls: a.totalCalls,
        uniqueCalls: a.totalCalls,
        answered: a.connectedCalls,
        unanswered: a.totalCalls - a.connectedCalls,
        durationMinutes: a.totalTalkMinutes,
      },
      series: a.byDay.map((d) => ({ date: d.date, totalCalls: d.calls, answered: d.connected, unanswered: d.calls - d.connected })),
      byUser: [],
      calls: calls.map((c: (typeof calls)[number]) => ({
        id: c.id, number: c.to, name: c.contactName, at: c.startedAt,
        duration: c.durationSec, status: c.outcome, client: c.company, user: c.agent,
      })),
    });
  }

  if (!dialerConfigured()) {
    return NextResponse.json({ configured: false, totals: null, series: [], byUser: [], users: [], teams: [] });
  }
  const sp = req.nextUrl.searchParams;

  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim(), sp.get("view") || "");
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const seat = scope.scope === "seat" && !scope.number ? scope.seatEmail : "";
  const pinnedLine = (scope.number || "").replace(/\D/g, "").slice(-10);
  const to = sp.get("to") || new Date().toISOString();
  const from = sp.get("from") || new Date(Date.now() - 30 * 86_400_000).toISOString();
  const userFilter = (sp.get("user") || "").trim().toLowerCase();
  const teamFilter = (sp.get("team") || "").trim();

  const all: DialerCall[] = [];
  let truncated = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await listCalls({ page, pageSize: PAGE_SIZE, from, to, userEmail: seat || undefined });
    if (!res.ok) {
      if (page === 1) return NextResponse.json({ configured: true, error: res.error, totals: null, series: [], byUser: [], users: [], teams: [] }, { status: res.status });
      truncated = true;
      break;
    }
    all.push(...res.data.results);
    if (!res.data.next) break;
    if (page === MAX_PAGES) truncated = true;
  }

  const team = dialerTeamName();
  const [names, clientMap, owners] = await Promise.all([
    namesByEmail().catch((): Record<string, string> => ({})),
    scope.client
      ? clientsByNumber(all.map((c) => c.candidate_number || "")).catch((): Record<string, string> => ({}))
      : Promise.resolve({} as Record<string, string>),
    ownersForCalls(all).catch((): Record<string, { email: string; name: string; manual: boolean }> => ({})),
  ]);

  const memberOf = (c: DialerCall): { email: string; name: string } => {
    const owner = owners[String(c.call_id || c.id || "")];
    if (owner?.email) return { email: owner.email, name: owner.name || "" };
    const email = (c.creator || "").toLowerCase();
    return { email, name: names[email] || "" };
  };
  const onLine = pinnedLine
    ? all.filter((c) => String(c.virtual_number || "").replace(/\D/g, "").slice(-10) === pinnedLine)
    : all;
  const byTeam = teamFilter && teamFilter !== team ? [] : onLine;
  const byUser = userFilter ? byTeam.filter((c) => memberOf(c).email === userFilter) : byTeam;
  const scoped = scope.client
    ? byUser.filter((c) => clientFor(clientMap, c.candidate_number || "").toLowerCase() === scope.client.toLowerCase())
    : byUser;

  const uniqueNumbers = new Set<string>();
  const uniqueUsers = new Set<string>();
  let minutes = 0;
  let answeredCount = 0;
  for (const c of scoped) {
    if (c.candidate_number) uniqueNumbers.add(c.candidate_number);
    const who = memberOf(c).email;
    if (who) uniqueUsers.add(who);
    minutes += Number(c.call_duration) || 0;
    if (answered(c)) answeredCount += 1;
  }

  const byDay = new Map<string, { date: string; total: number; answered: number; unanswered: number }>();
  for (const c of scoped) {
    const day = istDay(c.call_start_time);
    if (!day) continue;
    const row = byDay.get(day) || { date: day, total: 0, answered: 0, unanswered: 0 };
    row.total += 1;
    if (answered(c)) row.answered += 1; else row.unanswered += 1;
    byDay.set(day, row);
  }

  const rosterSource = scope.client
    ? byTeam.filter((c) => clientFor(clientMap, c.candidate_number || "").toLowerCase() === scope.client.toLowerCase())
    : byTeam;
  const byUserMap = new Map<string, { user: string; name: string; team: string; totalCalls: number; minutes: number; answered: number; unanswered: number }>();
  for (const c of rosterSource) {
    const m = memberOf(c);
    const email = m.email;
    if (!email) continue;
    const row = byUserMap.get(email) || { user: email, name: m.name || names[email] || "", team, totalCalls: 0, minutes: 0, answered: 0, unanswered: 0 };
    row.totalCalls += 1;
    row.minutes += Number(c.call_duration) || 0;
    if (answered(c)) row.answered += 1; else row.unanswered += 1;
    byUserMap.set(email, row);
  }

  return NextResponse.json({
    configured: true,
    truncated,
    range: { from, to },
    scope: scope.scope,
    client: scope.client,
    totals: {
      users: uniqueUsers.size,
      totalCalls: scoped.length,
      uniqueCalls: uniqueNumbers.size,
      answered: answeredCount,
      unanswered: scoped.length - answeredCount,
      durationMinutes: minutes,
    },
    series: Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date)),
    byUser: Array.from(byUserMap.values()).sort((a, b) => b.totalCalls - a.totalCalls),
    calls: scoped
      .slice()
      .sort((a, b) => (parseDialerTs(b.call_start_time)?.getTime() || 0) - (parseDialerTs(a.call_start_time)?.getTime() || 0))
      .slice(0, 500)
      .map((c) => ({
        id: c.id,
        number: c.candidate_number || "",
        name: c.candidate_name || "",
        at: c.call_start_time || null,
        minutes: Number(c.call_duration) || 0,
        answered: answered(c),
        recording: !!String(c.recording_url || "").trim(),
        user: memberOf(c).email,
        userName: memberOf(c).name,
        line: c.virtual_number || "",
        type: c.call_type || "",
      })),
    users: Array.from(new Set(onLine.map((c) => memberOf(c).email).filter(Boolean))).sort(),
    teams: [team],
  });
}
