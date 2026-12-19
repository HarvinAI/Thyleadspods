import crypto from "crypto";
import { calendar as calendarApi } from "@googleapis/calendar";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { getOAuth2Client } from "@/lib/google-calendar";
import { wrap, invalidateCached } from "@/lib/server-cache";

export type CalendarState = { email: string; ret: string; ts: number };
export type BusyBlock = { start: number; end: number };
export type CalendarEvent = { id: string; title: string; start: number; end: number; allDay: boolean; link: string; meetLink: string; location: string };

function key(): string {
  return process.env.GOOGLE_CLIENT_SECRET || "";
}

export function signState(s: CalendarState): string {
  const body = Buffer.from(JSON.stringify(s)).toString("base64url");
  const sig = crypto.createHmac("sha256", key()).update(body).digest("base64url");
  return `v2.${body}.${sig}`;
}

export function readState(raw: string): CalendarState | null {
  const parts = String(raw || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v2" || !key()) return null;
  const want = crypto.createHmac("sha256", key()).update(parts[1]).digest("base64url");
  if (want.length !== parts[2].length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(parts[2]))) return null;
  try {
    const s = JSON.parse(Buffer.from(parts[1], "base64url").toString()) as CalendarState;
    if (!s.email || Date.now() - Number(s.ts) > 30 * 60_000) return null;
    return s;
  } catch {
    return null;
  }
}

export function calendarConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function connectUrl(email: string, ret: string): string {
  const client = getOAuth2Client();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: [
      "openid",
      "email",
      "https://www.googleapis.com/auth/calendar.readonly",
    ],
    login_hint: email,
    state: signState({ email: email.toLowerCase(), ret: ret.startsWith("/") ? ret : "/ae", ts: Date.now() }),
  });
}

export async function saveConnection(email: string, refreshToken: string, account: string): Promise<void> {
  await connectDB();
  await UserModel.updateOne(
    { email: email.toLowerCase() },
    { $set: { calendarRefreshToken: refreshToken, calendarConnected: true, calendarAccount: account.toLowerCase(), calendarConnectedAt: new Date(), calendarError: "" } },
    { strict: false },
  );
  invalidateCached(`ae-cal:${email.toLowerCase()}`);
}

export async function disconnect(email: string): Promise<void> {
  await connectDB();
  await UserModel.updateOne(
    { email: email.toLowerCase() },
    { $set: { calendarRefreshToken: "", calendarConnected: false, calendarAccount: "", calendarError: "" } },
    { strict: false },
  );
}

type Conn = { token: string; account: string; connectedAt: number; error: string };

export async function connectionFor(email: string): Promise<Conn | null> {
  await connectDB();
  const u = await UserModel.findOne({ email: email.toLowerCase() })
    .select("calendarRefreshToken calendarConnected calendarAccount calendarConnectedAt calendarError")
    .lean<{ calendarRefreshToken?: string; calendarConnected?: boolean; calendarAccount?: string; calendarConnectedAt?: Date; calendarError?: string } | null>();
  if (!u?.calendarConnected || !u.calendarRefreshToken) return null;
  return { token: u.calendarRefreshToken, account: u.calendarAccount || "", connectedAt: u.calendarConnectedAt ? new Date(u.calendarConnectedAt).getTime() : 0, error: u.calendarError || "" };
}

async function onFailure(email: string, e: unknown): Promise<never> {
  const msg = e instanceof Error ? e.message : String(e);
  if (/invalid_grant|unauthorized|401/i.test(msg)) {
    await UserModel.updateOne({ email: email.toLowerCase() }, { $set: { calendarConnected: false, calendarError: "Google access was revoked or expired — reconnect your calendar." } }, { strict: false }).catch(() => undefined);
  }
  throw new Error(/invalid_grant/i.test(msg) ? "Google Calendar access expired — reconnect it." : "Couldn't reach Google Calendar right now.");
}

function client(token: string) {
  const c = getOAuth2Client();
  c.setCredentials({ refresh_token: token });
  return calendarApi({ version: "v3", auth: c });
}

export async function eventsFor(email: string, from: number, to: number): Promise<CalendarEvent[] | null> {
  const conn = await connectionFor(email);
  if (!conn) return null;
  return wrap(`ae-cal:${email.toLowerCase()}:ev:${from}:${to}`, 60_000, async () => {
    try {
      const res = await client(conn.token).events.list({
        calendarId: "primary", timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(),
        singleEvents: true, orderBy: "startTime", maxResults: 250,
      });
      return (res.data.items || [])
        .filter((e) => e.status !== "cancelled" && !(e.attendees || []).some((a) => a.self && a.responseStatus === "declined"))
        .map((e) => {
          const allDay = !e.start?.dateTime;
          const start = new Date(e.start?.dateTime || `${e.start?.date}T00:00:00`).getTime();
          const end = new Date(e.end?.dateTime || `${e.end?.date}T00:00:00`).getTime();
          return {
            id: String(e.id || ""), title: e.summary || "Busy", start, end, allDay,
            link: e.htmlLink || "", location: e.location || "",
            meetLink: e.hangoutLink || e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri || "",
          };
        })
        .filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end));
    } catch (e) {
      return onFailure(email, e);
    }
  });
}

export async function busyFor(email: string, from: number, to: number): Promise<BusyBlock[] | null> {
  const conn = await connectionFor(email);
  if (!conn) return null;
  return wrap(`ae-cal:${email.toLowerCase()}:busy:${from}:${to}`, 60_000, async () => {
    try {
      const res = await client(conn.token).freebusy.query({
        requestBody: { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: "primary" }] },
      });
      const cal = res.data.calendars?.primary;
      if (cal?.errors?.length) throw new Error(cal.errors.map((x) => x.reason).join(","));
      return (cal?.busy || []).map((b) => ({ start: new Date(String(b.start)).getTime(), end: new Date(String(b.end)).getTime() }))
        .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end));
    } catch (e) {
      return onFailure(email, e);
    }
  });
}

export async function accountEmailFromIdToken(idToken: string | null | undefined): Promise<string> {
  if (!idToken) return "";
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1] || "", "base64url").toString()) as { email?: string };
    return String(payload.email || "");
  } catch {
    return "";
  }
}
