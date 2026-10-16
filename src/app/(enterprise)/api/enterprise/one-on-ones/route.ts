import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import OneOnOne from "@/lib/models/one-on-one";
import Notification from "@/lib/models/notification";
import UserModel from "@/lib/models/user";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

type Row = { id: string; headEmail: string; headName?: string; memberEmail: string; memberName?: string; memberRole?: string; startAt: Date; durationMin?: number; agenda?: string; status?: string };

function shape(r: Row) {
  return {
    id: r.id, headEmail: r.headEmail, headName: r.headName || r.headEmail,
    memberEmail: r.memberEmail, memberName: r.memberName || r.memberEmail, memberRole: r.memberRole || "sdr",
    startAt: new Date(r.startAt).getTime(), durationMin: r.durationMin || 30, agenda: r.agenda || "", status: r.status || "scheduled",
  };
}

async function teamOf(companyId: string) {
  const rows = await UserModel.find({ companyId, accountType: "enterprise", entRole: { $in: ["sdr", "ae"] }, aeInactive: { $ne: true } })
    .select("email name entRole").sort({ name: 1 }).lean<Array<{ email: string; name?: string; entRole?: string }>>();
  return rows.map((r) => ({ email: r.email.toLowerCase(), name: r.name || r.email, role: r.entRole === "ae" ? "ae" : "sdr" }));
}

function when(ms: number): string {
  return new Date(ms).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not part of an enterprise workspace" }, { status: 403 });
  await connectDB();
  const head = me.entRole === "ent_admin";
  const member = (sp.get("member") || "").toLowerCase().trim();
  const filter: Record<string, unknown> = { companyId: me.companyId, status: "scheduled", startAt: { $gte: new Date(Date.now() - 60 * 60_000) } };
  if (!head) filter.memberEmail = me.email.toLowerCase();
  else if (member) filter.memberEmail = member;
  const rows = await OneOnOne.find(filter).sort({ startAt: 1 }).limit(50).lean<Row[]>();
  return NextResponse.json({ head, items: rows.map(shape), members: head ? await teamOf(me.companyId) : [] });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await enterpriseActor(String(b.actor || ""));
  if (!me || me.entRole !== "ent_admin") return NextResponse.json({ error: "Only the SDR Head can schedule 1:1s" }, { status: 403 });
  await connectDB();
  const memberEmail = String(b.memberEmail || "").toLowerCase().trim();
  const team = await teamOf(me.companyId);
  const member = team.find((t) => t.email === memberEmail);
  if (!member) return NextResponse.json({ error: "Pick someone from your team" }, { status: 400 });
  const startAt = Number(b.startAt);
  if (!Number.isFinite(startAt) || startAt < Date.now() - 5 * 60_000) return NextResponse.json({ error: "Pick a date and time in the future" }, { status: 400 });
  const durationMin = Math.min(180, Math.max(15, Number(b.durationMin) || 30));
  const agenda = String(b.agenda || "").trim().slice(0, 2000);
  const id = crypto.randomUUID();
  await OneOnOne.create({
    id, companyId: me.companyId, headEmail: me.email.toLowerCase(), headName: me.name || me.email,
    memberEmail, memberName: member.name, memberRole: member.role, startAt: new Date(startAt), durationMin, agenda,
  });
  await Notification.create({
    forRole: "pod", forUserEmail: memberEmail, kind: "one-on-one",
    message: `${me.name || "Your SDR Head"} scheduled a 1:1 with you on ${when(startAt)} (${durationMin} min)${agenda ? ` — ${agenda.slice(0, 120)}` : ""}`,
    meta: { oneOnOneId: id, companyId: me.companyId },
  }).catch(() => undefined);
  const saved = await OneOnOne.findOne({ id }).lean<Row | null>();
  return NextResponse.json({ ok: true, item: saved ? shape(saved) : null });
}

export async function DELETE(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me || me.entRole !== "ent_admin") return NextResponse.json({ error: "Only the SDR Head can cancel 1:1s" }, { status: 403 });
  await connectDB();
  const row = await OneOnOne.findOne({ id: sp.get("id") || "", companyId: me.companyId }).lean<Row | null>();
  if (!row) return NextResponse.json({ error: "1:1 not found" }, { status: 404 });
  await OneOnOne.updateOne({ id: row.id }, { $set: { status: "cancelled" } });
  await Notification.create({
    forRole: "pod", forUserEmail: row.memberEmail, kind: "one-on-one",
    message: `${me.name || "Your SDR Head"} cancelled your 1:1 on ${when(new Date(row.startAt).getTime())}`,
    meta: { oneOnOneId: row.id, companyId: me.companyId },
  }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
