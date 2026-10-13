import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import Opportunity from "@/lib/models/opportunity";
import { canAdministerCompany } from "@/lib/enterprise/enterprise";
import { countsAsAchieved } from "@/lib/client-data";
import { isMonthKey, loadCompanyTargets, monthKeyOf, monthStart, setMonthTarget, shiftMonth } from "@/lib/enterprise/member-targets";

export const dynamic = "force-dynamic";

type Member = { email: string; name?: string; entRole?: string; region?: string; monthlyTarget?: number; aeInactive?: boolean; status?: string };

async function companyMembers(companyId: string): Promise<Member[]> {
  const rows = await UserModel.find({ companyId, accountType: "enterprise", entRole: { $in: ["sdr", "ae"] } })
    .select("email name entRole region monthlyTarget aeInactive status")
    .sort({ entRole: -1, name: 1 })
    .lean<Member[]>();
  return rows.filter((r) => !r.aeInactive && r.status !== "rejected");
}

async function achievedFor(companyId: string, months: string[]) {
  const from = monthStart(months[0]);
  const to = monthStart(shiftMonth(months[months.length - 1], 1));
  const fromKey = `${months[0]}-01`;
  const toKey = `${shiftMonth(months[months.length - 1], 1)}-01`;
  const projects = await Project.find({ companyId }).select("id clientName sdrEmail")
    .lean<Array<{ id: string; clientName?: string; sdrEmail?: string }>>();
  const projectIds = projects.map((p) => p.id);
  const sdrOfProject = new Map(projects.map((p) => [p.id, String(p.sdrEmail || "").toLowerCase()]));
  const [meetings, won] = await Promise.all([
    projectIds.length
      ? ClientDetail.find({ projectId: { $in: projectIds }, meetingDate: { $gte: fromKey, $lt: toKey } })
        .select("projectId clientName meetingDate meetingStatus assignedAe")
        .lean<Array<{ projectId: string; clientName?: string; meetingDate?: string; meetingStatus?: string; assignedAe?: string }>>()
      : Promise.resolve([]),
    Opportunity.find({ companyId, stage: "closed_won", closedAt: { $gte: from, $lt: to } })
      .select("ownerEmail amount closedAt").lean<Array<{ ownerEmail: string; amount?: number; closedAt?: Date }>>(),
  ]);
  const out = new Map<string, { meetings: number; revenue: number }>();
  const bump = (email: string, month: string, field: "meetings" | "revenue", by: number) => {
    const k = `${email}|${month}`;
    const cur = out.get(k) || { meetings: 0, revenue: 0 };
    cur[field] += by;
    out.set(k, cur);
  };
  for (const m of meetings) {
    if (!countsAsAchieved(String(m.meetingStatus || ""), m.clientName, m.projectId)) continue;
    const month = String(m.meetingDate || "").slice(0, 7);
    const sdr = sdrOfProject.get(m.projectId);
    if (sdr) bump(sdr, month, "meetings", 1);
    const ae = String(m.assignedAe || "").toLowerCase();
    if (ae) bump(ae, month, "meetings", 1);
  }
  for (const o of won) {
    if (!o.closedAt) continue;
    bump(String(o.ownerEmail || "").toLowerCase(), monthKeyOf(new Date(o.closedAt)), "revenue", Number(o.amount) || 0);
  }
  return out;
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const admin = await canAdministerCompany(actor);
  if (!admin) return NextResponse.json({ error: "Only the Head of SDR can manage targets" }, { status: 403 });
  const raw = (req.nextUrl.searchParams.get("month") || "").trim();
  const month = isMonthKey(raw) ? raw : monthKeyOf();
  const prev = shiftMonth(month, -1);
  const current = monthKeyOf();
  await connectDB();
  const members = await companyMembers(admin.companyId);
  const [targets, achieved] = await Promise.all([
    loadCompanyTargets(admin.companyId, [prev, month]),
    achievedFor(admin.companyId, [prev, month]),
  ]);
  const rows = members.map((m) => {
    const email = String(m.email || "").toLowerCase();
    const mine = targets.get(email);
    const fallback = month === current ? Number(m.monthlyTarget) || 0 : 0;
    const t = mine?.get(month);
    const p = mine?.get(prev);
    return {
      email,
      name: m.name || email.split("@")[0],
      role: m.entRole === "ae" ? "ae" : "sdr",
      region: m.region || "",
      target: { meetings: t ? t.meetings : fallback, revenue: t ? t.revenue : 0, set: !!t || fallback > 0 },
      achieved: achieved.get(`${email}|${month}`) || { meetings: 0, revenue: 0 },
      previous: {
        target: { meetings: p ? p.meetings : 0, revenue: p ? p.revenue : 0, set: !!p },
        achieved: achieved.get(`${email}|${prev}`) || { meetings: 0, revenue: 0 },
      },
    };
  });
  return NextResponse.json({ month, prevMonth: prev, currentMonth: current, members: rows });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as { actor?: string; month?: string; targets?: Array<{ email?: string; meetings?: unknown; revenue?: unknown }> };
  const actor = String(body.actor || "").toLowerCase().trim();
  const admin = await canAdministerCompany(actor);
  if (!admin) return NextResponse.json({ error: "Only the Head of SDR can manage targets" }, { status: 403 });
  const month = String(body.month || "").trim();
  if (!isMonthKey(month)) return NextResponse.json({ error: "Pick a month" }, { status: 400 });
  if (month < shiftMonth(monthKeyOf(), -12)) return NextResponse.json({ error: "That month is too far in the past" }, { status: 400 });
  const items = Array.isArray(body.targets) ? body.targets.slice(0, 200) : [];
  if (!items.length) return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  await connectDB();
  const members = new Map((await companyMembers(admin.companyId)).map((m) => [String(m.email || "").toLowerCase(), m]));
  const saved: string[] = [];
  const errors: Array<{ email: string; error: string }> = [];
  for (const it of items) {
    const email = String(it.email || "").toLowerCase().trim();
    const m = members.get(email);
    if (!m) { errors.push({ email, error: "Not an SDR or AE in your company" }); continue; }
    const meetings = Number(it.meetings);
    const revenue = it.revenue === undefined || it.revenue === "" ? 0 : Number(it.revenue);
    if (!Number.isFinite(meetings) || meetings < 0 || meetings > 10000) { errors.push({ email, error: "Meetings must be 0 or more" }); continue; }
    if (!Number.isFinite(revenue) || revenue < 0) { errors.push({ email, error: "Revenue must be 0 or more" }); continue; }
    await setMonthTarget({
      companyId: admin.companyId, email, month, role: m.entRole === "ae" ? "ae" : "sdr",
      meetings: Math.round(meetings), revenue: m.entRole === "ae" ? Math.round(revenue) : 0, by: admin.email,
    });
    saved.push(email);
  }
  return NextResponse.json({ ok: errors.length === 0, saved, errors }, { status: saved.length ? 200 : 400 });
}
