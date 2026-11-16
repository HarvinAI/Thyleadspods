import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import { walletOf } from "@/lib/enterprise/reveal";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { isFreePlan, setTier, startFreePlan, tierFromDoc } from "@/lib/enterprise/free-plan";
import { PLAN_TIERS, type TierKey } from "@/lib/enterprise/pricing";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const companies = await EnterpriseCompany.find({}).select("companyId name plan tier").lean<Array<{ companyId: string; name?: string; plan?: string; tier?: string }>>();
  const rows = await Promise.all(companies.map(async (c) => ({ companyId: c.companyId, name: c.name || c.companyId, plan: c.plan === "free" ? "free" : "paid", tier: tierFromDoc(c), ...(await walletOf(c.companyId)) })));
  return NextResponse.json({ companies: rows });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if ((await actorRole(actor)) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const companyId = String(body.companyId || "").trim();
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });
  await connectDB();
  const before = await walletOf(companyId);
  if (body.monthlyAllowance != null) {
    const n = Math.max(0, Math.round(Number(body.monthlyAllowance) || 0));
    const used = Math.max(0, before.monthlyAllowance - before.allowanceLeft);
    await CreditWallet.updateOne({ companyId }, { $set: { monthlyAllowance: n, allowanceLeft: Math.max(0, n - used) }, $inc: { rev: 1 } });
    if (n > 0 && await isFreePlan(companyId)) await setTier(companyId, "enterprise");
  }
  const tierIn = String(body.tier || "");
  if (PLAN_TIERS.some((t) => t.key === tierIn)) {
    if (tierIn === "free") await startFreePlan(companyId);
    else await setTier(companyId, tierIn as TierKey);
  }
  if (body.plan === "paid" && await isFreePlan(companyId)) await setTier(companyId, "enterprise");
  if (body.plan === "free") await startFreePlan(companyId);
  const add = Math.round(Number(body.add) || 0);
  if (add) {
    await CreditWallet.updateOne({ companyId }, { $inc: { topupLeft: add } });
    await CreditGrant.create({ companyId, amount: add, note: String(body.note || ""), by: actor });
  }
  const doc = await EnterpriseCompany.findOne({ companyId }).select("plan tier").lean<{ plan?: string; tier?: string } | null>();
  return NextResponse.json({ ok: true, plan: doc?.plan === "free" ? "free" : "paid", tier: tierFromDoc(doc), wallet: await walletOf(companyId) });
}
