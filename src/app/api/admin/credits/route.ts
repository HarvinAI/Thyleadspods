import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import { walletOf } from "@/lib/enterprise/reveal";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { markPaid, startFreePlan } from "@/lib/enterprise/free-plan";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if ((await actorRole(req.nextUrl.searchParams.get("actor") || "")) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const companies = await EnterpriseCompany.find({}).select("companyId name plan").lean<Array<{ companyId: string; name?: string; plan?: string }>>();
  const rows = await Promise.all(companies.map(async (c) => ({ companyId: c.companyId, name: c.name || c.companyId, plan: c.plan === "free" ? "free" : "paid", ...(await walletOf(c.companyId)) })));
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
    await CreditWallet.updateOne({ companyId }, { $set: { monthlyAllowance: n, allowanceLeft: Math.max(0, n - used) } });
    if (n > 0) await markPaid(companyId);
  }
  if (body.plan === "paid") await markPaid(companyId);
  if (body.plan === "free") await startFreePlan(companyId);
  const add = Math.round(Number(body.add) || 0);
  if (add) {
    await CreditWallet.updateOne({ companyId }, { $inc: { topupLeft: add } });
    await CreditGrant.create({ companyId, amount: add, note: String(body.note || ""), by: actor });
  }
  const plan = (await EnterpriseCompany.findOne({ companyId }).select("plan").lean<{ plan?: string } | null>())?.plan === "free" ? "free" : "paid";
  return NextResponse.json({ ok: true, plan, wallet: await walletOf(companyId) });
}
