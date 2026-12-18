import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import { CreditGrant, CreditWallet } from "@/lib/models/reveal-credits";
import { availableFor, recordSpend, releaseFor, reserveFor, scopeFor, type SpendMeta } from "@/lib/enterprise/credit-allocation";

export const DEFAULT_ALLOWANCE = 500;

export const periodKey = (d = new Date()) => d.toISOString().slice(0, 7);

const monthsBetween = (a: string, b: string) => {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  if (!ay || !am || !by || !bm) return 99;
  return (by - ay) * 12 + (bm - am);
};

export type Lot = { id: string; source: string; credits: number; left: number; expiresAt: Date };

type WalletDoc = {
  monthlyAllowance: number; periodKey: string; allowanceLeft: number; topupLeft: number; rolloverLeft?: number;
  cycle?: "calendar" | "billing"; freeReveals?: number; lots?: Lot[]; rev?: number;
};

export type Parts = { rollover: number; allowance: number; topup: number; lots: Array<{ id: string; n: number }> };

export type SpendResult = { ok: boolean; fromAllowance: number; fromTopup: number; parts: Parts };

const NO_PARTS: Parts = { rollover: 0, allowance: 0, topup: 0, lots: [] };

const liveLots = (w: WalletDoc | null, now = Date.now()) =>
  (w?.lots || []).filter((l) => l.left > 0 && new Date(l.expiresAt).getTime() > now).sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

const revFilter = (w: WalletDoc) => (w.rev ? w.rev : { $in: [null, 0] });

async function readWallet(companyId: string): Promise<WalletDoc | null> {
  return CreditWallet.findOne({ companyId }).lean<WalletDoc | null>();
}

export async function housekeep(companyId: string): Promise<WalletDoc | null> {
  await connectDB();
  const key = periodKey();
  let w = await readWallet(companyId);
  if (!w) {
    await CreditWallet.updateOne({ companyId }, { $setOnInsert: { companyId, monthlyAllowance: DEFAULT_ALLOWANCE, periodKey: key, allowanceLeft: DEFAULT_ALLOWANCE, topupLeft: 0, rolloverLeft: 0, cycle: "calendar", rev: 1 } }, { upsert: true });
    w = await readWallet(companyId);
  }
  if (!w) return null;
  const now = new Date();
  if ((w.lots || []).some((l) => new Date(l.expiresAt).getTime() <= now.getTime())) {
    await CreditWallet.updateOne({ companyId }, { $pull: { lots: { expiresAt: { $lte: now } } } });
    w = await readWallet(companyId);
  }
  if (w && w.periodKey !== key) {
    const set: Record<string, unknown> = { periodKey: key };
    if ((w.cycle || "calendar") === "calendar") {
      set.rolloverLeft = monthsBetween(w.periodKey, key) === 1 ? Math.max(0, w.allowanceLeft || 0) : 0;
      set.allowanceLeft = w.monthlyAllowance;
    }
    await CreditWallet.updateOne({ companyId, periodKey: w.periodKey }, { $set: set, $inc: { rev: 1 } });
    w = await readWallet(companyId);
  }
  return w;
}

export async function walletOf(companyId: string, actor = "") {
  const w = await housekeep(companyId);
  const allowance = w?.monthlyAllowance ?? DEFAULT_ALLOWANCE;
  const allowanceLeft = w?.allowanceLeft ?? 0;
  const rolloverLeft = w?.rolloverLeft ?? 0;
  const lots = liveLots(w);
  const lotsLeft = lots.reduce((n, l) => n + l.left, 0);
  const permanent = w?.topupLeft ?? 0;
  const teamBalance = rolloverLeft + allowanceLeft + lotsLeft + permanent;
  const [balance, scoped] = actor ? await Promise.all([availableFor(companyId, actor, teamBalance), scopeFor(companyId, actor)]) : [teamBalance, "" as const];
  return {
    monthlyAllowance: allowance, allowanceLeft, rolloverLeft, topupLeft: lotsLeft + permanent, permanentLeft: permanent, packsLeft: lotsLeft,
    lots: lots.map((l) => ({ id: l.id, source: l.source, credits: l.credits, left: l.left, expiresAt: new Date(l.expiresAt).toISOString() })),
    freeReveals: w?.freeReveals ?? 0, cycle: w?.cycle || "calendar", balance, teamBalance, scoped, periodKey: periodKey(),
  };
}

