import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import OtpModel from "@/lib/models/otp";


export type ChallengeType = "verify" | "reset" | "login" | "mailbox";

const TTL_MS = 10 * 60 * 1000;

export const MAX_ATTEMPTS = 5;

export type Challenge = { otp: string; token: string; expiresAt: Date };

export async function createChallenge(email: string, type: ChallengeType): Promise<Challenge> {
  await connectDB();
  const e = String(email || "").trim().toLowerCase();
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_MS);

  await OtpModel.deleteMany({ email: e, type });
  await OtpModel.create({ email: e, otp, type, token, attempts: 0, expiresAt });
  return { otp, token, expiresAt };
}

export type ConsumeResult =
  | { ok: true; email: string; type: ChallengeType }
  | { ok: false; reason: "invalid" | "expired" | "locked" };

export async function consumeByCode(email: string, otp: string, type: ChallengeType): Promise<ConsumeResult> {
  await connectDB();
  const e = String(email || "").trim().toLowerCase();
  const code = String(otp || "").trim();
  if (!e || !code) return { ok: false, reason: "invalid" };

  const rec = await OtpModel.findOne({ email: e, type }).lean<{
    otp?: string; attempts?: number; expiresAt?: Date;
  } | null>();
  if (!rec) return { ok: false, reason: "invalid" };
  if (!rec.expiresAt || new Date(rec.expiresAt).getTime() <= Date.now()) {
    await OtpModel.deleteMany({ email: e, type });
    return { ok: false, reason: "expired" };
  }
  if ((rec.attempts || 0) >= MAX_ATTEMPTS) {
    await OtpModel.deleteMany({ email: e, type });
    return { ok: false, reason: "locked" };
  }

  if (rec.otp !== code) {
    const after = await OtpModel.findOneAndUpdate(
      { email: e, type },
      { $inc: { attempts: 1 } },
      { new: true },
    ).lean<{ attempts?: number } | null>();
    if ((after?.attempts || 0) >= MAX_ATTEMPTS) {
      await OtpModel.deleteMany({ email: e, type });
      return { ok: false, reason: "locked" };
    }
    return { ok: false, reason: "invalid" };
  }

  await OtpModel.deleteMany({ email: e, type });
  return { ok: true, email: e, type };
}

export async function consumeByToken(token: string): Promise<ConsumeResult> {
  await connectDB();
  const t = String(token || "").trim();
  if (!t) return { ok: false, reason: "invalid" };

  const rec = await OtpModel.findOne({ token: t }).lean<{
    email?: string; type?: string; expiresAt?: Date;
  } | null>();
  if (!rec || !rec.email || !rec.type) return { ok: false, reason: "invalid" };
  if (!rec.expiresAt || new Date(rec.expiresAt).getTime() <= Date.now()) {
    await OtpModel.deleteOne({ token: t });
    return { ok: false, reason: "expired" };
  }

  await OtpModel.deleteMany({ email: rec.email, type: rec.type });
  return { ok: true, email: rec.email, type: rec.type as ChallengeType };
}

export function magicLinkUrl(token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (!base) return "";
  return `${base}/auth/magic?token=${encodeURIComponent(token)}`;
}
