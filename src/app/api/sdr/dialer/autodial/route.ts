import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import AutodialSession from "@/lib/models/autodial-session";
import { newSessionId } from "@/lib/autodial";
import { dialerConfigured, listUsers } from "@/lib/dialer";
import { toE164 } from "@/lib/dialer-number";
import { sdrDialerContext } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

type Lean = {
  sessionId: string; title?: string; status: string; cursor: number; inFlightIndex?: number; gapSeconds: number;
  contacts?: Array<{ name?: string; number?: string; company?: string; status?: string; callStatus?: string }>;
  lastError?: string; startedAt?: Date;
};

function view(s: Lean) {
  const contacts = s.contacts || [];
  const current = typeof s.inFlightIndex === "number" && s.inFlightIndex >= 0 ? contacts[s.inFlightIndex] : null;
  return {
    sessionId: s.sessionId,
    title: s.title || "",
    status: s.status,
    total: contacts.length,
    dialled: contacts.filter((c) => c.status === "done" || c.status === "failed").length,
    answered: contacts.filter((c) => /^answer/i.test(c.callStatus || "")).length,
    current: current ? { name: current.name || "", number: current.number || "", company: current.company || "" } : null,
    lastError: s.lastError || "",
    startedAt: s.startedAt ? new Date(s.startedAt).toISOString() : null,
  };
}

export async function GET(req: NextRequest) {
  const ctx = await sdrDialerContext(req.nextUrl.searchParams.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  await connectDB();
  const s = await AutodialSession.findOne({ userEmail: ctx.seat.seat, createdBy: ctx.me.email, status: { $in: ["running", "paused"] } })
    .sort({ createdAt: -1 })
    .lean<Lean | null>();
  return NextResponse.json({ session: s ? view(s) : null });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await sdrDialerContext(String(body.actor || ""));
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.demo) return NextResponse.json({ error: "Sample workspace: AutoDial does not place calls." }, { status: 400 });
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  if (!ctx.seat.canCall) return NextResponse.json({ error: "You can't start AutoDial on this line." }, { status: 403 });

  const raw = Array.isArray(body.contacts) ? body.contacts : [];
  const contacts = raw
    .map((c: { name?: string; number?: string; role?: string; company?: string; client?: string }) => ({
      name: String(c?.name || "").trim(),
      number: toE164(String(c?.number || "")),
      role: String(c?.role || "").trim(),
      company: String(c?.company || "").trim(),
      client: String(c?.client || "").trim(),
    }))
    .filter((c: { number: string }) => c.number.replace(/\D/g, "").length >= 10)
    .slice(0, 200);
  if (contacts.length === 0) return NextResponse.json({ error: "Your queue has no contacts with a phone number." }, { status: 400 });

  const users = await listUsers();
  const seatOk = users.ok && users.data.some((u) => (u.email || "").toLowerCase() === ctx.seat.seat && u.is_active);
  if (!seatOk) return NextResponse.json({ error: "Your calling seat is not set up yet. Ask your admin to add you as a Dialer user." }, { status: 400 });

  await connectDB();
  const running = await AutodialSession.findOne({ userEmail: ctx.seat.seat, status: "running" }).select("sessionId").lean<{ sessionId: string } | null>();
  if (running) return NextResponse.json({ error: "AutoDial is already running on your line." }, { status: 409 });

  const sessionId = newSessionId();
  await AutodialSession.create({
    sessionId,
    title: `Calling queue ${new Date().toISOString().slice(0, 10)}`,
    userEmail: ctx.seat.seat,
    virtualNumber: ctx.seat.number || "",
    createdBy: ctx.me.email,
    contacts,
    gapSeconds: Math.max(10, Number(body.gapSeconds) || 20),
    status: "running",
    cursor: 0,
    inFlightIndex: -1,
  });
  return NextResponse.json({ ok: true, sessionId, total: contacts.length });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ctx = await sdrDialerContext(String(body.actor || ""));
  if (ctx instanceof NextResponse) return ctx;
  const sessionId = String(body.sessionId || "").trim();
  const action = String(body.action || "").trim();
  if (!sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  await connectDB();
  const own = { sessionId, userEmail: ctx.seat.seat, createdBy: ctx.me.email };
  const s = await AutodialSession.findOne(own).select("status").lean<{ status: string } | null>();
  if (!s) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  if (s.status === "completed" || s.status === "stopped") return NextResponse.json({ error: "This session has already finished." }, { status: 409 });
  if (action === "resume") await AutodialSession.updateOne(own, { $set: { status: "running", lastError: "", nextDialAt: null } });
  else if (action === "pause") await AutodialSession.updateOne(own, { $set: { status: "paused" } });
  else if (action === "stop") await AutodialSession.updateOne(own, { $set: { status: "stopped", finishedAt: new Date() } });
  else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