function plan(w: WalletDoc, amount: number): Parts | null {
  let need = amount;
  const take = (have: number) => { const n = Math.min(Math.max(0, have), need); need -= n; return n; };
  const rollover = take(w.rolloverLeft || 0);
  const allowance = take(w.allowanceLeft || 0);
  const lots: Parts["lots"] = [];
  for (const l of liveLots(w)) { if (need <= 0) break; const n = take(l.left); if (n > 0) lots.push({ id: l.id, n }); }
  const topup = take(w.topupLeft || 0);
  if (need > 1e-9) return null;
  return { rollover, allowance, topup, lots };
}

const sumLots = (p: Parts) => p.lots.reduce((n, l) => n + l.n, 0);

export async function spendTeam(companyId: string, amount: number): Promise<SpendResult> {
  const fail: SpendResult = { ok: false, fromAllowance: 0, fromTopup: 0, parts: NO_PARTS };
  for (let i = 0; i < 25; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 10 + Math.random() * 40 * Math.min(i, 6)));
    const w = await housekeep(companyId);
    if (!w) return fail;
    const p = plan(w, amount);
    if (!p) return fail;
    const inc: Record<string, number> = { rev: 1 };
    if (p.rollover) inc.rolloverLeft = -p.rollover;
    if (p.allowance) inc.allowanceLeft = -p.allowance;
    if (p.topup) inc.topupLeft = -p.topup;
    const arrayFilters: Array<Record<string, unknown>> = [];
    p.lots.forEach((l, j) => { inc[`lots.$[l${j}].left`] = -l.n; arrayFilters.push({ [`l${j}.id`]: l.id }); });
    const r = await CreditWallet.updateOne({ companyId, periodKey: w.periodKey, rev: revFilter(w) }, { $inc: inc }, arrayFilters.length ? { arrayFilters } : {});
    if (r.modifiedCount === 1) return { ok: true, fromAllowance: p.rollover + p.allowance, fromTopup: p.topup + sumLots(p), parts: p };
  }
  return fail;
}

export function shortMessage(w: { balance: number; teamBalance: number; scoped: "member" | "head" | "" }, need: number, what: string): string {
  const have = Math.max(0, Math.floor(w.balance));
  if (w.scoped === "member") return `${what} needs ${need} credits and you have ${have.toLocaleString()} of the credits your admin assigned you. Ask your admin to assign more in Settings > Credits.`;
  if (w.scoped === "head" && w.teamBalance > w.balance) return `${what} needs ${need} credits and you have ${have.toLocaleString()} left; the rest of your team's ${Math.floor(w.teamBalance).toLocaleString()} credits are assigned to members. Lower their share in Settings > Credits or buy more.`;
  return `${what} needs ${need} credits and you have ${have.toLocaleString()} left.`;
}

export async function spend(companyId: string, amount: number, actor = "", meta?: SpendMeta): Promise<SpendResult> {
  const none: SpendResult = { ok: false, fromAllowance: 0, fromTopup: 0, parts: NO_PARTS };
  if (!(await reserveFor(companyId, actor, amount, (await walletOf(companyId)).teamBalance))) return none;
  const paid = await spendTeam(companyId, amount);
  if (!paid.ok) await releaseFor(companyId, actor, amount);
  else await recordSpend(companyId, actor, amount, periodKey(), meta);
  return paid;
}

