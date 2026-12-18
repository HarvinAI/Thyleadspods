import UserModel from "@/lib/models/user";
import { CreditAllocation, CreditSpend, CreditWallet } from "@/lib/models/reveal-credits";

export type Allocation = { email: string; allocated: number; used: number };
export type AllocationState = { on: boolean; allocs: Allocation[] };

const leftOf = (a: Allocation) => Math.max(0, (a.allocated || 0) - (a.used || 0));

export async function allocationState(companyId: string): Promise<AllocationState> {
  const w = await CreditWallet.findOne({ companyId }).select("allocationOn").lean<{ allocationOn?: boolean } | null>();
  if (!w?.allocationOn) return { on: false, allocs: [] };
  const [allocs, members] = await Promise.all([
    CreditAllocation.find({ companyId }).select("email allocated used").lean<Allocation[]>(),
    UserModel.find({ companyId, accountType: "enterprise", entRole: { $ne: "ent_admin" } }).select("email").lean<Array<{ email: string }>>(),
  ]);
  const current = new Set(members.map((u) => String(u.email || "").toLowerCase()));
  return { on: true, allocs: allocs.filter((a) => current.has(String(a.email || "").toLowerCase())) };
}

export function reservedOf(state: AllocationState): number {
  return state.allocs.reduce((n, a) => n + leftOf(a), 0);
}

async function isMember(companyId: string, email: string): Promise<boolean> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const u = await UserModel.findOne({ email: e, companyId }).select("entRole").lean<{ entRole?: string } | null>();
  return !!u && u.entRole !== "ent_admin";
}

export async function availableFor(companyId: string, actor: string, balance: number): Promise<number> {
  const state = await allocationState(companyId);
  if (!state.on) return balance;
  const e = String(actor || "").trim().toLowerCase();
  if (await isMember(companyId, e)) {
    const a = state.allocs.find((x) => x.email === e);
    return a ? Math.max(0, Math.min(leftOf(a), balance)) : 0;
  }
  return balance;
}

export async function scopeFor(companyId: string, actor: string): Promise<"member" | "head" | ""> {
  const state = await allocationState(companyId);
  if (!state.on || !actor) return "";
  return (await isMember(companyId, actor)) ? "member" : "head";
}

export async function reserveFor(companyId: string, actor: string, amount: number, balance: number): Promise<boolean> {
  if (amount <= 0) return true;
  const state = await allocationState(companyId);
  if (!state.on) return true;
  const e = String(actor || "").trim().toLowerCase();
  if (await isMember(companyId, e)) {
    const r = await CreditAllocation.updateOne(
      { companyId, email: e, $expr: { $gte: [{ $subtract: ["$allocated", "$used"] }, amount] } },
      { $inc: { used: amount } },
    );
    return r.modifiedCount === 1;
  }
  return balance >= amount;
}

export async function releaseFor(companyId: string, actor: string, amount: number): Promise<void> {
  const e = String(actor || "").trim().toLowerCase();
  if (amount <= 0 || !e) return;
  await CreditAllocation.updateOne({ companyId, email: e, used: { $gt: 0 } }, [{ $set: { used: { $max: [0, { $subtract: ["$used", amount] }] } } }], { updatePipeline: true });
}

export type SpendMeta = { feature: string; action: string; description?: string };

export async function recordSpend(companyId: string, actor: string, amount: number, periodKey: string, meta?: SpendMeta): Promise<void> {
  if (!amount) return;
  await CreditSpend.create({ companyId, actor: String(actor || "").trim().toLowerCase(), amount, periodKey, feature: meta?.feature || "", action: meta?.action || "", description: String(meta?.description || "").slice(0, 200) }).catch(() => undefined);
}

export async function spentByActor(companyId: string, periodKey: string): Promise<Map<string, number>> {
  const rows = await CreditSpend.aggregate<{ _id: string; total: number }>([
    { $match: { companyId, periodKey } },
    { $group: { _id: "$actor", total: { $sum: "$amount" } } },
  ]);
  return new Map(rows.map((r) => [r._id || "", Math.max(0, r.total)]));
}
