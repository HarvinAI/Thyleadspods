import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import ActivityLog from "@/lib/models/activity-log";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { scopeFor, tenancyOf } from "@/lib/tenancy";
import { companyMembers } from "@/lib/enterprise";
import { SQUADS, aliasIndex, type Squad } from "@/lib/leaderboard-roster";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The leaderboard, counted from the records people actually leave behind.
 *
 * Nothing here is entered for the purpose of being scored, which is the point: a meeting is
 * marked done because it happened, and an edit is logged because somebody made it. A board
 * fed by its own scoring fields measures diligence at filling in the board.
 *
 * Two squads, two different questions, so two rankings. Ranking a data updater against a
 * closer on one number would flatter one of them and insult the other.
 */

type MeetingRow = {
  salesRep?: string; meetingStatus?: string; outreachStatus?: string;
  meetingDate?: string; projectId?: string; clientName?: string;
};

type Scored = {
  email: string; name: string; avatarUrl: string; rank: number; score: number;
  stats: Record<string, number>;
  /** The clients this person's work touched in the range. */
  clients: number;
};

/**
 * Whether a meeting falls in the window being looked at.
 *
 * 215 of the 1,045 meeting rows carry no date at all, 123 of them one person's. Dropping
 * an undated row from every window silently removed a fifth of the data and took most of
 * it off one member's total, so "All time" — which is not a window — keeps everything and
 * only a real range can exclude something.
 */
function inRange(date: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!date) return false;
  // Meeting dates are stored as plain YYYY-MM-DD, so a string compare is the date compare.
  return (!from || date >= from) && (!to || date <= to);
}

/**
 * Turning a positive reply into a meeting that happened.
 *
 * Every row handed to a rep started as a reply worth following up, so the denominator is
 * simply what they were given and the numerator is what became a real meeting. Cold-call
 * meetings are counted alongside rather than as a separate board: more than one person on
 * this squad works the phone, and a rule naming one of them would be wrong the week
 * somebody else picked it up.
 */
async function meetingsBoard(squad: Squad, from: string, to: string, actor: string): Promise<Scored[]> {
  const projects = await Project.find(await scopeFor(actor)).select("id").lean<Array<{ id: string }>>();
  const ids = projects.map((p) => p.id);
  const rows = await ClientDetail.find({ projectId: { $in: ids } })
    .select("salesRep meetingStatus outreachStatus meetingDate projectId")
    .lean<MeetingRow[]>();

  const index = aliasIndex(squad);
  const acc = new Map<string, { stats: Record<string, number>; clients: Set<string> }>();
  for (const m of squad.members) {
    acc.set(m.email, {
      stats: { assigned: 0, happened: 0, noShow: 0, lost: 0, open: 0, cold: 0, undated: 0 },
      clients: new Set<string>(),
    });
  }

  for (const r of rows) {
    const email = index.get((r.salesRep || "").trim().toLowerCase());
    if (!email) continue;
    const hit = acc.get(email);
    if (!hit) continue;
    // Said out loud on the row it belongs to, so a member's total never quietly shrinks
    // because of how their meetings happen to have been recorded.
    if (!(r.meetingDate || "").trim()) hit.stats.undated += 1;
    if (!inRange(r.meetingDate || "", from, to)) continue;
    const s = hit.stats;
    s.assigned += 1;
    if (r.projectId) hit.clients.add(r.projectId);
    const status = r.meetingStatus || "";
    // Everything past "the meeting took place" still counts as having taken place —
    // a deal that later closed did not un-happen the meeting that started it.
    const happened = ["done", "signupInitiated", "signupCompleted", "demoLinkShared",
      "firstTransactionDone", "postMeetingFollowups", "opportunity", "contractSent", "dealWon"].includes(status);
    if (happened) {
      s.happened += 1;
      if ((r.outreachStatus || "") === "coldCall") s.cold += 1;
    } else if (status === "noShow") s.noShow += 1;
    else if (status === "notInterested" || status === "dealLost") s.lost += 1;
    else s.open += 1;
  }

  return rank(squad, acc, "happened");
}

/**
 * Keeping each client's pipeline and records current.
 *
 * Read from the work log, which records an entry every time one of these two adds or edits
 * a record against a client — so it is a count of work done, not of work claimed. The
 * client is parsed back out of the message because that is where it was written.
 */
