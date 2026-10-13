import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import TwilioCall from "@/lib/models/twilio-call";
import { twilioActor } from "@/lib/thyleads/twilio-access";
import { twilioClient, twilioConfigured } from "@/lib/thyleads/twilio";
import { wrap } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

type Row = {
  callSid: string; direction: string; from: string; to: string; actorEmail: string; callerId: string;
  status: string; duration: number; startedAt: string | null; recordingSid: string; recordingDuration: number;
  notes: string; outcome: string; source: "portal" | "twilio";
};

const OUTCOMES = ["", "connected", "voicemail", "no-answer", "wrong-number", "callback", "interested", "not-interested"];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function twilioRecent(): Promise<Row[]> {
  if (!twilioConfigured()) return [];
  return wrap("twilio:calls:recent", 30_000, async () => {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const calls = await twilioClient().calls.list({ startTimeAfter: since, limit: 300 }).catch(() => []);
    return calls.filter((c) => !c.parentCallSid).map((c) => ({
      callSid: c.sid,
      direction: String(c.direction || "").startsWith("inbound") ? "inbound" : "outbound",
      from: c.from || "", to: c.to || "", actorEmail: "", callerId: c.from || "",
      status: c.status || "", duration: Number(c.duration) || 0,
      startedAt: c.startTime ? new Date(c.startTime).toISOString() : (c.dateCreated ? new Date(c.dateCreated).toISOString() : null),
      recordingSid: "", recordingDuration: 0, notes: "", outcome: "", source: "twilio" as const,
    }));
  });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await twilioActor(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  await connectDB();
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const per = Math.min(100, Math.max(5, Number(sp.get("per")) || 15));
  const q = (sp.get("q") || "").trim();
  const direction = sp.get("direction") || "";
  const status = sp.get("status") || "";
  const filter: Record<string, unknown> = {};
  if (!me.admin) filter.actorEmail = me.email;
  const docs = await TwilioCall.find(filter).sort({ createdAt: -1 }).limit(1000).lean<Array<Record<string, unknown>>>();
  const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);
  const mine: Row[] = docs.map((d) => ({
    callSid: String(d.callSid), direction: String(d.direction || "outbound"), from: String(d.from || ""), to: String(d.to || ""),
    actorEmail: String(d.actorEmail || ""), callerId: String(d.callerId || ""), status: String(d.status || ""),
    duration: Number(d.duration) || 0, startedAt: iso(d.startedAt || d.createdAt), recordingSid: String(d.recordingSid || ""),
    recordingDuration: Number(d.recordingDuration) || 0, notes: String(d.notes || ""), outcome: String(d.outcome || ""), source: "portal",
  }));
  const seen = new Set(mine.map((r) => r.callSid));
  const extra = me.admin ? (await twilioRecent().catch(() => [])).filter((r) => !seen.has(r.callSid)) : [];
  let rows = [...mine, ...extra].sort((a, b) => (b.startedAt || "").localeCompare(a.startedAt || ""));
  if (direction) rows = rows.filter((r) => r.direction === direction);
  if (status) rows = rows.filter((r) => (status === "missed" ? ["no-answer", "busy", "failed", "canceled"].includes(r.status) : r.status === status));
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    rows = rows.filter((r) => rx.test(r.to) || rx.test(r.from) || rx.test(r.actorEmail) || rx.test(r.notes));
  }
  const total = rows.length;
  const start = (page - 1) * per;
  return NextResponse.json({
    calls: rows.slice(start, start + per),
    total, page, pages: Math.max(1, Math.ceil(total / per)),
    stats: {
      total: rows.length,
      completed: rows.filter((r) => r.status === "completed").length,
      missed: rows.filter((r) => ["no-answer", "busy", "failed", "canceled"].includes(r.status)).length,
      minutes: Math.round(rows.reduce((s, r) => s + r.duration, 0) / 60),
    },
    outcomes: OUTCOMES.filter(Boolean),
    admin: me.admin,
  });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { actor?: string; callSid?: string; notes?: string; outcome?: string };
  const me = await twilioActor(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "You don't have access to Twilio calling." }, { status: 403 });
  const callSid = String(b.callSid || "").trim();
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) return NextResponse.json({ error: "Unknown call" }, { status: 400 });
  const outcome = String(b.outcome ?? "").trim();
  if (b.outcome !== undefined && !OUTCOMES.includes(outcome)) return NextResponse.json({ error: "Unknown outcome" }, { status: 400 });
  await connectDB();
  const existing = await TwilioCall.findOne({ callSid }).select("actorEmail").lean<{ actorEmail?: string } | null>();
  if (existing && !me.admin && existing.actorEmail !== me.email) return NextResponse.json({ error: "That isn't your call" }, { status: 403 });
  if (!existing && !me.admin) return NextResponse.json({ error: "Unknown call" }, { status: 404 });
  const set: Record<string, unknown> = {};
  if (b.notes !== undefined) set.notes = String(b.notes).slice(0, 2000);
  if (b.outcome !== undefined) set.outcome = outcome;
  await TwilioCall.updateOne({ callSid }, { $set: set, $setOnInsert: { callSid } }, { upsert: true });
  return NextResponse.json({ ok: true });
}
