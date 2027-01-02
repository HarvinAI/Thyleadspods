import { randomInt } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { CrmCode } from "@/lib/models/crm";
import { isSmtpConfigured, sendHtmlEmail } from "@/lib/mailer";
import { enterpriseActor, type EnterpriseActor } from "@/lib/enterprise/enterprise";
import { codeHash, crmKeyReady, sign, signatureOk } from "@/lib/crm/crypto";

const COOKIE = "hv_crm";
const SESSION_MS = 30 * 86_400_000;
const CODE_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;

type Result = { ok: true } | { ok: false; error: string; status: number };

export async function crmActor(actor: string): Promise<EnterpriseActor | null> {
  const me = await enterpriseActor(actor);
  return me?.companyId && !me.impersonating ? me : null;
}

export async function sendCrmCode(me: EnterpriseActor): Promise<Result> {
  if (!crmKeyReady()) return { ok: false, error: "CRM sync isn't set up on this server yet.", status: 503 };
  await connectDB();
  const email = me.email.toLowerCase();
  if (await CrmCode.findOne({ email, createdAt: { $gt: new Date(Date.now() - 60_000) } }).lean()) return { ok: false, error: "A code was just sent. Wait a minute before asking for another.", status: 429 };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await CrmCode.deleteMany({ email });
  await CrmCode.create({ email, hash: codeHash(email, code), expiresAt: new Date(Date.now() + CODE_MS) });
  if (!isSmtpConfigured() && process.env.NODE_ENV !== "production") {
    console.log(`[crm] code for ${email}: ${code}`);
    return { ok: true };
  }
  const sent = await sendHtmlEmail({
    to: email,
    subject: `Your Harvin CRM code: ${code}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1d1b24"><p>Use this code to manage your CRM connection in Harvin:</p><p style="font-size:26px;font-weight:700;letter-spacing:6px">${code}</p><p>It expires in 10 minutes. If you didn't ask for it, ignore this email; nothing changes without it.</p></div>`,
  });
  return sent.ok ? { ok: true } : { ok: false, error: "Couldn't send the code email. Try again.", status: 502 };
}

export async function checkCrmCode(me: EnterpriseActor, codeIn: unknown): Promise<Result> {
  if (!crmKeyReady()) return { ok: false, error: "CRM sync isn't set up on this server yet.", status: 503 };
  await connectDB();
  const email = me.email.toLowerCase();
  const code = String(codeIn || "").replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, error: "Enter the 6-digit code from the email.", status: 400 };
  const doc = await CrmCode.findOneAndUpdate({ email, expiresAt: { $gt: new Date() } }, { $inc: { attempts: 1 } }, { returnDocument: "after" }).lean<{ _id: unknown; hash: string; attempts: number } | null>();
  if (!doc) return { ok: false, error: "That code has expired. Ask for a new one.", status: 400 };
  if (doc.attempts > MAX_ATTEMPTS) return { ok: false, error: "Too many wrong tries. Ask for a new code.", status: 429 };
  if (doc.hash !== codeHash(email, code)) return { ok: false, error: "That code isn't right.", status: 400 };
  const used = await CrmCode.deleteOne({ _id: doc._id });
  return used.deletedCount ? { ok: true } : { ok: false, error: "That code has already been used. Ask for a new one.", status: 400 };
}

export function unlock(res: NextResponse, me: EnterpriseActor): NextResponse {
  const payload = Buffer.from(JSON.stringify({ e: me.email.toLowerCase(), c: me.companyId, x: Date.now() + SESSION_MS })).toString("base64url");
  res.cookies.set(COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MS / 1000 });
  return res;
}

export function unlockedAs(req: NextRequest): { email: string; companyId: string } | null {
  const [payload, sig] = (req.cookies.get(COOKIE)?.value || "").split(".");
  if (!payload || !sig || !crmKeyReady() || !signatureOk(payload, sig)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: string; c?: string; x?: number };
    return j.e && j.c && j.x && j.x > Date.now() ? { email: j.e, companyId: j.c } : null;
  } catch {
    return null;
  }
}

export const isUnlocked = (req: NextRequest, me: EnterpriseActor) => {
  const s = unlockedAs(req);
  return !!s && s.email === me.email.toLowerCase() && s.companyId === me.companyId;
};
