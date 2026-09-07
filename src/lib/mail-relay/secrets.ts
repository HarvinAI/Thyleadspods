import crypto from "crypto";

/**
 * Sealing for the one credential we actually keep.
 *
 * An App Password is passed to the sending platform and dropped; a refresh token cannot
 * be, because the relay needs it on every connection for as long as the mailbox lives.
 * That makes it the first long-lived secret this app stores, and it is stored sealed —
 * a database dump on its own must not be a mailbox full of somebody's mail.
 *
 * AES-256-GCM, random IV per value, tag appended. The format carries a version prefix so
 * the key can be rotated later without guessing at what an old row was encrypted with.
 */

const VERSION = "v1";

function key(): Buffer {
  const raw = (process.env.MAIL_RELAY_KEY || "").trim();
  if (!raw) throw new Error("MAIL_RELAY_KEY is not set — refusing to handle mailbox tokens");
  // Accept either raw 32 bytes of base64 or a passphrase, so operators are not forced to
  // generate key material a particular way to bring the relay up.
  const buf = /^[A-Za-z0-9+/=]{40,}$/.test(raw) ? Buffer.from(raw, "base64") : crypto.createHash("sha256").update(raw).digest();
  if (buf.length !== 32) return crypto.createHash("sha256").update(raw).digest();
  return buf;
}

export function seal(plain: string): string {
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [VERSION, iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function open(sealed: string): string {
  if (!sealed) return "";
  const parts = sealed.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Unrecognised sealed value");
  const [, iv, tag, enc] = parts;
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
}

/** The password the sending platform gets. Random, per mailbox, meaningful only to us. */
export function newRelaySecret(): string {
  return crypto.randomBytes(24).toString("base64url");
}

/**
 * Compare in constant time.
 *
 * The relay authenticates every inbound connection against this value, so a naive ===
 * would leak the secret a byte at a time to anyone able to time connections.
 */
export function secretMatches(supplied: string, stored: string): boolean {
  const a = Buffer.from(String(supplied || ""), "utf8");
  const b = Buffer.from(String(stored || ""), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
