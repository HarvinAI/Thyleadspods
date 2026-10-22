import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { InboundSource } from "@/lib/models/inbound";
import { ingest, normalizeKnown, type Raw } from "@/lib/enterprise/inbound/pipeline";
import { limited, sourceByKey } from "@/lib/enterprise/inbound/public";

export const dynamic = "force-dynamic";

async function readBody(req: NextRequest): Promise<Raw | null> {
  const type = (req.headers.get("content-type") || "").toLowerCase();
  if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
    const fd = await req.formData().catch(() => null);
    if (!fd) return null;
    const out: Raw = {};
    fd.forEach((v, k) => { if (typeof v === "string") out[k] = k in out ? `${out[k]}, ${v}` : v; });
    return out;
  }
  const text = await req.text().catch(() => "");
  if (text.length > 256_000) return null;
  if (!text.trim()) return {};
  try { const j = JSON.parse(text); return j && typeof j === "object" ? (Array.isArray(j) ? { items: j } : j) : { value: String(j) }; } catch {
    const sp = new URLSearchParams(text);
    const out: Raw = {};
    sp.forEach((v, k) => { out[k] = v; });
    return Object.keys(out).length ? out : null;
  }
}

const pickId = (req: NextRequest, b: Raw) => String(req.headers.get("x-event-id") || req.headers.get("x-request-id") || req.headers.get("idempotency-key") || b.eventId || b.event_id || b.submission_id || b.submissionId || b.entry_id || b.response_id || "").slice(0, 120);

export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connectDB();
  const s = await sourceByKey(token, "webhook");
  if (!s) return NextResponse.json({ ok: false, error: "Unknown webhook" }, { status: 404 });
  return NextResponse.json({ ok: true, name: s.name, accepts: ["application/json", "application/x-www-form-urlencoded", "multipart/form-data"] });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connectDB();
  const source = await sourceByKey(token, "webhook");
  if (!source) return NextResponse.json({ ok: false, error: "Unknown webhook" }, { status: 404 });
  if (limited(`hook:${source.id}`, 300)) return NextResponse.json({ ok: false, error: "Too many requests" }, { status: 429 });
  const body = await readBody(req);
  if (!body) {
    await InboundSource.updateOne({ id: source.id }, { $inc: { failures: 1 }, $set: { lastError: "Received a body that could not be read (send JSON or form data, under 256 KB)", lastErrorAt: new Date() } });
    return NextResponse.json({ ok: false, error: "Could not read the body. Send JSON or form data." }, { status: 400 });
  }
  if (source.status === "paused") return NextResponse.json({ ok: true, ignored: "paused" }, { status: 202 });
  try {
    const known = normalizeKnown(body);
    const r = await ingest(source, body, { eventId: pickId(req, known.body) || pickId(req, body), form: String(known.form || body.form_name || body.formName || body.form || "").slice(0, 120) });
    return NextResponse.json({ ok: true, id: r.id, status: r.status, duplicate: !!r.duplicate });
  } catch (e) {
    await InboundSource.updateOne({ id: source.id }, { $inc: { failures: 1 }, $set: { lastError: (e as Error).message || "Could not store the submission", lastErrorAt: new Date() } }).catch(() => null);
    return NextResponse.json({ ok: false, error: "Temporary error, retry" }, { status: 503 });
  }
}
