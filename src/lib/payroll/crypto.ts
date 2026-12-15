import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { Sealed } from "@/lib/payroll/db";

function masterKey(): Buffer | null {
  const raw = (process.env.PAYROLL_ENC_KEY || "").trim();
  if (!raw) return null;
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

export const payrollKeyReady = () => !!masterKey();

function derived(label: string): Buffer {
  const k = masterKey();
  if (!k) throw new Error("PAYROLL_ENC_KEY is not set");
  return createHash("sha256").update(Buffer.concat([k, Buffer.from(`:${label}`)])).digest();
}

export function seal(value: string): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derived("fields"), iv);
  const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { enc: `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`, last4: value.slice(-4) };
}

export function unseal(s: Sealed | null | undefined): string {
  if (!s?.enc) return "";
  const [v, iv, tag, ct] = s.enc.split(":");
  if (v !== "v1") throw new Error("Unknown sealed format");
  const d = createDecipheriv("aes-256-gcm", derived("fields"), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}

export const mask = (s: Sealed | null | undefined) => (s?.last4 ? `•••• ${s.last4}` : "");

export function sign(payload: string): string {
  return createHmac("sha256", derived("session")).update(payload).digest("base64url");
}

export function signatureOk(payload: string, sig: string): boolean {
  const a = Buffer.from(sign(payload));
  const b = Buffer.from(sig || "");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hashCode(email: string, code: string): string {
  return createHmac("sha256", derived("codes")).update(`${email}:${code}`).digest("hex");
}
