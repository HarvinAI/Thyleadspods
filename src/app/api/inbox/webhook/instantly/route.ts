import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxSyncState from "@/lib/models/inbox-sync-state";
import { ingestInstantlyReply, findInstantlyCampaign } from "@/lib/instantly-inbox";

export const dynamic = "force-dynamic";

type Payload = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

function pick(p: Payload, keys: string[]): string {
  const nested = (p.data && typeof p.data === "object" ? p.data : {}) as Payload;
  const lead = (p.lead && typeof p.lead === "object" ? p.lead : {}) as Payload;
  for (const k of keys) {
    const v = str(p[k]) || str(nested[k]) || str(lead[k]);
    if (v) return v;
  }
  return "";
}

const CAMPAIGN_KEYS = ["campaign_id", "campaignId", "campaign"];
const EMAIL_KEYS = ["lead_email", "leadEmail", "from_address_email", "from_email", "email", "from"];
const BODY_KEYS = ["reply_html", "reply_text", "reply_body", "reply_text_snippet", "html", "text", "body", "message"];
const SUBJECT_KEYS = ["reply_subject", "subject", "email_subject"];
const TIME_KEYS = ["timestamp", "event_timestamp", "reply_time", "time", "date"];
const MESSAGE_KEYS = ["message_id", "reply_message_id", "email_id", "id"];
const SENDER_KEYS = ["email_account", "from_email_account", "sender_email", "eaccount"];

const NOT_A_REPLY = /(sent|open|click|bounce|unsubscrib|complet|unsubscribe|lead_added|campaign_)/i;
function isReplyEvent(p: Payload): boolean {
  const t = (pick(p, ["event_type", "eventType", "event", "type"]) || "").toLowerCase();
  if (!t) return true;
  if (t.includes("reply")) return true;
  return !NOT_A_REPLY.test(t);
}

function parseDate(s: string): Date | null {
  if (!s) return null;
  const n = Number(s);
  const d = Number.isFinite(n) && s.length >= 10 && /^\d+$/.test(s)
    ? new Date(n < 1e12 ? n * 1000 : n)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try { raw = await req.json(); } catch { raw = null; }
  console.log("[instantly-webhook] received:", JSON.stringify(raw)?.slice(0, 4000));

  const events: Payload[] = Array.isArray(raw)
    ? (raw as Payload[])
    : raw && typeof raw === "object" && Array.isArray((raw as { events?: unknown }).events)
      ? ((raw as { events: Payload[] }).events)
      : raw
        ? [raw as Payload]
        : [];
  if (events.length === 0) return NextResponse.json({ ok: true, processed: 0 });

  const expected = (process.env.INBOX_WEBHOOK_SECRET || "").trim();
  const provided = req.headers.get("x-instantly-secret")
    || req.headers.get("x-webhook-secret")
    || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
    || req.nextUrl.searchParams.get("secret")
    || "";
  const secretOk = !!expected && provided === expected;
  if (expected && provided && !secretOk) {
    console.warn("[instantly-webhook] rejected: secret mismatch");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  const replies = events.filter(isReplyEvent);
  const results: Array<{ threadKey?: string; email?: string; skipped?: string }> = [];

  for (const e of replies.slice(0, 50)) {
    const campaignExternalId = pick(e, CAMPAIGN_KEYS);
    const email = pick(e, EMAIL_KEYS).toLowerCase();
    if (!campaignExternalId || !email) {
      results.push({ skipped: `missing ${!campaignExternalId ? "campaign_id" : "lead_email"}` });
      continue;
    }

    const campaign = await findInstantlyCampaign(campaignExternalId);
    if (!campaign && !secretOk) {
      results.push({ skipped: `unknown campaign ${campaignExternalId}` });
      continue;
    }

    const { threadKey } = await ingestInstantlyReply({
      campaignExternalId,
      email,
      subject: pick(e, SUBJECT_KEYS),
      body: pick(e, BODY_KEYS),
      time: parseDate(pick(e, TIME_KEYS)) || new Date(),
      sender: pick(e, SENDER_KEYS),
      providerMessageId: pick(e, MESSAGE_KEYS),
      firstName: pick(e, ["firstName", "first_name", "lead_first_name"]),
      lastName: pick(e, ["lastName", "last_name", "lead_last_name"]),
      company: pick(e, ["companyName", "company_name", "organization"]),
      title: pick(e, ["title", "job_title", "jobTitle"]),
      phone: pick(e, ["phone", "phone_number", "phoneNumber"]),
      campaignNameFallback: pick(e, ["campaign_name", "campaignName"]),
    });

    results.push({ threadKey, email });
  }

  await InboxSyncState.updateOne({ key: "global" }, { $set: { lastSyncedAt: new Date() } }, { upsert: true });
  console.log("[instantly-webhook] processed:", JSON.stringify(results).slice(0, 800));

  return NextResponse.json({ ok: true, processed: results.filter((r) => r.threadKey).length, results });
}

export async function GET() {
  return NextResponse.json({ ok: true, hint: "POST reply events here." });
}
