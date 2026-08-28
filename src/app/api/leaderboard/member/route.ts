import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import ActivityLog from "@/lib/models/activity-log";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import Pod from "@/lib/models/pod";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";
import { SQUADS, aliasIndex } from "@/lib/leaderboard-roster";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { listCalls, parseDialerTs, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { ownersForCalls } from "@/lib/dialer-owners";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

/**
 * One member, in full.
 *
 * The board answers "who is ahead"; this answers "at what, for whom, and how". Same
 * records, same rules — it is the board's own numbers opened up rather than a second
 * calculation that could disagree with the row somebody clicked.
 *
 * Calling is best-effort on purpose. It comes from the telephony platform rather than our
 * database, and a profile that fails to open because a third party is slow would be worse
 * than one that opens without a calls panel.
 */

const RECENT = 40;

type MeetingRow = {
  salesRep?: string; meetingStatus?: string; outreachStatus?: string; meetingDate?: string;
  projectId?: string; companyName?: string; contactName?: string; contactTitle?: string;
  meetingTime?: string; meetingFollowup?: string;
};

/** Every stage past the meeting itself still counts as having happened. */
const HAPPENED = new Set(["done", "signupInitiated", "signupCompleted", "demoLinkShared",
  "firstTransactionDone", "postMeetingFollowups", "opportunity", "contractSent", "dealWon"]);

function inRange(date: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!date) return false;
  return (!from || date >= from) && (!to || date <= to);
}

