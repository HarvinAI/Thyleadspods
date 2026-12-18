import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { walletOf } from "@/lib/enterprise/reveal";
import { tierFor } from "@/lib/enterprise/free-plan";
import { allocationState, reservedOf, spentByActor } from "@/lib/enterprise/credit-allocation";
import UserModel from "@/lib/models/user";
import { CreditAllocation, CreditGrant, CreditWallet, RevealRecord } from "@/lib/models/reveal-credits";

export const dynamic = "force-dynamic";

type Member = { email: string; name?: string; entRole?: string };

async function teamOf(companyId: string, periodKey: string, teamBalance: number) {
  const [members, state, spent, allocs] = await Promise.all([
    UserModel.find({ accountType: "enterprise", companyId }).select("email name entRole").lean<Member[]>(),
    allocationState(companyId),
    spentByActor(companyId, periodKey),
    CreditAllocation.find({ companyId }).select("email allocated used").lean<Array<{ email: string; allocated: number; used: number }>>(),
  ]);
  const allocBy = new Map(allocs.map((a) => [a.email, a]));
  const reserved = reservedOf({ on: true, allocs: allocs.filter((a) => members.some((m) => m.email.toLowerCase() === a.email && m.entRole !== "ent_admin")) });
  const rows = members.map((m) => {
    const email = m.email.toLowerCase();
    const a = allocBy.get(email);
    const head = m.entRole === "ent_admin";
    return {
      email, name: m.name || email, role: head ? "head" : m.entRole || "member", head,
      allocated: head ? 0 : a?.allocated || 0, used: head ? 0 : a?.used || 0,
      left: head ? 0 : Math.max(0, (a?.allocated || 0) - (a?.used || 0)),
      spent: spent.get(email) || 0,
    };
  }).sort((x, y) => Number(y.head) - Number(x.head) || x.name.localeCompare(y.name));
  return { on: state.on, total: teamBalance, reserved, headPool: Math.max(0, teamBalance - reserved), members: rows };
}

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const wallet = await walletOf(me.companyId, me.email);
  if (req.nextUrl.searchParams.get("brief") === "1") return NextResponse.json({ wallet: { ...wallet, tier: await tierFor(me.companyId) } });
  const since = new Date(`${wallet.periodKey}-01T00:00:00.000Z`);
  const head = me.entRole === "ent_admin";
  const scope = head ? { companyId: me.companyId } : { companyId: me.companyId, actor: me.email };
  const [recent, used, grants, team] = await Promise.all([
    RevealRecord.find({ ...scope, status: { $in: ["revealed", "pending"] } }).sort({ updatedAt: -1 }).limit(100)
      .select("kind status value credits source actor name title company updatedAt").lean(),
    RevealRecord.aggregate([
      { $match: { companyId: me.companyId, status: { $in: ["revealed", "pending"] }, updatedAt: { $gte: since } } },
      { $group: { _id: { kind: "$kind", actor: "$actor" }, credits: { $sum: "$credits" }, count: { $sum: 1 } } },
    ]),
    head ? CreditGrant.find({ companyId: me.companyId }).sort({ createdAt: -1 }).limit(20).lean() : Promise.resolve([]),
    head ? teamOf(me.companyId, wallet.periodKey, wallet.teamBalance) : Promise.resolve(null),
  ]);
  return NextResponse.json({ wallet, recent, used, grants, team });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { actor?: string; action?: string; on?: boolean; allocations?: Array<{ email?: string; credits?: number }> };
  const me = await enterpriseActor(body.actor || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (me.entRole !== "ent_admin") return NextResponse.json({ error: "Only an admin can assign credits." }, { status: 403 });
  if (body.action !== "allocate") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  await connectDB();
  const wallet = await walletOf(me.companyId);
  const members = await UserModel.find({ accountType: "enterprise", companyId: me.companyId, entRole: { $ne: "ent_admin" } }).select("email").lean<Member[]>();
  const allowed = new Set(members.map((m) => m.email.toLowerCase()));
  const current = new Map((await CreditAllocation.find({ companyId: me.companyId }).select("email allocated used").lean<Array<{ email: string; allocated: number; used: number }>>()).map((a) => [a.email, a]));
  const wanted = new Map<string, number>();
  for (const a of body.allocations || []) {
    const email = String(a.email || "").trim().toLowerCase();
    if (!allowed.has(email)) continue;
    const n = Math.floor(Number(a.credits));
    if (!Number.isFinite(n) || n < 0) return NextResponse.json({ error: "Credits must be zero or more." }, { status: 400 });
    wanted.set(email, n);
  }
  const next = new Map(Array.from(current.entries()).filter(([e]) => allowed.has(e)).map(([e, a]) => [e, { allocated: a.allocated, used: a.used }]));
  for (const [email, n] of wanted) next.set(email, { allocated: (current.get(email)?.used || 0) + n, used: current.get(email)?.used || 0 });
  const reserved = Array.from(next.values()).reduce((s, a) => s + Math.max(0, a.allocated - a.used), 0);
  if (body.on !== false && reserved > wallet.teamBalance) {
    return NextResponse.json({ error: `You assigned ${reserved.toLocaleString()} credits but your team has ${Math.floor(wallet.teamBalance).toLocaleString()}. Lower some members' credits.` }, { status: 400 });
  }
  await Promise.all(Array.from(wanted.keys()).map((email) => CreditAllocation.updateOne(
    { companyId: me.companyId, email },
    { $set: { allocated: next.get(email)!.allocated, by: me.email }, $setOnInsert: { companyId: me.companyId, email, used: next.get(email)!.used } },
    { upsert: true },
  )));
  if (typeof body.on === "boolean") await CreditWallet.updateOne({ companyId: me.companyId }, { $set: { allocationOn: body.on } });
  const w = await walletOf(me.companyId, me.email);
  return NextResponse.json({ ok: true, wallet: w, team: await teamOf(me.companyId, w.periodKey, w.teamBalance) });
}
