import { calendar as calendarApi } from "@googleapis/calendar";
import { getOAuth2Client } from "@/lib/google-calendar";
import { signState } from "@/lib/enterprise/ae-calendar";
import { SupportSettings } from "@/lib/models/support";
import { settings } from "@/lib/support/core";

export const SUPPORT_STATE_PREFIX = "support:";

export function supportConnectUrl(calendarEmail: string): string {
  return getOAuth2Client().generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: ["openid", "email", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.readonly"],
    login_hint: calendarEmail,
    state: signState({ email: `${SUPPORT_STATE_PREFIX}${calendarEmail.toLowerCase()}`, ret: "/support?tab=settings", ts: Date.now() }),
  });
}

export async function saveSupportCalendar(refreshToken: string, account: string) {
  await SupportSettings.updateOne({ key: "global" }, { $set: { calendarToken: refreshToken, calendarAccount: account.toLowerCase(), calendarConnectedAt: new Date(), calendarError: "" } }, { upsert: true });
}

function api(token: string) {
  const c = getOAuth2Client();
  c.setCredentials({ refresh_token: token });
  return calendarApi({ version: "v3", auth: c });
}

const tzOffsetMs = (tz: string, at: Date) => {
  const local = new Date(at.toLocaleString("en-US", { timeZone: tz }));
  const utc = new Date(at.toLocaleString("en-US", { timeZone: "UTC" }));
  return local.getTime() - utc.getTime();
};

export type Slot = { start: string; end: string; label: string; day: string };

export async function freeSlots(days = 7): Promise<{ ok: boolean; slots: Slot[]; error?: string; minutes: number }> {
  const s = await settings();
  const minutes = s.meetingMinutes || 30;
  if (!s.calendarToken) return { ok: false, slots: [], error: "Our team calendar isn't connected yet.", minutes };
  const tz = s.timezone || "Asia/Kolkata";
  const now = Date.now();
  const from = now, to = now + (days + 3) * 86_400_000;
  let busy: Array<{ start: number; end: number }> = [];
  try {
    const r = await api(s.calendarToken).freebusy.query({ requestBody: { timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), timeZone: tz, items: [{ id: "primary" }] } });
    busy = (r.data.calendars?.primary?.busy || []).map((b) => ({ start: Date.parse(String(b.start)), end: Date.parse(String(b.end)) }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/invalid_grant|401/i.test(msg)) await SupportSettings.updateOne({ key: "global" }, { $set: { calendarError: "Google access expired. Reconnect the support calendar." } });
    return { ok: false, slots: [], error: "Couldn't read our team calendar right now.", minutes };
  }
  const slots: Slot[] = [];
  const off = tzOffsetMs(tz, new Date());
  const today = new Date(now + off);
  for (let d = 0; slots.length < 60 && d < days + 3; d++) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + d));
    const dow = day.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let mins = (s.dayStart ?? 10) * 60; mins + minutes <= (s.dayEnd ?? 19) * 60; mins += 30) {
      const start = day.getTime() + mins * 60_000 - off;
      const end = start + minutes * 60_000;
      if (start < now + 2 * 3_600_000) continue;
      if (busy.some((b) => start < b.end && end > b.start)) continue;
      const local = new Date(start + off);
      slots.push({
        start: new Date(start).toISOString(), end: new Date(end).toISOString(),
        label: local.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" }),
        day: local.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }),
      });
    }
  }
  return { ok: true, slots, minutes };
}

export async function book(slotStart: string, who: { email: string; name: string; company: string }, topic: string): Promise<{ ok: boolean; error?: string; meetLink?: string; start?: string; end?: string; eventId?: string }> {
  const s = await settings();
  if (!s.calendarToken) return { ok: false, error: "Our team calendar isn't connected yet." };
  const start = Date.parse(slotStart);
  if (!Number.isFinite(start) || start < Date.now() + 30 * 60_000) return { ok: false, error: "That time has passed. Pick another slot." };
  const end = start + (s.meetingMinutes || 30) * 60_000;
  const cal = api(s.calendarToken);
  try {
    const fb = await cal.freebusy.query({ requestBody: { timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), items: [{ id: "primary" }] } });
    if ((fb.data.calendars?.primary?.busy || []).length) return { ok: false, error: "That slot was just taken. Pick another time." };
    const ev = await cal.events.insert({
      calendarId: "primary", conferenceDataVersion: 1, sendUpdates: "all",
      requestBody: {
        summary: `Harvin support call: ${who.name}${who.company ? ` (${who.company})` : ""}`,
        description: `Booked from the Harvin support chat.${topic ? `\n\nTopic: ${topic}` : ""}`,
        start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() },
        attendees: [{ email: who.email, displayName: who.name }],
        conferenceData: { createRequest: { requestId: `hv-${start}-${Math.random().toString(36).slice(2, 8)}`, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      },
    });
    return { ok: true, meetLink: ev.data.hangoutLink || "", start: new Date(start).toISOString(), end: new Date(end).toISOString(), eventId: ev.data.id || "" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: /insufficient|scope|403/i.test(msg) ? "Our calendar needs to be reconnected before calls can be booked." : "Couldn't book that slot. Please try again." };
  }
}
