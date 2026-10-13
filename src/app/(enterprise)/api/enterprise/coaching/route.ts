import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import CoachingPlan from "@/lib/models/coaching-plan";
import UserModel from "@/lib/models/user";
import Notification from "@/lib/models/notification";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { aeIdentity } from "@/lib/enterprise/ae-scope";

export const dynamic = "force-dynamic";

type Who =
  | { kind: "head"; email: string; name: string; companyId: string }
  | { kind: "member"; email: string; name: string; companyId: string; readOnly: boolean };

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function ymd(v: unknown): string {
  const s = clean(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

async function resolve(actor: string, scope: string): Promise<Who | null> {
  if (scope !== "mine") {
    const head = await enterpriseActor(actor);
    if (head && head.entRole === "ent_admin") return { kind: "head", email: head.email.toLowerCase(), name: head.name || head.email, companyId: head.companyId };
  }
  const sdr = await sdrIdentity(actor);
  if (sdr) return { kind: "member", email: sdr.email, name: sdr.name, companyId: sdr.companyId, readOnly: sdr.viaImpersonation };
  const ae = await aeIdentity(actor);
  if (ae) return { kind: "member", email: ae.email, name: ae.name, companyId: ae.companyId, readOnly: ae.viaImpersonation };
  if (scope === "mine") {
    const head = await enterpriseActor(actor);
    if (head && head.entRole === "ent_admin") return { kind: "head", email: head.email.toLowerCase(), name: head.name || head.email, companyId: head.companyId };
  }
  return null;
}

type PlanDoc = Record<string, unknown> & { id: string };

function ms(v: unknown): number {
  return v ? new Date(String(v)).getTime() || 0 : 0;
}

function shape(p: PlanDoc) {
  const actions = Array.isArray(p.actions) ? (p.actions as Array<Record<string, unknown>>) : [];
  const comments = Array.isArray(p.comments) ? (p.comments as Array<Record<string, unknown>>) : [];
  const activity = Array.isArray(p.activity) ? (p.activity as Array<Record<string, unknown>>) : [];
  return {
    id: p.id,
    memberEmail: String(p.memberEmail || ""),
    memberName: String(p.memberName || ""),
    memberRole: String(p.memberRole || "sdr") as "sdr" | "ae",
    skill: String(p.skill || ""),
    goal: String(p.goal || ""),
    actions: actions.map((a) => ({ id: String(a.id), text: String(a.text || ""), dueAt: ms(a.dueAt), done: !!a.done, doneAt: ms(a.doneAt) })),
    startDate: String(p.startDate || ""),
    reviewDate: String(p.reviewDate || ""),
    status: String(p.status || "active") as "active" | "completed" | "cancelled",
    comments: comments.map((c) => ({ by: String(c.by || ""), byName: String(c.byName || ""), text: String(c.text || ""), at: ms(c.at) })),
    activity: activity.map((c) => ({ by: String(c.by || ""), byName: String(c.byName || ""), text: String(c.text || ""), at: ms(c.at) })),
    createdBy: String(p.createdBy || ""),
    createdByName: String(p.createdByName || ""),
    createdAt: ms(p.createdAt),
    updatedAt: ms(p.updatedAt),
    completedAt: ms(p.completedAt),
  };
}

function actionsFrom(raw: unknown, prev: Array<Record<string, unknown>> = []) {
  if (!Array.isArray(raw)) return null;
  const byId = new Map(prev.map((a) => [String(a.id), a]));
  return (raw as Array<Record<string, unknown>>).slice(0, 30).map((a) => {
    const id = clean(a.id, 60) || crypto.randomUUID();
    const old = byId.get(id);
    const due = ymd(a.dueAt) || (typeof a.dueAt === "number" && a.dueAt > 0 ? new Date(a.dueAt).toISOString().slice(0, 10) : "");
    return {
      id,
      text: clean(a.text, 300),
      dueAt: due ? new Date(`${due}T12:00:00Z`) : null,
      done: old ? !!old.done : false,
      doneAt: old ? (old.doneAt as Date | null) || null : null,
    };
  }).filter((a) => a.text);
}

async function teamMembers(companyId: string) {
  const rows = await UserModel.find({ companyId, accountType: "enterprise", entRole: { $in: ["sdr", "ae"] }, aeInactive: { $ne: true } })
    .select("email name entRole jobTitle")
    .sort({ name: 1 })
    .lean<Array<{ email: string; name?: string; entRole?: string; jobTitle?: string }>>();
  return rows.map((r) => ({
    email: String(r.email || "").toLowerCase(),
    name: r.name || String(r.email || "").split("@")[0],
    role: (r.entRole === "ae" ? "ae" : "sdr") as "sdr" | "ae",
    title: r.jobTitle || (r.entRole === "ae" ? "Account Executive" : "SDR"),
  }));
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const who = await resolve(sp.get("actor") || "", clean(sp.get("scope"), 10));
  if (!who) return NextResponse.json({ error: "No access to coaching plans" }, { status: 403 });
  await connectDB();
  const filter: Record<string, unknown> = { companyId: who.companyId };
  if (who.kind === "member") filter.memberEmail = who.email;
  else {
    const member = clean(sp.get("member"), 200).toLowerCase();
    if (member) filter.memberEmail = member;
  }
  const rows = await CoachingPlan.find(filter).sort({ updatedAt: -1 }).limit(300).lean<PlanDoc[]>();
  return NextResponse.json({
    role: who.kind,
    readOnly: who.kind === "member" ? who.readOnly : false,
    me: { email: who.email, name: who.name },
    plans: rows.map(shape),
    members: who.kind === "head" ? await teamMembers(who.companyId) : [],
  });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const who = await resolve(String(b.actor || ""), "");
  if (!who || who.kind !== "head") return NextResponse.json({ error: "Only the Head of SDR can create coaching plans" }, { status: 403 });
  await connectDB();
  const memberEmail = clean(b.memberEmail, 200).toLowerCase();
  const members = await teamMembers(who.companyId);
  const member = members.find((m) => m.email === memberEmail);
  if (!member) return NextResponse.json({ error: "Pick an SDR or AE from your team" }, { status: 400 });
  const skill = clean(b.skill, 80);
  if (!skill) return NextResponse.json({ error: "Choose the skill to improve" }, { status: 400 });
  const actions = actionsFrom(b.actions) || [];
  if (!actions.length) return NextResponse.json({ error: "Add at least one action step" }, { status: 400 });
  const startDate = ymd(b.startDate) || new Date().toISOString().slice(0, 10);
  const reviewDate = ymd(b.reviewDate);
  if (reviewDate && reviewDate < startDate) return NextResponse.json({ error: "The review date can't be before the start date" }, { status: 400 });
  const id = crypto.randomUUID();
  await CoachingPlan.create({
    id, companyId: who.companyId, memberEmail, memberName: member.name, memberRole: member.role,
    skill, goal: clean(b.goal, 1000), actions, startDate, reviewDate, status: "active",
    createdBy: who.email, createdByName: who.name,
    activity: [{ by: who.email, byName: who.name, text: "Plan created", at: new Date() }],
  });
  await Notification.create({
    forRole: "pod", forUserEmail: memberEmail, kind: "coaching-plan",
    message: `${who.name} created a coaching plan for you: ${skill}`,
    actionLabel: "Open plan",
    actionUrl: member.role === "ae" ? `/ae/performance?coaching=${id}` : `/profile?tab=coaching&plan=${id}`,
    meta: { planId: id, companyId: who.companyId },
  }).catch(() => undefined);
  const saved = await CoachingPlan.findOne({ id }).lean<PlanDoc | null>();
  return NextResponse.json({ ok: true, plan: saved ? shape(saved) : null });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const who = await resolve(String(b.actor || ""), clean(b.scope, 10));
  if (!who) return NextResponse.json({ error: "No access to coaching plans" }, { status: 403 });
  await connectDB();
  const id = clean(b.id, 80);
  const filter: Record<string, unknown> = { id, companyId: who.companyId };
  if (who.kind === "member") filter.memberEmail = who.email;
  const cur = await CoachingPlan.findOne(filter).lean<PlanDoc | null>();
  if (!cur) return NextResponse.json({ error: "Coaching plan not found" }, { status: 404 });
  const action = clean(b.action, 20);
  const set: Record<string, unknown> = {};
  const push: Record<string, unknown> = {};
  const log = (text: string) => { push.activity = { by: who.email, byName: who.name, text, at: new Date() }; };
  const prevActions = Array.isArray(cur.actions) ? (cur.actions as Array<Record<string, unknown>>) : [];

  if (who.kind === "member" && who.readOnly && action !== "noop") {
    return NextResponse.json({ error: "You're viewing this workspace read-only" }, { status: 403 });
  }

  if (action === "toggle") {
    if (cur.status !== "active") return NextResponse.json({ error: "This plan is no longer active" }, { status: 400 });
    const stepId = clean(b.stepId, 60);
    const step = prevActions.find((a) => String(a.id) === stepId);
    if (!step) return NextResponse.json({ error: "Step not found" }, { status: 404 });
    const done = !step.done;
    set.actions = prevActions.map((a) => (String(a.id) === stepId ? { ...a, done, doneAt: done ? new Date() : null } : a));
    log(`${done ? "Completed" : "Reopened"}: ${String(step.text || "")}`);
  } else if (action === "comment") {
    const text = clean(b.text, 1000);
    if (!text) return NextResponse.json({ error: "Write a comment first" }, { status: 400 });
    push.comments = { by: who.email, byName: who.name, text, at: new Date() };
  } else if (who.kind !== "head") {
    return NextResponse.json({ error: "Only the Head of SDR can change this plan" }, { status: 403 });
  } else if (action === "edit") {
    const skill = clean(b.skill, 80);
    if (!skill) return NextResponse.json({ error: "Choose the skill to improve" }, { status: 400 });
    const actions = actionsFrom(b.actions, prevActions);
    if (!actions || !actions.length) return NextResponse.json({ error: "Add at least one action step" }, { status: 400 });
    const startDate = ymd(b.startDate) || String(cur.startDate || "");
    const reviewDate = ymd(b.reviewDate);
    if (reviewDate && startDate && reviewDate < startDate) return NextResponse.json({ error: "The review date can't be before the start date" }, { status: 400 });
    Object.assign(set, { skill, goal: clean(b.goal, 1000), actions, startDate, reviewDate });
    log("Plan updated");
  } else if (action === "complete") {
    Object.assign(set, { status: "completed", completedAt: new Date() });
    log("Marked completed");
  } else if (action === "cancel") {
    Object.assign(set, { status: "cancelled" });
    log("Plan cancelled");
  } else if (action === "reopen") {
    Object.assign(set, { status: "active", completedAt: null });
    log("Plan reopened");
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length) update.$set = set;
  if (Object.keys(push).length) update.$push = push;
  await CoachingPlan.updateOne({ id }, update);
  if (who.kind === "member" && action === "comment" && cur.createdBy) {
    await Notification.create({
      forRole: "pod", forUserEmail: String(cur.createdBy), kind: "coaching-plan",
      message: `${who.name} commented on their coaching plan (${String(cur.skill)})`,
      actionLabel: "Open team", actionUrl: "/team", meta: { planId: id },
    }).catch(() => undefined);
  }
  const saved = await CoachingPlan.findOne({ id }).lean<PlanDoc | null>();
  return NextResponse.json({ ok: true, plan: saved ? shape(saved) : null });
}
