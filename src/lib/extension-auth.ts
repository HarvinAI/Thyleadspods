import crypto from "crypto";
import type { NextRequest } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ExtensionToken from "@/lib/models/extension-token";

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export function extensionCors(req: NextRequest, methods = "POST, OPTIONS"): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": methods, "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Harvin-Device", "Access-Control-Max-Age": "86400", Vary: "Origin" };
}

function bearer(req: NextRequest): string {
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+([A-Za-z0-9_-]{20,200})$/);
  return m ? m[1] : "";
}

export async function mintExtensionToken(email: string, agent = ""): Promise<string> {
  await connectDB();
  const token = crypto.randomBytes(32).toString("base64url");
  await ExtensionToken.create({ tokenHash: hash(token), email: email.toLowerCase(), agent: agent.slice(0, 200) });
  return token;
}

export async function extensionEmail(req: NextRequest): Promise<string> {
  const t = bearer(req);
  if (!t) return "";
  await connectDB();
  const doc = await ExtensionToken.findOne({ tokenHash: hash(t) }).select("email lastUsedAt").lean<{ _id: unknown; email: string; lastUsedAt?: Date } | null>();
  if (!doc) return "";
  if (!doc.lastUsedAt || Date.now() - new Date(doc.lastUsedAt).getTime() > 3_600_000) {
    void ExtensionToken.updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return doc.email;
}

export async function revokeExtensionToken(req: NextRequest): Promise<void> {
  const t = bearer(req);
  if (!t) return;
  await connectDB();
  await ExtensionToken.deleteOne({ tokenHash: hash(t) });
}

export async function extensionGrant(ext: unknown, email: string): Promise<{ extensionToken?: string; oauthRedirect?: string; oauthError?: string }> {
  if (typeof ext === "string" && /^oauth:oar_[A-Za-z0-9_-]{10,40}$/.test(ext) && email) {
    const { approveRequest } = await import("@/lib/mcp/oauth");
    return approveRequest(ext.slice(6), email);
  }
  if (typeof ext !== "string" || !/^[a-p]{32}$/.test(ext) || !email) return {};
  return { extensionToken: await mintExtensionToken(email, `chrome-extension://${ext}`) };
}
