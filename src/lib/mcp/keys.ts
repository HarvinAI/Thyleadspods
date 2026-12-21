import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ApiKey, { ApiKeyCode } from "@/lib/models/api-key";
import { isSmtpConfigured, sendHtmlEmail } from "@/lib/mailer";
import { enterpriseActor, type EnterpriseActor } from "@/lib/enterprise/enterprise";

export const KEY_PREFIX = "hvn_";
const MAX_KEYS = 10;
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

const CODE_MS = 10 * 60_000;
const codeHash = (email: string, code: string) => hash(`apikey:${email}:${code}`);

export async function sendKeyCode(me: EnterpriseActor): Promise<{ ok: true } | { ok: false; error: string }> {
  await connectDB();
  if (await ApiKeyCode.findOne({ email: me.email, createdAt: { $gt: new Date(Date.now() - 60_000) } }).lean()) return { ok: false, error: "A code was just sent. Wait a minute before asking for another." };
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await ApiKeyCode.deleteMany({ email: me.email });
  await ApiKeyCode.create({ email: me.email, hash: codeHash(me.email, code), expiresAt: new Date(Date.now() + CODE_MS) });
  if (!isSmtpConfigured() && process.env.NODE_ENV !== "production") {
    console.log(`[api-keys] code for ${me.email}: ${code}`);
    return { ok: true };
  }
  const sent = await sendHtmlEmail({
    to: me.email,
    subject: `Your Harvin API key code: ${code}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1d1b24"><p>Use this code to create a Harvin API key:</p><p style="font-size:26px;font-weight:700;letter-spacing:6px">${code}</p><p>It expires in 10 minutes. If you didn't ask for it, ignore this email; no key is created without it.</p></div>`,
  });
  return sent.ok ? { ok: true } : { ok: false, error: "Couldn't send the code email. Try again." };
}

async function codeOk(email: string, codeIn: string): Promise<string> {
  const code = codeIn.replace(/\D/g, "");
  if (code.length !== 6) return "Enter the 6-digit code from the email.";
  const doc = await ApiKeyCode.findOne({ email, expiresAt: { $gt: new Date() } }).lean<{ _id: unknown; hash: string; attempts: number } | null>();
  if (!doc) return "That code has expired. Ask for a new one.";
  if (doc.attempts >= 5) return "Too many wrong tries. Ask for a new code.";
  if (doc.hash !== codeHash(email, code)) { await ApiKeyCode.updateOne({ _id: doc._id }, { $inc: { attempts: 1 } }); return "That code isn't right."; }
  await ApiKeyCode.deleteMany({ email });
  return "";
}

export type KeyRow = { id: string; name: string; prefix: string; kind: "key" | "oauth"; createdAt: string; lastUsedAt: string | null };

export async function keyOwner(actor: string): Promise<EnterpriseActor | null> {
  const me = await enterpriseActor(actor);
  if (!me?.companyId || me.impersonating) return null;
  return me;
}

export async function listKeys(me: EnterpriseActor): Promise<KeyRow[]> {
  await connectDB();
  const rows = await ApiKey.find({ email: me.email, companyId: me.companyId, revokedAt: null }).sort({ createdAt: -1 })
    .select("id name prefix kind createdAt lastUsedAt").lean<Array<{ id: string; name: string; prefix: string; kind?: string; createdAt: Date; lastUsedAt?: Date | null }>>();
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, kind: r.kind === "oauth" ? "oauth" as const : "key" as const, createdAt: new Date(r.createdAt).toISOString(), lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt).toISOString() : null }));
}

export async function createKey(me: EnterpriseActor, name: string, code: string): Promise<{ ok: true; key: string; row: KeyRow } | { ok: false; error: string }> {
  await connectDB();
  const wrong = await codeOk(me.email, code);
  if (wrong) return { ok: false, error: wrong };
  const live = await ApiKey.countDocuments({ email: me.email, companyId: me.companyId, revokedAt: null, kind: { $ne: "oauth" } });
  if (live >= MAX_KEYS) return { ok: false, error: `You can have up to ${MAX_KEYS} keys. Revoke one you no longer use first.` };
  const key = `${KEY_PREFIX}${crypto.randomBytes(30).toString("base64url")}`;
  const id = `key_${crypto.randomBytes(8).toString("hex")}`;
  const doc = { id, tokenHash: hash(key), prefix: `${key.slice(0, 10)}…${key.slice(-4)}`, name: name.trim().slice(0, 60) || "Untitled key", email: me.email, companyId: me.companyId, createdAt: new Date() };
  await ApiKey.create(doc);
  return { ok: true, key, row: { id, name: doc.name, prefix: doc.prefix, kind: "key", createdAt: doc.createdAt.toISOString(), lastUsedAt: null } };
}

export async function revokeKey(me: EnterpriseActor, id: string): Promise<boolean> {
  await connectDB();
  const r = await ApiKey.updateOne({ id, email: me.email, companyId: me.companyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return r.modifiedCount > 0;
}

export async function actorForKey(authorization: string | null): Promise<EnterpriseActor | null> {
  const m = (authorization || "").match(/^Bearer\s+(hvn_[A-Za-z0-9_-]{30,80})$/);
  if (!m) return null;
  await connectDB();
  const doc = await ApiKey.findOne({ tokenHash: hash(m[1]), revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }).select("_id email companyId lastUsedAt")
    .lean<{ _id: unknown; email: string; companyId: string; lastUsedAt?: Date | null } | null>();
  if (!doc) return null;
  const me = await enterpriseActor(doc.email);
  if (!me?.companyId || me.impersonating || me.companyId !== doc.companyId) return null;
  if (!doc.lastUsedAt || Date.now() - new Date(doc.lastUsedAt).getTime() > 600_000) {
    void ApiKey.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return me;
}
