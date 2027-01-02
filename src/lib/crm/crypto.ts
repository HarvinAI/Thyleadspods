import crypto from "crypto";

const VERSION = "c1";

export const crmKeyReady = () => (process.env.CRM_ENC_KEY || "").trim().length >= 32;

function key(purpose: string): Buffer {
  const raw = (process.env.CRM_ENC_KEY || "").trim();
  if (raw.length < 32) throw new Error("CRM_ENC_KEY is not set");
  return Buffer.from(crypto.hkdfSync("sha256", raw, "harvin-crm", purpose, 32));
}

export function seal(plain: string, context: string): string {
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key("tokens"), iv);
  c.setAAD(Buffer.from(context));
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [VERSION, iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function unseal(sealed: string, context: string): string {
  if (!sealed) return "";
  const [v, iv, tag, enc] = sealed.split(".");
  if (v !== VERSION || !iv || !tag || !enc) throw new Error("Unrecognised sealed value");
  const d = crypto.createDecipheriv("aes-256-gcm", key("tokens"), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

export const sign = (payload: string) => crypto.createHmac("sha256", key("session")).update(payload).digest("base64url");

export function signatureOk(payload: string, sig: string): boolean {
  const a = Buffer.from(sign(payload)), b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const digest = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
export const codeHash = (email: string, code: string) => crypto.createHmac("sha256", key("codes")).update(`${email}:${code}`).digest("hex");
export const tokenContext = (c: { companyId: string; provider: string }) => `${c.companyId}|${c.provider}`;
