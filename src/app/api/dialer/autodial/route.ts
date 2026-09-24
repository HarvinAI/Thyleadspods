import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import AutodialSession from "@/lib/models/autodial-session";
import { newSessionId } from "@/lib/autodial";
import { defaultDialerUser, dialerConfigured } from "@/lib/dialer";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { toE164 } from "@/lib/dialer-number";

export const dynamic = "force-dynamic";
export const maxDuration = 25;

const MAX_CONTACTS = 500;
const MIN_GAP_SECONDS = 5;

type Lean = { sessionId: string; title?: string; userEmail: string; status: string; cursor: number; gapSeconds: number; contacts?: Array<{ status?: string; callStatus?: string; durationMinutes?: number; client?: string }>; startedAt?: Date; finishedAt?: Date | null; lastError?: string; virtualNumber?: string };

function summarise(s: Lean) {
  const contacts = s.contacts || [];
  const done = contacts.filter((c) => c.status === "done").length;
  const failed = contacts.filter((c) => c.status === "failed").length;
  const answered = contacts.filter((c) => /^answer/i.test(c.callStatus || "")).length;
  return {
    sessionId: s.sessionId,
    title: s.title || "",
    userEmail: s.userEmail,
    virtualNumber: s.virtualNumber || "",
    status: s.status,
    gapSeconds: s.gapSeconds,
    total: contacts.length,
    dialled: done + failed,
    answered,
    failed,
    clients: Array.from(new Set(contacts.map((c) => c.client || "").filter(Boolean))),
    startedAt: s.startedAt ? new Date(s.startedAt).toISOString() : null,
    finishedAt: s.finishedAt ? new Date(s.finishedAt).toISOString() : null,
    lastError: s.lastError || "",
  };
}

export async function GET(req: NextRequest) {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim());
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const sessionId = sp.get("sessionId") || "";
  if (sessionId) {
    const s = await AutodialSession.findOne({ sessionId }).lean<Lean & { contacts?: Array<{ client?: string }> } | null>();
    if (!s) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    if (scope.client) {
      const clients = new Set((s.contacts || []).map((c) => (c.client || "").toLowerCase()).filter(Boolean));
      if (!clients.has(scope.client.toLowerCase())) {
        return NextResponse.json({ error: "That is not your session." }, { status: 403 });
      }
    }
    return NextResponse.json({ session: summarise(s), contacts: s.contacts || [] });
  }
  const q = scope.client ? { "contacts.client": new RegExp(`^${scope.client.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } : {};
  const list = await AutodialSession.find(q).sort({ createdAt: -1 }).limit(50).lean<Lean[]>();
  return NextResponse.json({ configured: dialerConfigured(), scope: scope.scope, client: scope.client, sessions: list.map(summarise) });
}

export async function POST(req: NextRequest) {
  if (!dialerConfigured()) return NextResponse.json({ error: "The dialer is not connected yet." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  const title = String(body.title || "").trim();
  const gapSeconds = Math.max(MIN_GAP_SECONDS, Number(body.gapSeconds) || 20);
  const raw = Array.isArray(body.contacts) ? body.contacts : [];

  const contacts = raw
    .map((c: { name?: string; number?: string; role?: string; company?: string; client?: string }) => ({
      name: String(c?.name || "").trim(),
      number: toE164(String(c?.number || "")),
      role: String(c?.role || "").trim(),
      company: String(c?.company || "").trim(),
      client: String(c?.client || "").trim(),
    }))
    .filter((c: { number: string }) => c.number.length >= 8)
    .slice(0, MAX_CONTACTS);

  if (contacts.length === 0) return NextResponse.json({ error: "Add at least one contact with a valid number" }, { status: 400 });

  const userEmail = String(body.userEmail || "").trim().toLowerCase() || await defaultDialerUser();
  if (!userEmail) return NextResponse.json({ error: "No calling user is set up on the account." }, { status: 400 });

  const sessionId = newSessionId();
  await AutodialSession.create({
    sessionId,
    title: title || `Autodial ${new Date().toISOString().slice(0, 10)}`,
    userEmail,
    virtualNumber: String(body.virtualNumber || "").trim(),
    createdBy: String(body.actor || "").trim().toLowerCase(),
    contacts,
    gapSeconds,
    status: "paused",
    cursor: 0,
    inFlightIndex: -1,
  });
  return NextResponse.json({ ok: true, sessionId, total: contacts.length });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const sessionId = String(body.sessionId || "").trim();
  const action = String(body.action || "").trim();
  if (!sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  await connectDB();

  const s = await AutodialSession.findOne({ sessionId }).select("status").lean<{ status: string } | null>();
  if (!s) return NextResponse.json({ error: "Session not found" }, { status: 404 });
  if (s.status === "completed") return NextResponse.json({ error: "This session has already finished." }, { status: 409 });

  if (action === "start") {
    await AutodialSession.updateOne({ sessionId }, { $set: { status: "running", lastError: "", nextDialAt: null } });
  } else if (action === "pause") {
    await AutodialSession.updateOne({ sessionId }, { $set: { status: "paused" } });
  } else if (action === "stop") {
    await AutodialSession.updateOne({ sessionId }, { $set: { status: "stopped", finishedAt: new Date() } });
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get("sessionId") || "";
  if (!sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  await connectDB();
  await AutodialSession.deleteOne({ sessionId, status: { $ne: "running" } });
  return NextResponse.json({ ok: true });
}