export async function spendExactly(companyId: string, amount: number, actor = "", meta?: SpendMeta): Promise<SpendResult> {
  if (amount <= 0) return { ok: true, fromAllowance: 0, fromTopup: 0, parts: NO_PARTS };
  return spend(companyId, amount, actor, meta);
}

export async function spendUpTo(companyId: string, amount: number, actor = "", meta?: SpendMeta): Promise<number> {
  if (amount <= 0) return 0;
  for (let i = 0; i < 4; i++) {
    const w = await walletOf(companyId, actor);
    const n = Math.min(amount, w.balance);
    if (n <= 0) return 0;
    const s = await spend(companyId, n, actor, meta);
    if (s.ok) return n;
  }
  return 0;
}

export async function refundParts(companyId: string, parts: Parts | null | undefined, legacy: { fromAllowance: number; fromTopup: number }, actor = "") {
  await connectDB();
  const p: Parts = parts && (parts.rollover || parts.allowance || parts.topup || parts.lots?.length)
    ? parts
    : { rollover: 0, allowance: legacy.fromAllowance || 0, topup: legacy.fromTopup || 0, lots: [] };
  const total = p.rollover + p.allowance + p.topup + sumLots(p);
  if (total <= 0) return;
  const inc: Record<string, number> = {};
  if (p.rollover) inc.rolloverLeft = p.rollover;
  if (p.allowance) inc.allowanceLeft = p.allowance;
  if (p.topup) inc.topupLeft = p.topup;
  if (Object.keys(inc).length) await CreditWallet.updateOne({ companyId }, { $inc: inc });
  for (const l of p.lots || []) await CreditWallet.updateOne({ companyId, "lots.id": l.id }, { $inc: { "lots.$.left": l.n } });
  await releaseFor(companyId, actor, total);
  await recordSpend(companyId, actor, -total, periodKey(), { feature: "Refund", action: "Refund" });
}

export async function refundCredits(companyId: string, fromAllowance: number, fromTopup: number, actor = "", parts?: Parts | null) {
  if (fromAllowance > 0 || fromTopup > 0 || parts) await refundParts(companyId, parts, { fromAllowance, fromTopup }, actor);
}

export async function addLot(companyId: string, opts: { source: string; credits: number; expiresAt: Date; note: string; by: string }) {
  await housekeep(companyId);
  const lot: Lot = { id: `lot_${crypto.randomBytes(6).toString("hex")}`, source: opts.source, credits: opts.credits, left: opts.credits, expiresAt: opts.expiresAt };
  await CreditWallet.updateOne({ companyId }, { $push: { lots: lot }, $inc: { rev: 1 } });
  await CreditGrant.create({ companyId, amount: opts.credits, note: opts.note, by: opts.by });
  return lot;
}

export async function setBillingAllowance(companyId: string, monthly: number) {
  const w = await housekeep(companyId);
  const carry = w && (w.cycle || "calendar") === "billing" ? Math.max(0, w.allowanceLeft || 0) : 0;
  await CreditWallet.updateOne({ companyId }, { $set: { monthlyAllowance: monthly, allowanceLeft: monthly, rolloverLeft: carry, cycle: "billing", periodKey: periodKey() }, $inc: { rev: 1 } });
}

export async function setCalendarAllowance(companyId: string, monthly: number) {
  const w = await housekeep(companyId);
  await CreditWallet.updateOne({ companyId }, {
    $set: { monthlyAllowance: monthly, allowanceLeft: Math.min(Math.max(0, w?.allowanceLeft ?? 0), monthly), cycle: "calendar", periodKey: periodKey() },
    $inc: { rev: 1 },
  });
}

export async function takeFreeReveal(companyId: string): Promise<boolean> {
  const r = await CreditWallet.updateOne({ companyId, freeReveals: { $gt: 0 } }, { $inc: { freeReveals: -1 } });
  return r.modifiedCount === 1;
}

export async function returnFreeReveal(companyId: string) {
  await CreditWallet.updateOne({ companyId }, { $inc: { freeReveals: 1 } });
}
