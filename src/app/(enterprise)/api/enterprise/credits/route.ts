import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { walletOf } from "@/lib/enterprise/reveal";
import { CreditGrant, RevealRecord } from "@/lib/models/reveal-credits";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const wallet = await walletOf(me.companyId);
  const since = new Date(`${wallet.periodKey}-01T00:00:00.000Z`);
  const scope = me.entRole === "ent_admin" ? { companyId: me.companyId } : { companyId: me.companyId, actor: me.email };
  const [recent, used, grants] = await Promise.all([
    RevealRecord.find({ ...scope, status: { $in: ["revealed", "pending"] } }).sort({ updatedAt: -1 }).limit(100)
      .select("kind status value credits source actor name title company updatedAt").lean(),
    RevealRecord.aggregate([
      { $match: { companyId: me.companyId, status: { $in: ["revealed", "pending"] }, updatedAt: { $gte: since } } },
      { $group: { _id: { kind: "$kind", actor: "$actor" }, credits: { $sum: "$credits" }, count: { $sum: 1 } } },
    ]),
    me.entRole === "ent_admin" ? CreditGrant.find({ companyId: me.companyId }).sort({ createdAt: -1 }).limit(20).lean() : Promise.resolve([]),
  ]);
  return NextResponse.json({ wallet, recent, used, grants });
}
