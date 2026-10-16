import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import AeEvent from "@/lib/models/ae-event";
import { aeIdentity } from "@/lib/enterprise/ae-scope";
import { AE_OUTCOMES, DISQUALIFY_REASONS, loadAeMeeting, loadAeMeetings, updateAeMeeting } from "@/lib/enterprise/ae-meetings";
import { addDomainsToDnc } from "@/lib/account-dnc";
import { meetingDomainOf } from "@/lib/meeting-account-key";
import { OPP_STAGES } from "@/lib/models/opportunity";
import { aeConflict } from "@/lib/enterprise/ae-availability";

export const dynamic = "force-dynamic";

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function meetCode(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz";
  const pick = (n: number) => Array.from(crypto.randomBytes(n)).map((b) => abc[b % 26]).join("");
  return `https://meet.google.com/${pick(3)}-${pick(4)}-${pick(3)}`;
}

function weekBounds(now = new Date()): { start: number; end: number } {
  const d = new Date(now);
  const day = (d.getDay() + 6) % 7;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - day);
  return { start: d.getTime(), end: d.getTime() + 7 * 86_400_000 };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await aeIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });

  const key = clean(sp.get("key"), 400);
  if (key) {
    const hit = await loadAeMeeting(me, key);
    if (!hit) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    return NextResponse.json({ meeting: hit.meeting, me: { email: me.email, name: me.name, title: me.title } });
  }

  const meetings = await loadAeMeetings(me);
  const now = Date.now();
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = dayStart.getTime() + 86_400_000;
  const week = weekBounds();
  const live = meetings.filter((m) => m.status !== "cancelled");
  const stats = {
    today: live.filter((m) => m.startAt >= dayStart.getTime() && m.startAt < dayEnd).length,
    upcoming: live.filter((m) => m.status === "upcoming" && m.startAt >= now).length,
    completedThisWeek: live.filter((m) => m.status === "completed" && m.startAt >= week.start && m.startAt < week.end).length,
    followUpsDue: live.filter((m) => m.outcome === "follow_up").length,
    awaitingOutcome: live.filter((m) => m.status === "completed" && !m.outcome).length,
  };
  return NextResponse.json({
    meetings,
    stats,
    me: { email: me.email, name: me.name, title: me.title },
    projects: me.projects,
    outcomes: AE_OUTCOMES,
    reasons: DISQUALIFY_REASONS,
    stages: OPP_STAGES,
  });
}

type Body = {
  actor?: string; key?: string; action?: string;
  kind?: string; title?: string; meetingType?: string; stage?: string; startAt?: number; durationMin?: number; tz?: string;
  platform?: string; link?: string; company?: string; domain?: string; projectId?: string;
  contactName?: string; contactTitle?: string; contactEmail?: string; contactPhone?: string; attendees?: string;
  opportunityId?: string; notes?: string;
  outcome?: string; feedback?: string; disqualReason?: string; text?: string;
};

