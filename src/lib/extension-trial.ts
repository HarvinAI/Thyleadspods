import type { NextRequest } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExtensionTrial from "@/lib/models/extension-trial";
import { CreditWallet } from "@/lib/models/reveal-credits";
import { housekeep } from "@/lib/enterprise/wallet";

export const TRIAL_COMPANY = "harvin_extension_free";
export const TRIAL_LIMITS = { searches: 10, emails: 5, phones: 2 } as const;
const IP_FACTOR = 3;

export type TrialKind = keyof typeof TRIAL_LIMITS;
const KEYS: Record<TrialKind, "searchKeys" | "emailKeys" | "phoneKeys"> = { searches: "searchKeys", emails: "emailKeys", phones: "phoneKeys" };

export function trialDevice(req: NextRequest): string {
  const d = (req.headers.get("x-harvin-device") || "").trim();
  return /^[a-f0-9-]{32,40}$/i.test(d) ? d.toLowerCase() : "";
}

function clientIp(req: NextRequest): string {
  const fwd = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return fwd || req.headers.get("x-real-ip") || "unknown";
}

const holders = (req: NextRequest, device: string) => [{ holder: `dev:${device}`, factor: 1 }, { holder: `ip:${clientIp(req)}`, factor: IP_FACTOR }];

export type TrialUsage = { searches: number; emails: number; phones: number; searchKeys: string[]; emailKeys: string[]; phoneKeys: string[] };

export async function trialUsage(device: string): Promise<TrialUsage> {
  await connectDB();
  const d = await ExtensionTrial.findOne({ holder: `dev:${device}` }).lean<TrialUsage | null>();
  return { searches: d?.searches || 0, emails: d?.emails || 0, phones: d?.phones || 0, searchKeys: d?.searchKeys || [], emailKeys: d?.emailKeys || [], phoneKeys: d?.phoneKeys || [] };
}

export async function takeTrial(req: NextRequest, device: string, kind: TrialKind, key: string): Promise<"ok" | "already" | "exhausted"> {
  await connectDB();
  const field = KEYS[kind];
  const mine = await ExtensionTrial.findOne({ holder: `dev:${device}`, [field]: key }).select("_id").lean();
  if (mine) return "already";
  const taken: string[] = [];
  for (const h of holders(req, device)) {
    const limit = TRIAL_LIMITS[kind] * h.factor;
    await ExtensionTrial.updateOne({ holder: h.holder }, { $setOnInsert: { holder: h.holder } }, { upsert: true }).catch(() => undefined);
    const r = await ExtensionTrial.updateOne(
      { holder: h.holder, [kind]: { $lt: limit }, [field]: { $ne: key } },
      { $inc: { [kind]: 1 }, $addToSet: { [field]: key }, $set: { updatedAt: new Date() } },
    );
    if (r.modifiedCount !== 1) {
      for (const t of taken) await ExtensionTrial.updateOne({ holder: t }, { $inc: { [kind]: -1 }, $pull: { [field]: key } });
      return "exhausted";
    }
    taken.push(h.holder);
  }
  return "ok";
}

export async function giveBackTrial(req: NextRequest, device: string, kind: TrialKind, key: string) {
  await connectDB();
  const field = KEYS[kind];
  for (const h of holders(req, device)) await ExtensionTrial.updateOne({ holder: h.holder, [field]: key }, { $inc: { [kind]: -1 }, $pull: { [field]: key } });
}

export async function ensureTrialWallet() {
  await connectDB();
  await housekeep(TRIAL_COMPANY);
  await CreditWallet.updateOne({ companyId: TRIAL_COMPANY }, { $max: { freeReveals: 1_000_000_000 } }, { upsert: true });
}

export function trialSummary(u: TrialUsage) {
  return {
    searches: { used: u.searches, limit: TRIAL_LIMITS.searches },
    emails: { used: u.emails, limit: TRIAL_LIMITS.emails },
    phones: { used: u.phones, limit: TRIAL_LIMITS.phones },
  };
}
