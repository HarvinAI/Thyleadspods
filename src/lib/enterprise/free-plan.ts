import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { BuildAccount, BuildRun } from "@/lib/models/build-run";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import { FEATURE_LABEL, FREE_PLAN, PLAN_TIERS, hasFeature, minTierFor, type Feature, type TierKey } from "@/lib/enterprise/pricing";
import { bumpResponses } from "@/lib/enterprise/db-response-cache";
import { UPGRADE_CODE } from "@/lib/enterprise/upgrade-event";

export type FreeGate = { runIds: string[]; domains: Set<string>; per: number };

const TTL = 20_000;
const MAX_PREVIEW_RUNS = 60;
const gates = new Map<string, { at: number; gate: FreeGate | null }>();
const tiers = new Map<string, { at: number; tier: TierKey }>();

const TIER_KEYS = new Set<string>(PLAN_TIERS.map((t) => t.key));

export function tierFromDoc(c: { plan?: string; tier?: string } | null | undefined): TierKey {
  if (c?.plan === "free") return "free";
  if (c?.tier && TIER_KEYS.has(c.tier)) return c.tier as TierKey;
  return "enterprise";
}

export async function tierFor(companyId: string): Promise<TierKey> {
  if (!companyId) return "enterprise";
  const hit = tiers.get(companyId);
  if (hit && Date.now() - hit.at < TTL) return hit.tier;
  await connectDB();
  const c = await EnterpriseCompany.findOne({ companyId }).select("plan tier").lean<{ plan?: string; tier?: string } | null>();
  const tier = tierFromDoc(c);
  tiers.set(companyId, { at: Date.now(), tier });
  return tier;
}

export async function isFreePlan(companyId: string): Promise<boolean> {
  return (await tierFor(companyId)) === "free";
}

export async function canUse(companyId: string, f: Feature): Promise<boolean> {
  return hasFeature(await tierFor(companyId), f);
}

export function featureLocked(f: Feature, tier: TierKey) {
  const need = minTierFor(f);
  const label = FEATURE_LABEL[f];
  const message = tier === "free"
    ? `${label} isn't included on the free plan. Upgrade to ${need.name} or above to use it.`
    : `${label} is included from the ${need.name} plan. Upgrade your plan to use it.`;
  return NextResponse.json({ error: message, code: UPGRADE_CODE, feature: f, needs: need.key }, { status: 402 });
}

export async function requireFeature(companyId: string, f: Feature): Promise<NextResponse | null> {
  const tier = await tierFor(companyId);
  return hasFeature(tier, f) ? null : featureLocked(f, tier);
}

async function loadGate(companyId: string): Promise<FreeGate> {
  const runs = await BuildRun.find({ companyId }).sort({ createdAt: -1 }).limit(MAX_PREVIEW_RUNS).select("id").lean<Array<{ id: string }>>();
  const tops = await Promise.all(runs.map((r) => BuildAccount.find({ runId: r.id, excluded: "" }).sort({ score: -1, name: 1 }).limit(FREE_PLAN.previewAccounts).select("domain").lean<Array<{ domain: string }>>()));
  const domains = new Set<string>();
  for (const top of tops) for (const a of top) domains.add(a.domain);
  return { runIds: runs.map((r) => r.id), domains, per: FREE_PLAN.previewAccounts };
}

const gateLoads = new Map<string, Promise<FreeGate>>();

function refreshGate(companyId: string): Promise<FreeGate> {
  const running = gateLoads.get(companyId);
  if (running) return running;
  const p = loadGate(companyId).then((gate) => { gates.set(companyId, { at: Date.now(), gate }); return gate; }).finally(() => gateLoads.delete(companyId));
  gateLoads.set(companyId, p);
  return p;
}

export async function freeGate(companyId: string): Promise<FreeGate | null> {
  if (!(await isFreePlan(companyId))) return null;
  const hit = gates.get(companyId);
  if (hit?.gate) {
    if (Date.now() - hit.at < TTL) return hit.gate;
    const latest = await BuildRun.findOne({ companyId }).sort({ createdAt: -1 }).select("id").lean<{ id: string } | null>();
    if (latest && hit.gate.runIds[0] !== latest.id) return refreshGate(companyId);
    refreshGate(companyId).catch(() => undefined);
    return hit.gate;
  }
  return refreshGate(companyId);
}

export function upgradeRequired(message = `You're on the free plan, which shows the first ${FREE_PLAN.previewAccounts} companies of each search and their leads. Upgrade your plan to see and export everything.`) {
  return NextResponse.json({ error: message, code: UPGRADE_CODE }, { status: 402 });
}

function forget(companyId: string) {
  tiers.delete(companyId);
  gates.delete(companyId);
}

export async function startFreePlan(companyId: string) {
  await connectDB();
  await EnterpriseCompany.updateOne({ companyId }, { $set: { plan: "free", tier: "free", seats: FREE_PLAN.seats } });
  const r = await CreditWallet.updateOne({ companyId }, {
    $setOnInsert: { companyId, monthlyAllowance: 0, allowanceLeft: 0, rolloverLeft: 0, topupLeft: FREE_PLAN.credits, freeReveals: FREE_PLAN.freeReveals, cycle: "calendar", periodKey: new Date().toISOString().slice(0, 7) },
  }, { upsert: true });
  if (r.upsertedCount) await CreditGrant.create({ companyId, amount: FREE_PLAN.credits, note: "Free plan credits", by: "system" });
  forget(companyId);
  await bumpResponses(companyId).catch(() => undefined);
}

export async function setTier(companyId: string, tier: TierKey) {
  if (!companyId) return;
  await connectDB();
  const set: Record<string, unknown> = tier === "free" ? { plan: "free", tier: "free", seats: FREE_PLAN.seats } : { plan: "paid", tier };
  await EnterpriseCompany.updateOne({ companyId }, { $set: set });
  forget(companyId);
  await bumpResponses(companyId).catch(() => undefined);
}

export async function markPaid(companyId: string, tier: TierKey = "enterprise") {
  await setTier(companyId, tier);
}
