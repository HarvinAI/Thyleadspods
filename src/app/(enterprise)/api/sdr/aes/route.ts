import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { companyProjectIds } from "@/lib/meeting-scope";
import { sendMail } from "@/lib/mailer";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

type AeDoc = {
  email: string; name?: string; jobTitle?: string; team?: string; verified?: boolean; aeInactive?: boolean;
  calendarConnected?: boolean; reportsTo?: string; region?: string; createdAt?: Date; lastLoginAt?: Date; invitedAt?: Date;
};

function whenOf(d: { meetingAt?: number; meetingDate?: string; meetingTime?: string }): number {
  if (typeof d.meetingAt === "number" && d.meetingAt > 0) return d.meetingAt;
  const date = String(d.meetingDate || "").trim();
  if (!date) return 0;
  const time = String(d.meetingTime || "").trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T${/^\d{1,2}:\d{2}$/.test(time) ? time.padStart(5, "0") : "10:00"}:00` : `${date} ${time}`;
  const ms = new Date(iso).getTime();
  if (Number.isFinite(ms)) return ms;
  const alt = new Date(date).getTime();
  return Number.isFinite(alt) ? alt : 0;
}

function escapeHtml(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  const check = (req.nextUrl.searchParams.get("check") || "").trim().toLowerCase();
  if (check) {
    const u = await UserModel.findOne({ email: check }).select("companyId entRole").lean<{ companyId?: string; entRole?: string } | null>();
    if (!u) return NextResponse.json({ exists: false });
    const sameCompany = String(u.companyId || "") === me.companyId;
    return NextResponse.json({ exists: true, sameCompany, entRole: sameCompany ? u.entRole || "" : "", otherWorkspace: !!u.companyId && !sameCompany });
  }

  const [rows, projectIds, self] = await Promise.all([
    UserModel.find({ companyId: me.companyId, entRole: "ae" })
      .select("email name jobTitle team verified aeInactive calendarConnected reportsTo region createdAt lastLoginAt invitedAt")
      .sort({ name: 1 })
      .lean<AeDoc[]>(),
    companyProjectIds(me.companyId),
    UserModel.findOne({ email: me.email }).select("region team").lean<{ region?: string; team?: string } | null>(),
  ]);

  const now = Date.now();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const monday = today.getTime() - ((today.getDay() + 6) % 7) * DAY;
  const windowStart = Math.min(monday, now);
  const windowEnd = Math.max(monday + 7 * DAY, now + 7 * DAY);
  const emails = rows.map((r) => String(r.email || "").toLowerCase());

  const meetings = emails.length && projectIds.length
    ? await ClientDetail.find({
      projectId: { $in: projectIds },
      assignedAe: { $in: emails },
      meetingStatus: { $nin: ["pipeline"] },
      sdrState: { $ne: "cancelled" },
    }).select("assignedAe meetingDate meetingTime meetingAt durationMin").lean<Array<{ assignedAe?: string; meetingDate?: string; meetingTime?: string; meetingAt?: number; durationMin?: number }>>()
    : [];

  const next7 = new Map<string, number>();
  const busyNow = new Set<string>();
  const today0 = today.getTime();
  const todayCount = new Map<string, number>();
  const perDay = [0, 0, 0, 0, 0];
  for (const m of meetings) {
    const at = whenOf(m);
    if (!at || at < windowStart || at > windowEnd) continue;
    const ae = String(m.assignedAe || "").toLowerCase();
    if (at >= now && at <= now + 7 * DAY) next7.set(ae, (next7.get(ae) || 0) + 1);
    const dur = (Number(m.durationMin) || 30) * 60_000;
    if (at <= now && now < at + dur) busyNow.add(ae);
    if (at >= today0 && at < today0 + DAY) todayCount.set(ae, (todayCount.get(ae) || 0) + 1);
    const idx = Math.floor((at - monday) / DAY);
    if (idx >= 0 && idx < 5) perDay[idx] += 1;
  }

  const aes = rows.map((r) => {
    const email = String(r.email || "").toLowerCase();
    const status = r.aeInactive ? "inactive" : r.verified === false ? "pending" : "active";
    const managed = [me.email, me.actor].includes(String(r.reportsTo || "").toLowerCase());
    return {
      email,
      name: r.name || email.split("@")[0],
      jobTitle: r.jobTitle || "Account Executive",
      team: r.team || "",
      region: r.region || "",
      status,
      calendarConnected: !!r.calendarConnected,
      meetingsThisWeek: next7.get(email) || 0,
      meetingsToday: todayCount.get(email) || 0,
      busyNow: busyNow.has(email),
      canManage: managed,
      invitedAt: r.invitedAt ? new Date(r.invitedAt).toISOString() : r.createdAt ? new Date(r.createdAt).toISOString() : null,
      lastLoginAt: r.lastLoginAt ? new Date(r.lastLoginAt).toISOString() : null,
    };
  });

  const activeCount = aes.filter((a) => a.status === "active").length;
  const SLOTS_PER_DAY = 16;
  const week = perDay.map((busy, i) => {
    const capacity = Math.max(1, activeCount) * SLOTS_PER_DAY;
    return { date: new Date(monday + i * DAY).toISOString(), busy, capacity, busyPct: Math.min(100, Math.round((busy / capacity) * 100)) };
  });

  return NextResponse.json({
    aes,
    week,
    defaultRegion: self?.region || "",
    myTeam: self?.team || "",
    me: { email: me.email, name: me.name },
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const email = String(body.email || "").trim().toLowerCase();
  if (!email) return NextResponse.json({ error: "email required" }, { status: 400 });

  await connectDB();
  const ae = await UserModel.findOne({ email, companyId: me.companyId, entRole: "ae" })
    .select("email name reportsTo").lean<{ email: string; name?: string; reportsTo?: string } | null>();
  if (!ae) return NextResponse.json({ error: "That AE isn't part of your company" }, { status: 404 });
  const managed = [me.email, me.actor].includes(String(ae.reportsTo || "").toLowerCase());
  if (!managed) return NextResponse.json({ error: "Only the person who added this AE (or your workspace admin) can change them" }, { status: 403 });

  const action = String(body.action || "").trim();
  const set: Record<string, unknown> = {};
  if (action === "remove") {
    set.aeInactive = true;
    set.inviteToken = "";
    set.aeRemovedAt = new Date();
    set.aeRemovedBy = me.actor;
  } else if (action === "reactivate") {
    set.aeInactive = false;
  } else {
    if (body.jobTitle !== undefined) set.jobTitle = String(body.jobTitle || "").trim().slice(0, 80);
    if (body.team !== undefined) set.team = String(body.team || "").trim().slice(0, 60);
  }

  const message = String(body.message || "").trim().slice(0, 500);
  if (!Object.keys(set).length && !message) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  if (Object.keys(set).length) await UserModel.updateOne({ email, companyId: me.companyId }, { $set: { ...set, ...(message ? { inviteNote: message } : {}) } });
  else if (message) await UserModel.updateOne({ email, companyId: me.companyId }, { $set: { inviteNote: message } });

  let noteSent = false;
  let noteError = "";
  if (message && action !== "remove") {
    try {
      const sent = await sendMail({
        to: email,
        fromName: me.name,
        subject: `A note from ${me.name} about Harvin`,
        html: `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.55;color:#0f172a;background:#f8fafc;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px 28px">
    <p style="margin:0 0 14px;font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.04em;font-weight:700">Personal note from ${escapeHtml(me.name)}</p>
    <div style="white-space:pre-wrap;font-size:14px">${escapeHtml(message)}</div>
    <p style="margin:14px 0 0;font-size:13px;color:#334155">Reply to ${escapeHtml(me.email)}.</p>
    <p style="margin:18px 0 0;font-size:12px;color:#64748b">Your invite link to set up your account arrives in a separate email.</p>
  </div></body></html>`,
      });
      noteSent = sent.ok;
      if (!sent.ok) noteError = sent.error || "send error";
    } catch (e) {
      noteError = e instanceof Error ? e.message : "send error";
    }
  }
  return NextResponse.json({ ok: true, email, updated: Object.keys(set), noteSent, noteError });
}