/** Their calls, attributed the way the dialer attributes them — by who actually called. */
async function calling(email: string, from: string, to: string) {
  if (!dialerConfigured()) return null;
  const all: DialerCall[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await listCalls({ page, pageSize: 100, from: from || undefined, to: to || undefined });
    if (!res.ok) break;
    all.push(...res.data.results);
    if (!res.data.next) break;
  }
  if (all.length === 0) return { total: 0, answered: 0, unanswered: 0, minutes: 0 };
  const owners = await ownersForCalls(all);
  const mine = all.filter((c) => {
    const owner = owners[String(c.call_id || c.id || "")];
    return (owner?.email || (c.creator || "").toLowerCase()) === email;
  });
  let answered = 0;
  // `call_duration` is already minutes, fractional — the dashboard sums it straight into
  // its `durationMinutes`. Treating it as seconds turned 47 answered calls into 1 minute
  // of talk time.
  let minutes = 0;
  let last = "";
  for (const c of mine) {
    // A recording is the honest signal that somebody picked up — see the dashboard route.
    if (String(c.recording_url || "").trim() || /^answer/i.test(c.status || "") || (Number(c.call_duration) || 0) > 0) answered += 1;
    minutes += Number(c.call_duration) || 0;
    const d = parseDialerTs(c.call_start_time);
    if (d) { const iso = d.toISOString(); if (iso > last) last = iso; }
  }
  return {
    total: mine.length, answered, unanswered: mine.length - answered,
    minutes: Math.round(minutes), lastCallAt: last || "",
  };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  const email = (sp.get("email") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Sign in to see the leaderboard." }, { status: 401 });
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  await connectDB();
  const role = actor === SUPERADMIN_EMAIL
    ? "superadmin"
    : (await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>())?.role || "";
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Not available for this account." }, { status: 403 });
  }

  const squad = SQUADS.find((s) => s.members.some((m) => m.email === email));
  const member = squad?.members.find((m) => m.email === email);
  if (!squad || !member) return NextResponse.json({ error: "Not on a leaderboard." }, { status: 404 });

  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();

  const account = await UserModel.findOne({ email })
    .select("name email role podId avatarUrl status createdAt verified")
    .lean<{ name?: string; email?: string; role?: string; podId?: string; avatarUrl?: string; status?: string; createdAt?: Date; verified?: boolean } | null>();
  const pod = account?.podId
    ? await Pod.findOne({ id: account.podId }).select("name").lean<{ name?: string } | null>()
    : null;

  const projects = await Project.find(AGENCY_PROJECTS).select("id clientName").lean<Array<{ id: string; clientName?: string }>>();
  const projectName = new Map(projects.map((p) => [p.id, p.clientName || p.id]));

  // ── The meetings they own, whichever squad they are on: a data updater still has a
  //    history worth seeing, and hiding it would make half the profiles look empty.
  const index = aliasIndex(squad);
  const rows = await ClientDetail.find({ projectId: { $in: projects.map((p) => p.id) } })
    .select("salesRep meetingStatus outreachStatus meetingDate projectId companyName contactName contactTitle meetingTime meetingFollowup")
    .sort({ meetingDate: -1 })
    .lean<MeetingRow[]>();

  const mine = rows.filter((r) => index.get((r.salesRep || "").trim().toLowerCase()) === email);
  const inWindow = mine.filter((r) => inRange(r.meetingDate || "", from, to));

  const stats = { assigned: 0, happened: 0, noShow: 0, lost: 0, open: 0, cold: 0, undated: 0 };
  const byClient = new Map<string, { client: string; assigned: number; happened: number }>();
  for (const r of mine) if (!(r.meetingDate || "").trim()) stats.undated += 1;
  for (const r of inWindow) {
    stats.assigned += 1;
    const status = r.meetingStatus || "";
    const happened = HAPPENED.has(status);
    if (happened) { stats.happened += 1; if ((r.outreachStatus || "") === "coldCall") stats.cold += 1; }
    else if (status === "noShow") stats.noShow += 1;
    else if (status === "notInterested" || status === "dealLost") stats.lost += 1;
    else stats.open += 1;
    const name = projectName.get(r.projectId || "") || "—";
    const hit = byClient.get(name) || { client: name, assigned: 0, happened: 0 };
    hit.assigned += 1;
    if (happened) hit.happened += 1;
    byClient.set(name, hit);
  }

  // ── What they logged: the pipeline squad's whole score, and useful context for anyone.
  const start = from ? new Date(`${from}T00:00:00.000+05:30`) : new Date(0);
  const end = to ? new Date(`${to}T23:59:59.999+05:30`) : new Date();
  const logs = await ActivityLog.find({ actorEmail: email, ts: { $gte: start, $lte: end } })
    .select("message ts category").sort({ ts: -1 })
    .lean<Array<{ message?: string; ts?: Date; category?: string }>>();

  const work = { changes: logs.length, updates: 0, additions: 0, targets: 0, activeDays: 0 };
  const days = new Set<string>();
  const logClients = new Map<string, number>();
  for (const l of logs) {
    const msg = l.message || "";
    if (/\btargets?\b/i.test(msg)) work.targets += 1;
    else if (/\badded\b/i.test(msg)) work.additions += 1;
    else if (/\bupdated\b/i.test(msg)) work.updates += 1;
    if (l.ts) days.add(new Date(new Date(l.ts).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10));
    const client = msg.match(/\s(?:for|to)\s+([^,]+?)\s*$/i)?.[1];
    if (client) logClients.set(client.trim(), (logClients.get(client.trim()) || 0) + 1);
  }
  work.activeDays = days.size;

  const calls = await calling(email, from, to).catch(() => null);

  return NextResponse.json({
    ok: true,
    member: {
      email,
      name: account?.name || member.name,
      avatarUrl: account?.avatarUrl || "",
      role: account?.role || "",
      pod: pod?.name || "",
      status: account?.status || "",
      verified: !!account?.verified,
      joinedAt: account?.createdAt || null,
      squad: squad.key,
      squadLabel: squad.label,
    },
    stats,
    work,
    calls,
    byClient: [...byClient.values()].sort((a, b) => b.happened - a.happened || b.assigned - a.assigned),
    logClients: [...logClients.entries()].map(([client, n]) => ({ client, n })).sort((a, b) => b.n - a.n),
    meetings: inWindow.slice(0, RECENT).map((r) => ({
      company: r.companyName || "",
      contact: r.contactName || "",
      title: r.contactTitle || "",
      status: r.meetingStatus || "",
      date: r.meetingDate || "",
      time: r.meetingTime || "",
      outreach: r.outreachStatus || "",
      client: projectName.get(r.projectId || "") || "",
      followup: r.meetingFollowup || "",
    })),
    activity: logs.slice(0, RECENT).map((l) => ({
      message: l.message || "",
      category: l.category || "general",
      ts: l.ts ? new Date(l.ts).toISOString() : "",
    })),
  });
}
