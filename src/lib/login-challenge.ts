import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import OtpModel from "@/lib/models/otp";

/**
 * The pending half of a sign-in, and the only place that decides when it opens.
 *
 * Three routes used to reason about the emailed code independently — one minted it, one
 * checked it, and nothing counted how often it had been checked. Keeping the lifecycle in
 * one module is what lets the code and the link be two doors into the same challenge, and
 * what makes "how many wrong guesses is too many" a single answer rather than a per-route
 * opinion.
 */

export type ChallengeType = "verify" | "reset" | "login" | "mailbox";

/** Ten minutes, matching what the email tells people. */
const TTL_MS = 10 * 60 * 1000;

/**
 * How many wrong guesses a challenge survives.
 *
 * Six digits is a million possibilities, and a million guesses against an endpoint that
 * counts nothing is an afternoon's work — the time limit alone was never the whole
 * defence. Five is generous for anyone typing a code off their own screen and useless to
 * anyone enumerating it.
 */
export const MAX_ATTEMPTS = 5;

export type Challenge = { otp: string; token: string; expiresAt: Date };

/**
 * Start a challenge, replacing any earlier one of the same kind.
 *
 * Replacing rather than adding matters: two live codes for one address would mean the
 * attempt cap could be dodged by simply asking for another email.
 */
export async function createChallenge(email: string, type: ChallengeType): Promise<Challenge> {
  await connectDB();
  const e = String(email || "").trim().toLowerCase();
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  // 256 bits. The code is short because a person retypes it; the token is not, because
  // clicking the link is the whole authentication and it must not be guessable.
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TTL_MS);

  await OtpModel.deleteMany({ email: e, type });
  await OtpModel.create({ email: e, otp, type, token, attempts: 0, expiresAt });
  return { otp, token, expiresAt };
}

export type ConsumeResult =
  | { ok: true; email: string; type: ChallengeType }
  | { ok: false; reason: "invalid" | "expired" | "locked" };

/**
 * Spend a challenge by its code.
 *
 * A wrong guess is recorded before anything else, so the count survives however the
 * request ends. Once the cap is reached the record is destroyed rather than merely
 * refused — leaving it alive would let the attacker keep the window open by guessing, and
 * the person it belongs to can always ask for a new email.
 */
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

/**
 * Spend a challenge by its link.
 *
 * No attempt counter here on purpose: a 256-bit token is not guessed, it is either held or
 * it is not, and counting failures would only give an attacker a way to lock somebody out
 * by spraying tokens at the endpoint.
 */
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

  // Single use, and it closes the code alongside it — they were always one sign-in.
  await OtpModel.deleteMany({ email: rec.email, type: rec.type });
  return { ok: true, email: rec.email, type: rec.type as ChallengeType };
}

/**
 * Where the link in the email points.
 *
 * Built from the configured app URL rather than the request, so a link minted by a worker
 * or a background job cannot end up pointing at whatever host happened to make the call.
 */
export function magicLinkUrl(token: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (!base) return "";
  return `${base}/auth/magic?token=${encodeURIComponent(token)}`;
}