function eventFields(b: Body) {
  const platform = clean(b.platform, 40) || "Google Meet";
  return {
    kind: b.kind === "internal" ? "internal" : "ae",
    title: clean(b.title, 160),
    meetingType: clean(b.meetingType, 60),
    stage: OPP_STAGES.includes(clean(b.stage, 30) as (typeof OPP_STAGES)[number]) ? clean(b.stage, 30) : "",
    startAt: Number(b.startAt) || 0,
    durationMin: Math.min(480, Math.max(15, Number(b.durationMin) || 30)),
    tz: clean(b.tz, 60),
    platform,
    company: clean(b.company, 160),
    domain: clean(b.domain, 160).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0],
    projectId: clean(b.projectId, 80),
    contactName: clean(b.contactName, 120),
    contactTitle: clean(b.contactTitle, 120),
    contactEmail: clean(b.contactEmail, 200).toLowerCase(),
    contactPhone: clean(b.contactPhone, 40),
    attendees: clean(b.attendees, 500),
    opportunityId: clean(b.opportunityId, 80),
    notes: clean(b.notes, 2000),
  };
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const f = eventFields(b);
  if (!f.title) return NextResponse.json({ error: "Give the meeting a title" }, { status: 400 });
  if (!f.startAt) return NextResponse.json({ error: "Pick a date and time" }, { status: 400 });
  if (f.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail)) return NextResponse.json({ error: "Enter a valid email" }, { status: 400 });
  const clash = await aeConflict({ companyId: me.companyId, aeEmail: me.email, start: f.startAt, durationMin: f.durationMin, tz: f.tz });
  if (clash) return NextResponse.json({ error: clash, conflict: true }, { status: 409 });
  await connectDB();
  const id = crypto.randomUUID();
  await AeEvent.create({
    id, companyId: me.companyId, ownerEmail: me.email, ...f,
    link: clean(b.link, 500) || (f.platform === "Google Meet" ? meetCode() : ""),
    status: "scheduled",
  });
  const hit = await loadAeMeeting(me, `ae:${id}`);
  return NextResponse.json({ ok: true, meeting: hit?.meeting || null });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const me = await aeIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an account executive" }, { status: 403 });
  const key = clean(b.key, 400);
  const hit = key ? await loadAeMeeting(me, key) : null;
  if (!hit) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  const own = hit.meeting.source !== "sdr";
  const action = clean(b.action, 20);
  const set: Record<string, unknown> = {};
  let push: Record<string, unknown> | undefined;

  if (action === "outcome") {
    const outcome = clean(b.outcome, 20);
    if (outcome && !AE_OUTCOMES.includes(outcome as (typeof AE_OUTCOMES)[number])) return NextResponse.json({ error: "Unknown outcome" }, { status: 400 });
    const feedback = clean(b.feedback, 2000);
    const reason = outcome === "disqualified" || outcome === "not_qualified" ? clean(b.disqualReason, 120) : "";
    const stage = clean(b.stage, 30);
    if (stage && !OPP_STAGES.includes(stage as (typeof OPP_STAGES)[number])) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
    if (own) {
      set.outcome = outcome;
      if (b.feedback !== undefined) set.feedback = feedback;
      set.disqualReason = reason;
      if (stage) set.stage = stage;
      if (outcome === "no_show") set.status = "noShow";
      else if (outcome) set.status = "done";
    } else {
      set.aeOutcome = outcome;
      if (b.feedback !== undefined) set.aeFeedback = feedback;
      set.aeDisqualReason = reason;
      if (stage) set.aeStage = stage;
      set.aeOutcomeAt = new Date();
      set.aeOutcomeBy = me.email;
      if (outcome === "no_show") set.meetingStatus = "noShow";
      else if (outcome && hit.meeting.rawStatus !== "notInterested") set.meetingStatus = "done";
    }
  } else if (action === "feedback") {
    set[own ? "feedback" : "aeFeedback"] = clean(b.feedback, 2000);
    if (b.disqualReason !== undefined) set[own ? "disqualReason" : "aeDisqualReason"] = clean(b.disqualReason, 120);
  } else if (action === "stage") {
    const stage = clean(b.stage, 30);
    if (!OPP_STAGES.includes(stage as (typeof OPP_STAGES)[number])) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
    set[own ? "stage" : "aeStage"] = stage;
  } else if (action === "note") {
    const text = clean(b.text, 2000);
    if (!text) return NextResponse.json({ error: "Write a note first" }, { status: 400 });
    push = { aeNotes: { by: me.email, byName: me.name, text, at: new Date() } };
  } else if (action === "link") {
    set[own ? "opportunityId" : "aeOpportunityId"] = clean(b.opportunityId, 80);
  } else if (own && (action === "edit" || action === "reschedule")) {
    const f = eventFields(b);
    if (!f.title || !f.startAt) return NextResponse.json({ error: "Title and time are required" }, { status: 400 });
    const clash = await aeConflict({ companyId: me.companyId, aeEmail: me.email, start: f.startAt, durationMin: f.durationMin, tz: f.tz, exclude: { eventId: hit.meeting.id } });
    if (clash) return NextResponse.json({ error: clash, conflict: true }, { status: 409 });
    Object.assign(set, f);
    const link = clean(b.link, 500);
    if (link) set.link = link;
    set.status = "scheduled";
  } else if (own && action === "cancel") {
    set.status = "cancelled";
  } else if (own && action === "complete") {
    set.status = "done";
  } else {
    return NextResponse.json({ error: own ? "Unknown action" : "SDR-booked meetings can only have their outcome, feedback, stage and notes changed here" }, { status: 400 });
  }

  const ok = await updateAeMeeting(me, key, set, push);
  if (!ok) return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
  if (!own && set.meetingStatus === "done" && hit.meeting.rawStatus !== "done") {
    const domain = meetingDomainOf(hit.meeting.email);
    if (domain) await addDomainsToDnc(hit.meeting.projectId, [domain], me.actor).catch(() => undefined);
  }
  const fresh = await loadAeMeeting(me, key);
  return NextResponse.json({ ok: true, meeting: fresh?.meeting || null });
}
