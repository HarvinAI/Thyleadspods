import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import HeyreachEvent from "@/lib/models/heyreach-event";

export const dynamic = "force-dynamic";

function pick(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

export async function POST(req: NextRequest) {
  const secret = process.env.HEYREACH_WEBHOOK_SECRET || "";
  if (secret) {
    const provided = req.nextUrl.searchParams.get("secret") || req.headers.get("x-webhook-secret") || "";
    if (provided !== secret) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const lead = (body.lead || body.profile || {}) as Record<string, unknown>;
  const campaign = (body.campaign || {}) as Record<string, unknown>;

  await connectDB();
  await HeyreachEvent.create({
    eventType: pick(body, ["eventType", "type", "event"]),
    campaignId: pick(body, ["campaignId"]) || pick(campaign, ["id", "campaignId"]),
    campaignName: pick(body, ["campaignName"]) || pick(campaign, ["name"]),
    accountId: pick(body, ["accountId", "linkedInAccountId", "senderId"]),
    leadProfileUrl: pick(lead, ["profileUrl", "linkedinUrl", "url"]) || pick(body, ["profileUrl"]),
    leadName: pick(lead, ["name", "fullName", "firstName"]) || pick(body, ["leadName"]),
    message: pick(body, ["message", "text", "messageText"]),
    payload: body,
    receivedAt: new Date(),
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
