import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import { BillingPayment, BillingPlan, BillingSubscription, CreditPack } from "@/lib/models/billing";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { catalog, newBillingId, paymentOut, subOut } from "@/lib/billing/billing";
import { rzpKeys } from "@/lib/billing/razorpay";

export const dynamic = "force-dynamic";

const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const int = (v: unknown, min = 0, max = 100_000_000) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
const money = (v: unknown) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);

async function guard(actor: string) {
  return (await actorRole(actor)) === "superadmin";
}

export async function GET(req: NextRequest) {
  if (!(await guard(req.nextUrl.searchParams.get("actor") || ""))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const [cat, payments, subs, companies] = await Promise.all([
    catalog(false),
    BillingPayment.find({ status: { $in: ["paid", "failed"] } }).sort({ createdAt: -1 }).limit(200).lean(),
    BillingSubscription.find({ status: { $ne: "created" } }).sort({ createdAt: -1 }).limit(200).lean(),
    EnterpriseCompany.find({}).select("companyId name").lean<Array<{ companyId: string; name?: string }>>(),
  ]);
  const names = Object.fromEntries(companies.map((c) => [c.companyId, c.name || c.companyId]));
  const k = rzpKeys();
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || (host ? `https://${host}` : "");
  return NextResponse.json({
    config: { configured: k.configured, mode: k.mode, webhook: !!k.webhookSecret, webhookUrl: `${origin.replace(/\/$/, "")}/api/billing/webhook` },
    ...cat,
    payments: payments.map((p) => ({ ...paymentOut(p as Parameters<typeof paymentOut>[0]), company: names[p.companyId] || p.companyId })),
    subscriptions: subs.map((s) => ({ ...subOut(s as unknown as Parameters<typeof subOut>[0]), companyId: s.companyId, company: names[s.companyId] || s.companyId })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (!(await guard(str(body.actor)))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const action = str(body.action, 40);
  const id = str(body.id, 60);

  if (action === "save_plan") {
    const p = (body.plan || {}) as Record<string, unknown>;
    const name = str(p.name, 60);
    const price = money(p.price);
    if (!name) return NextResponse.json({ error: "Give the plan a name." }, { status: 400 });
    if (price < 1) return NextResponse.json({ error: "Price must be at least ₹1." }, { status: 400 });
    const doc = {
      name, description: str(p.description, 300), interval: p.interval === "yearly" ? "yearly" : "monthly", price,
      credits: int(p.credits), seats: int(p.seats, 0, 10_000),
      features: (Array.isArray(p.features) ? p.features : String(p.features || "").split("\n")).map((f) => str(f, 120)).filter(Boolean).slice(0, 12),
      highlight: !!p.highlight, active: p.active !== false, sort: int(p.sort, 0, 1000),
    };
    const planId = id || newBillingId("plan");
    await BillingPlan.updateOne({ id: planId }, { $set: doc, $setOnInsert: { id: planId } }, { upsert: true });
    return NextResponse.json({ ok: true, id: planId });
  }

  if (action === "save_pack") {
    const p = (body.pack || {}) as Record<string, unknown>;
    const name = str(p.name, 60);
    const price = money(p.price);
    const credits = int(p.credits);
    if (!name) return NextResponse.json({ error: "Give the pack a name." }, { status: 400 });
    if (price < 1) return NextResponse.json({ error: "Price must be at least ₹1." }, { status: 400 });
    if (credits < 1) return NextResponse.json({ error: "A pack needs at least 1 credit." }, { status: 400 });
    const packId = id || newBillingId("pack");
    await CreditPack.updateOne({ id: packId }, { $set: { name, price, credits, active: p.active !== false, sort: int(p.sort, 0, 1000) }, $setOnInsert: { id: packId } }, { upsert: true });
    return NextResponse.json({ ok: true, id: packId });
  }

  if (action === "delete_plan" || action === "delete_pack") {
    const isPlan = action === "delete_plan";
    const used = isPlan
      ? await BillingSubscription.exists({ planId: id })
      : await BillingPayment.exists({ packId: id });
    if (used) {
      if (isPlan) await BillingPlan.updateOne({ id }, { $set: { active: false } });
      else await CreditPack.updateOne({ id }, { $set: { active: false } });
      return NextResponse.json({ ok: true, archived: true });
    }
    if (isPlan) await BillingPlan.deleteOne({ id });
    else await CreditPack.deleteOne({ id });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
