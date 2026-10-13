import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { companyMembers } from "@/lib/enterprise/enterprise";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import ProjectAccount from "@/lib/models/project-account";
import UserModel from "@/lib/models/user";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HAPPENED = new Set(["done", "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone", "postMeetingFollowups", "opportunity", "contractSent", "dealWon"]);
const OPPORTUNITY = new Set(["opportunity", "contractSent", "dealWon", "signupInitiated", "signupCompleted", "demoLinkShared", "firstTransactionDone"]);

type Meeting = {
  salesRep?: string; meetingStatus?: string; meetingDate?: string; projectId?: string; companyName?: string;
  contactName?: string; contactEmail?: string; updatedAt?: Date;
};

type Agg = { happened: number; opps: number; accounts: Set<string> };

const iso = (d: Date) => d.toISOString().slice(0, 10);

function previousWindow(from: string, to: string): { from: string; to: string } {
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  const span = Math.max(86_400_000, b - a);
  return { from: iso(new Date(a - span)), to: iso(new Date(a - 86_400_000)) };
}

const domainOf = (email?: string) => String(email || "").split("@")[1]?.toLowerCase().trim() || "";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  const now = new Date();
  const from = (sp.get("from") || iso(new Date(now.getFullYear(), now.getMonth(), 1))).slice(0, 10);
  const to = (sp.get("to") || iso(now)).slice(0, 10);
  const prev = previousWindow(from, to);
  const team = (sp.get("team") || "").trim();

  const [members, projects] = await Promise.all([
    companyMembers(me.companyId),
    Project.find({ companyId: me.companyId }).select("id clientName sdrEmail").lean<Array<{ id: string; clientName?: string; sdrEmail?: string }>>(),
  ]);
  const regions = Array.from(new Set(members.filter((m) => m.entRole === "sdr" && m.region).map((m) => m.region))).sort();
  const sdrs = members.filter((m) => m.entRole === "sdr" && m.status !== "rejected" && (!team || m.region === team || m.email === me.email));
  const projectIds = projects.map((p) => p.id).filter(Boolean);
  const ownerOfProject = new Map(projects.map((p) => [p.id, String(p.sdrEmail || "").toLowerCase()]));

  const alias = new Map<string, string>();
  for (const m of sdrs) {
    for (const a of [m.name, m.name.split(" ")[0], m.email, m.email.split("@")[0]]) {
      const k = String(a || "").trim().toLowerCase();
      if (k && !alias.has(k)) alias.set(k, m.email);
    }
  }
  const sdrSet = new Set(sdrs.map((m) => m.email));

  const meetings = projectIds.length === 0 ? [] : await ClientDetail.find({
    projectId: { $in: projectIds },
    meetingDate: { $gte: prev.from, $lte: `${to}~` },
  }).select("salesRep meetingStatus meetingDate projectId companyName contactName contactEmail updatedAt").lean<Meeting[]>();

  const blank = (): Agg => ({ happened: 0, opps: 0, accounts: new Set() });
  const cur = new Map<string, Agg>(sdrs.map((m) => [m.email, blank()]));
  const before = new Map<string, Agg>(sdrs.map((m) => [m.email, blank()]));
  const wins: Array<{ email: string; company: string; contact: string; date: string; status: string }> = [];
  const happenedDomains = new Map<string, number>();

  for (const r of meetings) {
    const rep = alias.get(String(r.salesRep || "").trim().toLowerCase()) || ownerOfProject.get(r.projectId || "") || "";
    if (!sdrSet.has(rep)) continue;
    const date = String(r.meetingDate || "").slice(0, 10);
    const inCur = date >= from && date <= to;
    const inPrev = date >= prev.from && date <= prev.to;
    const bucket = inCur ? cur.get(rep) : inPrev ? before.get(rep) : null;
    if (!bucket) continue;
    const status = r.meetingStatus || "";
    const company = String(r.companyName || "").trim();
    if (company) bucket.accounts.add(company.toLowerCase());
    if (HAPPENED.has(status)) {
      bucket.happened += 1;
      if (inCur) {
        wins.push({ email: rep, company, contact: r.contactName || "", date, status });
        const d = domainOf(r.contactEmail);
        if (d && r.projectId) happenedDomains.set(`${r.projectId}|${d}`, (happenedDomains.get(`${r.projectId}|${d}`) || 0) + 1);
      }
    }
    if (OPPORTUNITY.has(status)) bucket.opps += 1;
  }

  const snaps = projectIds.length === 0 ? [] : await CampaignSnapshot.find({ projectId: { $in: projectIds } })
    .select("localId projectId analytics positiveReplies uniqueReplies dailyReach")
    .lean<Array<{ localId: string; projectId?: string; analytics?: Record<string, unknown> | null; positiveReplies?: number; uniqueReplies?: number; dailyReach?: Array<{ date?: string; sent?: number; replied?: number }> }>>();

  const sentBy = new Map<string, { sent: number; replied: number }>();
  const touchedBy = new Map<string, number>();
  for (const s of snaps) {
    const owner = ownerOfProject.get(s.projectId || "") || "";
    if (!sdrSet.has(owner)) continue;
    const a = s.analytics || {};
    const acc = sentBy.get(owner) || { sent: 0, replied: 0 };
    acc.sent += Number(a.unique_sent_count ?? a.sent_count) || 0;
    acc.replied += Number(a.unique_reply_count ?? a.reply_count) || 0;
    sentBy.set(owner, acc);
  }

  const sdrProjects = new Map<string, string[]>();
  for (const p of projects) {
    const o = String(p.sdrEmail || "").toLowerCase();
    if (sdrSet.has(o)) sdrProjects.set(o, [...(sdrProjects.get(o) || []), p.id]);
  }
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T23:59:59Z`);
  await Promise.all(Array.from(sdrProjects.entries()).map(async ([email, ids]) => {
    const n = await ProjectAccount.countDocuments({
      projectId: { $in: ids },
      $or: [{ inCampaignAt: { $gte: start, $lte: end } }, { verifiedAt: { $gte: start, $lte: end } }],
    });
    touchedBy.set(email, n);
  }));

  const people = await UserModel.find({ email: { $in: Array.from(sdrSet) } }).select("email avatarUrl").lean<Array<{ email: string; avatarUrl?: string }>>();
  const photos = new Map(people.map((p) => [p.email.toLowerCase(), p.avatarUrl || ""]));

  const raw = sdrs.map((m) => {
    const c = cur.get(m.email)!;
    const p = before.get(m.email)!;
    const s = sentBy.get(m.email) || { sent: 0, replied: 0 };
    const accounts = Math.max(c.accounts.size, touchedBy.get(m.email) || 0);
    const reply = s.sent > 0 ? Math.round((s.replied / s.sent) * 1000) / 10 : 0;
    const trend = p.happened > 0 ? Math.round(((c.happened - p.happened) / p.happened) * 100) : c.happened > 0 ? 100 : 0;
    const oppTrend = p.opps > 0 ? Math.round(((c.opps - p.opps) / p.opps) * 100) : c.opps > 0 ? 100 : 0;
    return { email: m.email, name: m.name, region: m.region, avatarUrl: photos.get(m.email) || "", happened: c.happened, opps: c.opps, reply, accounts, trend, oppTrend };
  });

  const max = (k: "happened" | "opps" | "reply" | "accounts") => Math.max(1, ...raw.map((r) => r[k]));
  const rows = raw.map((r) => ({
    ...r,
    activity: Math.round(
      100 * (0.45 * (r.happened / max("happened")) + 0.25 * (r.opps / max("opps")) + 0.15 * (r.accounts / max("accounts")) + 0.15 * (r.reply / max("reply"))),
    ),
  }));

  const nameById = new Map((await ClientCampaign.find({ id: { $in: snaps.map((s) => s.localId) } }).select("id name").lean<Array<{ id: string; name?: string }>>())
    .map((c) => [c.id, c.name || ""]));
  const topCampaigns = snaps
    .map((s) => ({ name: nameById.get(s.localId) || String((s.analytics || {}).name || ""), positive: Number(s.positiveReplies) || Number((s.analytics || {}).positive_reply_count) || 0 }))
    .filter((c) => c.name && c.positive > 0)
    .sort((a, b) => b.positive - a.positive)
    .slice(0, 3);

  const industries = new Map<string, number>();
  if (happenedDomains.size > 0) {
    const keys = Array.from(happenedDomains.keys()).slice(0, 500).map((k) => { const [projectId, domain] = k.split("|"); return { projectId, domain }; });
    const accts = await ProjectAccount.find({ $or: keys }).select("projectId domain extras").lean<Array<{ projectId: string; domain: string; extras?: Record<string, unknown> }>>();
    for (const a of accts) {
      const ex = a.extras || {};
      const key = Object.keys(ex).find((k) => /industry/i.test(k));
      const ind = key ? String(ex[key] || "").trim() : "";
      if (!ind) continue;
      industries.set(ind, (industries.get(ind) || 0) + (happenedDomains.get(`${a.projectId}|${a.domain}`) || 0));
    }
  }
  const topIndustries = Array.from(industries.entries()).map(([name, meetings]) => ({ name, meetings })).sort((a, b) => b.meetings - a.meetings).slice(0, 3);

  const myWins = wins.filter((w) => w.email === me.email).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  return NextResponse.json({
    ok: true,
    me: { email: me.email, name: me.name },
    from, to, prev,
    teams: regions,
    rows,
    recentWins: myWins.map(({ company, contact, date, status }) => ({ company, contact, date, status })),
    myHappened: cur.get(me.email)?.happened ?? 0,
    topCampaigns,
    topIndustries,
  });
}
