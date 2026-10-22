import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { InboundSource } from "@/lib/models/inbound";
import { ingest } from "@/lib/enterprise/inbound/pipeline";
import { formMatches, limited, originAllowed, sourceByKey } from "@/lib/enterprise/inbound/public";

export const dynamic = "force-dynamic";

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const reply = (origin: string, body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: cors(origin) });

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get("origin") || "") });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") || "";
  const text = await req.text().catch(() => "");
  if (text.length > 64_000) return reply(origin, { ok: false, error: "Payload too large" }, 413);
  let body: { k?: string; type?: string; eventId?: string; form?: string; page?: string; fields?: Record<string, unknown>; consent?: boolean | null };
  try { body = JSON.parse(text || "{}"); } catch { return reply(origin, { ok: false, error: "Invalid JSON" }, 400); }
  await connectDB();
  const source = await sourceByKey(String(body.k || ""), "snippet");
  if (!source) return reply(origin, { ok: false, error: "Unknown site key" }, 404);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (limited(`${source.id}:${ip}`)) return reply(origin, { ok: false, error: "Too many requests" }, 429);
  const pageOrigin = origin || (() => { try { return new URL(String(body.page || "")).origin; } catch { return ""; } })();
  if (!originAllowed(source, pageOrigin)) {
    if (body.type === "submit") await InboundSource.updateOne({ id: source.id }, { $set: { lastError: `Blocked a form submission from ${pageOrigin || "an unknown site"}: it is not in the allowed domains`, lastErrorAt: new Date() }, $inc: { failures: 1 } });
    return reply(origin, { ok: false, error: "This site is not allowed for this key" }, 403);
  }
  if (source.status === "paused") return reply(origin, { ok: true, ignored: "paused" }, 202);

  if (body.type === "ping") {
    await InboundSource.updateOne({ id: source.id }, { $set: { lastPingAt: new Date(), lastPingOrigin: pageOrigin, ...(source.status !== "connected" ? { status: "connected", lastError: "" } : {}) } });
    return reply(origin, { ok: true, forms: source.forms || [] });
  }
  if (body.type !== "submit") return reply(origin, { ok: false, error: "Unknown event type" }, 400);
  if (!formMatches(source.forms, String(body.form || ""))) return reply(origin, { ok: true, ignored: "form not configured" }, 202);
  const fields = body.fields && typeof body.fields === "object" ? body.fields : {};
  if (!Object.keys(fields).length) return reply(origin, { ok: false, error: "No fields" }, 400);
  try {
    const r = await ingest(source, fields, { eventId: String(body.eventId || ""), form: String(body.form || "").split("|")[0], page: String(body.page || "").slice(0, 500), consent: typeof body.consent === "boolean" ? body.consent : null });
    return reply(origin, { ok: true, id: r.id, duplicate: !!r.duplicate });
  } catch (e) {
    await InboundSource.updateOne({ id: source.id }, { $inc: { failures: 1 }, $set: { lastError: (e as Error).message || "Could not store the submission", lastErrorAt: new Date() } }).catch(() => null);
    return reply(origin, { ok: false, error: "Temporary error, retry" }, 503);
  }
}
