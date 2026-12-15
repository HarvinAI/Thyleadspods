import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import ActivityLog from "@/lib/models/activity-log";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { scopeFor, tenancyOf } from "@/lib/tenancy";
import { companyMembers } from "@/lib/enterprise/enterprise";
import { SQUADS, aliasIndex, type Squad } from "@/lib/leaderboard-roster";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type MeetingRow = {
  salesRep?: string; meetingStatus?: string; outreachStatus?: string;
  meetingDate?: string; projectId?: string; clientName?: string;
};

type Scored = {
  email: string; name: string; avatarUrl: string; rank: number; score: number;
  stats: Record<string, number>;
  clients: number;
};

function inRange(date: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!date) return false;
  return (!from || date >= from) && (!to || date <= to);
}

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
    if (!(r.meetingDate || "").trim()) hit.stats.undated += 1;
    if (!inRange(r.meetingDate || "", from, to)) continue;
    const s = hit.stats;
    s.assigned += 1;
    if (r.projectId) hit.clients.add(r.projectId);
    const status = r.meetingStatus || "";
    const happened = ["done", "signupInitiated", "signupCompleted", "demoLinkShared",
      "firstTransactionDone", "postMeetingFollowups", "opportunity", "contractSent", "dealWon"].includes(status);
    if (happened) {
      s.happened += 1;
      if ((r.outreachStatus || "") === "coldCall") s.cold += 1;
    } else if (status === "noShow") s.noShow += 1;
    else if (status === "notInterested" || status === "dealLost" || status === "disqualified") s.lost += 1;
    else s.open += 1;
  }

  return rank(squad, acc, "happened");
}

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
    const client = msg.match(/\s(?:for|to)\s+([^,]+?)\s*$/i)?.[1];
    if (client) hit.clients.add(client.trim().toLowerCase());
    if (d.ts) hit.days.add(new Date(new Date(d.ts).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10));
  }
  for (const v of acc.values()) v.stats.activeDays = v.days.size;

  return rank(squad, acc, "changes");
}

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
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return NextResponse.json({ error: "Not available for this account." }, { status: 403 });
  }

  const from = (sp.get("from") || "").trim();
  const to = (sp.get("to") || "").trim();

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
  const active = new Set(people.map((p) => (p.email || "").toLowerCase()));
  const liveSquads = squads.map((s) => ({ ...s, members: s.members.filter((m) => active.has(m.email.toLowerCase())) }));

  const boards = await Promise.all(liveSquads.map(async (squad) => ({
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
