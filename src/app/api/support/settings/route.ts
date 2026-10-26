import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SupportSettings } from "@/lib/models/support";
import { isAgent, settings } from "@/lib/support/core";
import { supportConnectUrl } from "@/lib/support/calendar";

export const dynamic = "force-dynamic";
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase();
  const me = await isAgent(actor);
  if (!me.ok) return bad("You're not on the support team.", 403);
  await connectDB();
  const s = await settings();
  const staff = me.superadmin
    ? await UserModel.find({ accountType: { $ne: "enterprise" }, role: { $in: ["superadmin", "admin", "pod"] }, status: { $ne: "rejected" } }).select("name email role").sort({ name: 1 }).lean<Array<{ name: string; email: string; role: string }>>()
    : [];
  return NextResponse.json({
    canEdit: me.superadmin, agents: s.agents, staff: staff.map((u) => ({ name: u.name, email: u.email, role: u.role })),
    calendar: { email: s.calendarEmail, connected: !!s.calendarToken, account: s.calendarAccount, error: s.calendarError, connectedAt: s.calendarConnectedAt },
    meetingMinutes: s.meetingMinutes, dayStart: s.dayStart, dayEnd: s.dayEnd, timezone: s.timezone,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const actor = String(body.actor || "").toLowerCase();
  const me = await isAgent(actor);
  if (!me.superadmin) return bad("Only the superadmin can change support settings.", 403);
  await connectDB();
  const action = String(body.action || "");
  if (action === "agents") {
    const emails = (Array.isArray(body.emails) ? body.emails : []).map((e) => String(e).toLowerCase().trim()).filter(Boolean).slice(0, 50);
    const users = await UserModel.find({ email: { $in: emails }, accountType: { $ne: "enterprise" }, role: { $in: ["superadmin", "admin", "pod"] } }).select("name email").lean<Array<{ name: string; email: string }>>();
    const agents = emails.filter((e) => users.some((u) => u.email.toLowerCase() === e)).map((e) => ({ email: e, name: users.find((u) => u.email.toLowerCase() === e)?.name || e.split("@")[0] }));
    await SupportSettings.updateOne({ key: "global" }, { $set: { agents } }, { upsert: true });
    return NextResponse.json({ ok: true, agents, message: `${agents.length} ${agents.length === 1 ? "person is" : "people are"} on the support team.` });
  }
  if (action === "hours") {
    const minutes = [15, 30, 45, 60].includes(Number(body.meetingMinutes)) ? Number(body.meetingMinutes) : 30;
    const dayStart = Math.max(0, Math.min(23, Number(body.dayStart) || 10));
    const dayEnd = Math.max(dayStart + 1, Math.min(24, Number(body.dayEnd) || 19));
    await SupportSettings.updateOne({ key: "global" }, { $set: { meetingMinutes: minutes, dayStart, dayEnd } }, { upsert: true });
    return NextResponse.json({ ok: true, message: "Booking hours saved." });
  }
  if (action === "connectCalendar") {
    const s = await settings();
    return NextResponse.json({ ok: true, url: supportConnectUrl(String(body.email || s.calendarEmail || "admin@harvin.ai")) });
  }
  if (action === "disconnectCalendar") {
    await SupportSettings.updateOne({ key: "global" }, { $set: { calendarToken: "", calendarAccount: "", calendarConnectedAt: null } });
    return NextResponse.json({ ok: true, message: "Calendar disconnected." });
  }
  return bad("Unknown action");
}
