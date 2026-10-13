import twilio from "twilio";
import type { NextRequest } from "next/server";

type TwilioClient = ReturnType<typeof twilio>;

let client: TwilioClient | null = null;

function env(name: string): string {
  return (process.env[name] || "").trim();
}

export function twilioConfigured(): boolean {
  return !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_API_KEY") && env("TWILIO_API_SECRET") && env("TWILIO_TWIML_APP_SID"));
}

export function twilioAppSid(): string {
  return env("TWILIO_TWIML_APP_SID");
}

export function twilioClient(): TwilioClient {
  if (!client) client = twilio(env("TWILIO_ACCOUNT_SID"), env("TWILIO_AUTH_TOKEN"));
  return client;
}

export function identityFor(email: string): string {
  return String(email || "").toLowerCase().trim().replace(/[^a-z0-9._-]/g, "_").slice(0, 120);
}

export function emailFromIdentity(identity: string): string {
  const id = String(identity || "").replace(/^client:/, "");
  const at = id.lastIndexOf("_");
  if (at < 1) return "";
  const guess = `${id.slice(0, at)}@${id.slice(at + 1)}`;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guess) ? guess : "";
}

export function accessToken(email: string): { token: string; identity: string } {
  const identity = identityFor(email);
  const AccessToken = twilio.jwt.AccessToken;
  const grant = new AccessToken.VoiceGrant({ outgoingApplicationSid: twilioAppSid(), incomingAllow: true });
  const token = new AccessToken(env("TWILIO_ACCOUNT_SID"), env("TWILIO_API_KEY"), env("TWILIO_API_SECRET"), { identity, ttl: 3600 });
  token.addGrant(grant);
  return { token: token.toJwt(), identity };
}

export function publicBase(req: NextRequest): string {
  const configured = (env("APP_URL") || env("NEXT_PUBLIC_APP_URL")).replace(/\/$/, "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = (req.headers.get("x-forwarded-proto") || "https").split(",")[0].trim();
  if (host && !/^(localhost|127\.|0\.0\.0\.0|10\.|172\.|192\.168\.)/.test(host)) return `${proto}://${host}`;
  return configured || "https://portal-thyleads.com";
}

export async function readWebhook(req: NextRequest): Promise<{ ok: boolean; params: Record<string, string> }> {
  const text = await req.text();
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) params[k] = v;
  const signature = req.headers.get("x-twilio-signature") || "";
  const token = env("TWILIO_AUTH_TOKEN");
  if (!signature || !token) return { ok: false, params };
  const path = req.nextUrl.pathname + req.nextUrl.search;
  const candidates = Array.from(new Set([`${publicBase(req)}${path}`, `https://portal-thyleads.com${path}`, `https://www.portal-thyleads.com${path}`]));
  const ok = candidates.some((url) => twilio.validateRequest(token, signature, url, params));
  return { ok, params };
}

export function toE164(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const plus = s.startsWith("+") || s.startsWith("00");
  const digits = s.replace(/\D/g, "").replace(/^00/, "");
  if (digits.length < 7 || digits.length > 15) return "";
  if (plus) return `+${digits}`;
  if (digits.length === 10) return `+91${digits}`;
  return `+${digits}`;
}

export function isPhone(to: string): boolean {
  return /^\+?[0-9][0-9\s().-]{5,}$/.test(String(to || "").trim());
}

export async function callerIds(): Promise<{ numbers: Array<{ sid: string; phone: string; friendlyName: string; voiceUrl: string; capabilities: Record<string, boolean> }>; verified: Array<{ sid: string; phone: string; friendlyName: string }> }> {
  const c = twilioClient();
  const [nums, verified] = await Promise.all([
    c.incomingPhoneNumbers.list({ limit: 50 }).catch(() => []),
    c.outgoingCallerIds.list({ limit: 50 }).catch(() => []),
  ]);
  return {
    numbers: nums.map((n) => ({
      sid: n.sid,
      phone: n.phoneNumber,
      friendlyName: n.friendlyName || n.phoneNumber,
      voiceUrl: n.voiceUrl || "",
      capabilities: { voice: !!n.capabilities?.voice, sms: !!n.capabilities?.sms },
    })),
    verified: verified.map((v) => ({ sid: v.sid, phone: v.phoneNumber, friendlyName: v.friendlyName || v.phoneNumber })),
  };
}

export function xml(twiml: { toString(): string }): Response {
  return new Response(twiml.toString(), { headers: { "Content-Type": "text/xml; charset=utf-8" } });
}