async function pipelineBoard(squad: Squad, from: string, to: string): Promise<Scored[]> {
  const emails = squad.members.map((m) => m.email);
  const start = from ? new Date(`${from}T00:00:00.000+05:30`) : new Date(0);
  const end = to ? new Date(`${to}T23:59:59.999+05:30`) : new Date();
  const docs = await ActivityLog.find({ actorEmail: { $in: emails }, ts: { $gte: start, $lte: end } })
    .select("actorEmail message ts")
    .lean<Array<{ actorEmail?: string; message?: string; ts?: Date }>>();

  const acc = new Map<string, { stats: Record<string, number>; clients: Set<string>; days: Set<string> }>();
  for (const m of squad.members) {
    acc.set(m.email, {
      stats: { changes: 0, updates: 0, additions: 0, targets: 0, activeDays: 0 },
      clients: new Set<string>(), days: new Set<string>(),
    });
  }

  for (const d of docs) {
    const hit = acc.get((d.actorEmail || "").toLowerCase());
    if (!hit) continue;
    const msg = d.message || "";
    const s = hit.stats;
    if (/\btargets?\b/i.test(msg)) s.targets += 1;
    else if (/\badded\b/i.test(msg)) s.additions += 1;
    else if (/\bupdated\b/i.test(msg)) s.updates += 1;
    s.changes += 1;
    // "… for Cometchat" / "… to Onecap" — the client is the tail of the sentence.
    const client = msg.match(/\s(?:for|to)\s+([^,]+?)\s*$/i)?.[1];
    if (client) hit.clients.add(client.trim().toLowerCase());
    if (d.ts) hit.days.add(new Date(new Date(d.ts).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10));
  }
  for (const v of acc.values()) v.stats.activeDays = v.days.size;

  return rank(squad, acc, "changes");
}

/** Order by the squad's own metric, and hand out ranks that share on a tie. */
function rank(
  squad: Squad,
  acc: Map<string, { stats: Record<string, number>; clients: Set<string> }>,
  metric: string,
): Scored[] {
  const out = squad.members.map((m) => {
    const hit = acc.get(m.email);
    return {
      email: m.email, name: m.name, avatarUrl: "", rank: 0,
      score: hit?.stats[metric] || 0,
      stats: hit?.stats || {},
      clients: hit?.clients.size || 0,
    };
  });
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  // Equal work, equal rank — the next place is then skipped, as places are.
  out.forEach((r, i) => {
    r.rank = i > 0 && out[i - 1].score === r.score ? out[i - 1].rank : i + 1;
  });
  return out;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = (sp.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Sign in to see the leaderboard." }, { status: 401 });

  await connectDB();
  const role = actor === SUPERADMIN_EMAIL
    ? "superadmin"
    : (await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string } | null>())?.role || "";
  // Everyone on staff can see where they stand; a leaderboard nobody can see is a report.
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Not available for this account." }, { status: 403 });
  }

  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();

  /**
   * Faces, where we have them.
   *
   * Filled in from the account rather than stored on the board, so a photo appears the
   * moment one exists and nobody has to maintain a second copy of it. Missing is normal
   * and handled — the UI falls back to a monogram.
   */
  /**
   * Whose board this is.
   *
   * SQUADS is our own roster, written down by name. Scoping the MEETINGS by tenant was not
   * enough — the rows themselves are the roster, so a company opening the leaderboard was
   * shown a ranking of Thyleads employees with zeroes beside every name. A company gets a
   * board of its own people; the squads stay ours.
   */
  const tenancy = await tenancyOf(actor);
  let squads = SQUADS;
  if (tenancy.kind === "enterprise") {
    const team = await companyMembers(tenancy.companyId);
    squads = [{
      key: "meetings",
      label: "Meetings",
      blurb: "Turning a positive reply into a meeting that actually happened.",
      metric: "happened",
      metricLabel: "Meetings happened",
      // The name a meeting is filed under is whatever was typed into salesRep, so match on
      // the full name and the first name the way the team endpoint already does.
      members: team.map((m) => ({
        email: m.email,
        name: m.name,
        aliases: Array.from(new Set([m.name, m.name.split(" ")[0], m.email.split("@")[0]].filter(Boolean))),
      })),
    }];
  }

  const people = await UserModel.find({ email: { $in: squads.flatMap((s) => s.members.map((m) => m.email)) } })
    .select("email avatarUrl name").lean<Array<{ email?: string; avatarUrl?: string; name?: string }>>();
  const photos = new Map(people.map((p) => [(p.email || "").toLowerCase(), p.avatarUrl || ""]));

  const boards = await Promise.all(squads.map(async (squad) => ({
    key: squad.key,
    label: squad.label,
    blurb: squad.blurb,
    metric: squad.metric,
    metricLabel: squad.metricLabel,
    rows: (squad.key === "pipeline"
      ? await pipelineBoard(squad, from, to)
      : await meetingsBoard(squad, from, to, actor)
    ).map((r) => ({ ...r, avatarUrl: photos.get(r.email) || "" })),
  })));

  return NextResponse.json({ ok: true, from, to, boards });
}
