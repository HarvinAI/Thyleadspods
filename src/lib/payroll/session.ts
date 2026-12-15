import { NextResponse, type NextRequest } from "next/server";
import { randomInt } from "crypto";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { sendHtmlEmail, isSmtpConfigured } from "@/lib/mailer";
import { audit, codesCol } from "@/lib/payroll/db";
import { hashCode, payrollKeyReady, sign, signatureOk } from "@/lib/payroll/crypto";

export const PAYROLL_TAB = "payroll";
export const COOKIE = "tl_payroll";
const SESSION_MS = 12 * 3600_000;
const CODE_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;

export const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });

const normEmail = (e: unknown) => String(e || "").toLowerCase().trim();

export async function canUsePayroll(email: string): Promise<boolean> {
  return !!email && (await actorTabAccess(email, PAYROLL_TAB).catch(() => false));
}

export async function sendCode(emailIn: unknown): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!payrollKeyReady()) return { ok: false, error: "Payroll isn't set up on this server yet (encryption key missing).", status: 503 };
  const email = normEmail(emailIn);
  if (!(await canUsePayroll(email))) return { ok: false, error: "You don't have access to Payroll.", status: 403 };
  const col = await codesCol();
  const recent = await col.findOne({ email, createdAt: { $gt: new Date(Date.now() - RESEND_MS) } });
  if (recent) return { ok: false, error: "A code was just sent. Wait a minute before asking for another.", status: 429 };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await col.deleteMany({ email });
  await col.insertOne({ email, hash: hashCode(email, code), attempts: 0, expiresAt: new Date(Date.now() + CODE_MS), createdAt: new Date() });
  if (!isSmtpConfigured() && process.env.NODE_ENV !== "production") {
    console.log(`[payroll] unlock code for ${email}: ${code}`);
    return { ok: true };
  }
  const sent = await sendHtmlEmail({
    to: email,
    subject: `Payroll access code: ${code}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1d1b24"><p>Your Thyleads Payroll access code is</p><p style="font-size:26px;font-weight:700;letter-spacing:6px">${code}</p><p>It expires in 10 minutes. If you didn't ask for it, someone tried to open Payroll with your email; tell Akash.</p></div>`,
  });
  if (!sent.ok) return { ok: false, error: "Couldn't send the code email. Try again.", status: 502 };
  return { ok: true };
}

export async function verifyCode(emailIn: unknown, codeIn: unknown): Promise<{ ok: true; cookie: string } | { ok: false; error: string; status: number }> {
  const email = normEmail(emailIn);
  const code = String(codeIn || "").replace(/\D/g, "");
  if (!email || code.length !== 6) return { ok: false, error: "Enter the 6-digit code from the email.", status: 400 };
  if (!(await canUsePayroll(email))) return { ok: false, error: "You don't have access to Payroll.", status: 403 };
  const col = await codesCol();
  const doc = await col.findOne({ email, expiresAt: { $gt: new Date() } });
  if (!doc) return { ok: false, error: "That code has expired. Ask for a new one.", status: 400 };
  if (doc.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many wrong tries. Ask for a new code.", status: 429 };
  if (doc.hash !== hashCode(email, code)) {
    await col.updateOne({ _id: doc._id }, { $inc: { attempts: 1 } });
    return { ok: false, error: "That code isn't right.", status: 400 };
  }
  await col.deleteMany({ email });
  await audit({ actor: email, entity: "session", entityId: email, action: "unlock", changes: [] });
  const payload = Buffer.from(JSON.stringify({ e: email, x: Date.now() + SESSION_MS })).toString("base64url");
  return { ok: true, cookie: `${payload}.${sign(payload)}` };
}

export function sessionCookie(res: NextResponse, value: string | null): NextResponse {
  res.cookies.set(COOKIE, value || "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: value ? SESSION_MS / 1000 : 0,
  });
  return res;
}

function readCookie(req: NextRequest): { email: string; expires: number } | null {
  const raw = req.cookies.get(COOKIE)?.value || "";
  const [payload, sig] = raw.split(".");
  if (!payload || !sig || !payrollKeyReady() || !signatureOk(payload, sig)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: string; x?: number };
    if (!j.e || !j.x || j.x < Date.now()) return null;
    return { email: j.e, expires: j.x };
  } catch {
    return null;
  }
}

export async function payrollSession(req: NextRequest): Promise<{ email: string; expires: number } | null> {
  const s = readCookie(req);
  if (!s) return null;
  return (await canUsePayroll(s.email)) ? s : null;
}

export async function requirePayroll(req: NextRequest): Promise<{ email: string } | NextResponse> {
  if (!payrollKeyReady()) return bad("Payroll isn't set up on this server yet (encryption key missing).", 503);
  const s = await payrollSession(req);
  return s ? { email: s.email } : bad("Payroll is locked. Unlock it with the code sent to your email.", 401, { locked: true });
}
