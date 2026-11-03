import { NextRequest, NextResponse } from "next/server";
import { applyWebhook } from "@/lib/telephony/service";

export const dynamic = "force-dynamic";

async function readPayload(req: NextRequest): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) return (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const form = await req.formData().catch(() => null);
  form?.forEach((v, k) => { out[k] = typeof v === "string" ? v : ""; });
  if (typeof out.Legs === "string") { try { out.Legs = JSON.parse(out.Legs as string); } catch { delete out.Legs; } }
  return out;
}

export async function POST(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t") || "";
  const ok = await applyWebhook(token, await readPayload(req)).catch(() => false);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Unknown hook" }, { status: 404 });
}
