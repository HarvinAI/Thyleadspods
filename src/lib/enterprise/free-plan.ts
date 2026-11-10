import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { BuildAccount, BuildRun } from "@/lib/models/build-run";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import { FREE_PLAN } from "@/lib/enterprise/pricing";
import { bumpResponses } from "@/lib/enterprise/db-response-cache";
import { UPGRADE_CODE } from "@/lib/enterprise/upgrade-event";

export type FreeGate = { runId: string; domains: Set<string>; per: number };

const TTL = 20_000;
const gates = new Map<string, { at: number; gate: FreeGate | null }>();
const plans = new Map<string, { at: number; free: boolean }>();


export async function isFreePlan(companyId: string): Promise<boolean> {
  if (!companyId) return false;
  const hit = plans.get(companyId);
  if (hit && Date.now() - hit.at < TTL) return hit.free;
  await connectDB();
  const c = await EnterpriseCompany.findOne({ companyId }).select("plan").lean<{ plan?: string } | null>();
  const free = c?.plan === "free";
  plans.set(companyId, { at: Date.now(), free });
  return free;
}

export async function freeGate(companyId: string): Promise<FreeGate | null> {
  if (!(await isFreePlan(companyId))) return null;
  const hit = gates.get(companyId);
  if (hit && Date.now() - hit.at < TTL) return hit.gate;
  const first = await BuildRun.findOne({ companyId, planCredits: { $gt: 0 } }).sort({ createdAt: 1 }).select("id").lean<{ id: string } | null>();
  let gate: FreeGate | null = null;
  if (first) {
    const top = await BuildAccount.find({ runId: first.id, excluded: "" }).sort({ score: -1, name: 1 }).limit(FREE_PLAN.previewAccounts).select("domain").lean<Array<{ domain: string }>>();
    gate = { runId: first.id, domains: new Set(top.map((a) => a.domain)), per: FREE_PLAN.previewAccounts };
  }
  if (gate) gates.set(companyId, { at: Date.now(), gate });
  return gate;
}

export function upgradeRequired(message = `You're on the free plan, which shows the first ${FREE_PLAN.previewAccounts} accounts and their leads. Upgrade your plan to see and export everything.`) {
  return NextResponse.json({ error: message, code: UPGRADE_CODE }, { status: 402 });
}

export async function startFreePlan(companyId: string) {
  await connectDB();
  await EnterpriseCompany.updateOne({ companyId }, { $set: { plan: "free" } });
  const r = await CreditWallet.updateOne({ companyId }, {
    $setOnInsert: { companyId, monthlyAllowance: 0, allowanceLeft: 0, topupLeft: FREE_PLAN.credits, periodKey: new Date().toISOString().slice(0, 7) },
  }, { upsert: true });
  if (r.upsertedCount) await CreditGrant.create({ companyId, amount: FREE_PLAN.credits, note: "Free plan credits", by: "system" });
  plans.delete(companyId);
  gates.delete(companyId);
  await bumpResponses(companyId).catch(() => undefined);
}

export async function markPaid(companyId: string) {
  if (!companyId) return;
  await connectDB();
  await EnterpriseCompany.updateOne({ companyId, plan: "free" }, { $set: { plan: "paid" } });
  plans.delete(companyId);
  gates.delete(companyId);
  await bumpResponses(companyId).catch(() => undefined);
}
