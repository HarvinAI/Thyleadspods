import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxSyncState from "@/lib/models/inbox-sync-state";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import { syncThreadMessages, refreshThreadCategory } from "@/lib/inbox-sync";
import { fetchLeadCategories } from "@/lib/smartlead";
import { syncPipelineForCategory } from "@/lib/pipeline-leads";
import { assignOnInsert } from "@/lib/client-owner";

function authorized(req: NextRequest): boolean {
  const expected = (process.env.INBOX_WEBHOOK_SECRET || "").trim();
  if (!expected) return true;
  const provided = req.headers.get("x-smartlead-secret")
    || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")
    || req.nextUrl.searchParams.get("secret")
    || "";
  return provided === expected;
}

type WebhookEvent = {
  event_type?: string;
  campaign_id?: number | string;
  campaign_name?: string;
  campaign_status?: string;
  lead_id?: number | string;
  campaignId?: number | string;
  leadId?: number | string;
  data?: Record<string, unknown>;
  reply_message?: string | { message_id?: string; subject?: string; html?: string; text?: string; time?: string };
  reply_body?: string;
  email_body?: string;
  email_subject?: string;
  subject?: string;
  reply_time?: string;
  time_replied?: string;
  event_timestamp?: string;
  from?: string;
  from_email?: string;
  lead_email?: string;
  sl_lead_email?: string;
  message_id?: string;
  lead_category_id?: number | string;
  new_category_id?: number | string;
  category_id?: number | string;
  lead_category_name?: string;
  new_category_name?: string;
  category_name?: string;
  category?: string;
};

function isReplyEvent(e: WebhookEvent): boolean {
  const t = String(e.event_type || "").toUpperCase();
  if (!t) return true;
  return t.includes("REPLY");
}

function isCategoryEvent(e: WebhookEvent): boolean {
  const t = String(e.event_type || "").toUpperCase();
  if (t.includes("CATEGORY")) return true;
  if (t.includes("LEAD_STATUS") || t.includes("STATUS_CHANGED")) return true;
  const data = (e.data || {}) as Record<string, unknown>;
  const cands = [
    e.lead_category_id, e.new_category_id, e.category_id,
    data.lead_category_id, data.new_category_id, data.category_id,
  ];
  return cands.some((v) => v != null);
}

const CATEGORY_ID_KEYS = ["lead_category_id", "new_category_id", "category_id"];
const CATEGORY_NAME_KEYS = ["new_category_name", "lead_category_name", "category_name", "category", "lead_category", "reply_category"];

function extractCategoryInfo(e: WebhookEvent): {
  categoryId: number | null;
  categoryName: string;
  payloadHasCategoryField: boolean;
} {
  const data = (e.data || {}) as Record<string, unknown>;
  const o = e as unknown as Record<string, unknown>;

  const presentInTopLevel = (k: string) => Object.prototype.hasOwnProperty.call(o, k);
  const presentInData = (k: string) => Object.prototype.hasOwnProperty.call(data, k);
  const payloadHasCategoryField =
    CATEGORY_ID_KEYS.some(presentInTopLevel)
    || CATEGORY_ID_KEYS.some(presentInData)
    || CATEGORY_NAME_KEYS.some(presentInTopLevel)
    || CATEGORY_NAME_KEYS.some(presentInData);

  let categoryId: number | null = null;
  for (const k of CATEGORY_ID_KEYS) {
    const v = o[k] ?? data[k];
    if (v == null) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) { categoryId = n; break; }
  }

  let categoryName = "";
  for (const k of CATEGORY_NAME_KEYS) {
    const v = o[k] ?? data[k];
    if (typeof v === "string" && v.trim()) { categoryName = v.trim(); break; }
  }

  return { categoryId, categoryName, payloadHasCategoryField };
}

function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function previewText(html: string, max = 240): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

async function persistInlineReply({ leadId, campaignId, event }: { leadId: number; campaignId: number; event?: WebhookEvent }): Promise<boolean> {
  if (!event) return false;
  const data = (event.data || {}) as Record<string, unknown>;
  const rmRaw = event.reply_message ?? (data.reply_message as WebhookEvent["reply_message"]) ?? null;
  const rm: { message_id?: string; subject?: string; html?: string; text?: string; time?: string } | null =
    typeof rmRaw === "string" ? { html: rmRaw } : (rmRaw as { message_id?: string; subject?: string; html?: string; text?: string; time?: string } | null);
  const body =
    rm?.html
    || rm?.text
    || event.reply_body
    || (data.reply_body as string | undefined)
    || event.email_body
    || (data.email_body as string | undefined)
    || "";
  const subject =
    rm?.subject
    || event.subject
    || (data.subject as string | undefined)
    || event.email_subject
    || (data.email_subject as string | undefined)
    || "";
  const timeIso =
    rm?.time
    || event.time_replied
    || (data.time_replied as string | undefined)
    || event.reply_time
    || (data.reply_time as string | undefined)
    || event.event_timestamp
    || (data.event_timestamp as string | undefined)
    || null;
  const from =
    event.from_email
    || event.sl_lead_email
    || event.lead_email
    || event.from
    || (data.from_email as string | undefined)
    || (data.sl_lead_email as string | undefined)
    || (data.lead_email as string | undefined)
    || (data.from as string | undefined)
    || "";

  if (!body && !subject && !timeIso) return false;

  const threadKey = `${leadId}:${campaignId}`;
  const time = parseDate(timeIso) || new Date();
  const messageId =
    rm?.message_id
    || event.message_id
    || (data.message_id as string | undefined)
    || `webhook-${leadId}-${campaignId}-${time.getTime()}`;
  const campaignName = event.campaign_name || (data.campaign_name as string | undefined) || "";
  const campaignStatus = event.campaign_status || (data.campaign_status as string | undefined) || "";

  await InboxMessage.updateOne(
    { messageId },
    {
      $set: {
        messageId,
        threadKey,
        leadId,
        campaignId,
        time,
        type: "REPLY",
        subject,
        body,
        fromEmail: from,
        toEmail: "",
        syncedAt: new Date(),
      },
    },
    { upsert: true },
  );

  const setFields: Record<string, unknown> = {
    threadKey,
    leadId,
    campaignId,
    lastReplyAt: time,
    lastReplyPreview: previewText(body),
    lastReplySubject: subject,
    leadEmail: from,
    syncedAt: new Date(),
  };
  if (campaignName) setFields.campaignName = campaignName;
  if (campaignStatus) setFields.campaignStatus = campaignStatus;

  await InboxThread.updateOne(
    { threadKey },
    {
      ...(await assignOnInsert(campaignId)),
      $set: setFields,
      $inc: { replyCount: 1 },
    },
    { upsert: true },
  );
  return true;
}

function isPlausibleId(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v) && v > 0;
  if (typeof v === "string") {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  }
  return false;
}

function findIdByKey(obj: unknown, keyMatches: (k: string) => boolean, seen = new WeakSet<object>()): number | null {
  if (!obj || typeof obj !== "object") return null;
  if (seen.has(obj as object)) return null;
  seen.add(obj as object);
  const o = obj as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) {
    if (keyMatches(k.toLowerCase()) && isPlausibleId(v)) return Number(v);
  }
  for (const v of Object.values(o)) {
    if (v && typeof v === "object") {
      const r = findIdByKey(v, keyMatches, seen);
      if (r != null) return r;
    }
  }
  return null;
}

function extractIds(e: WebhookEvent): { campaignId: number | null; leadId: number | null } {
  const campaignId = findIdByKey(e, (k) =>
    k === "campaign_id" || k === "campaignid" || k === "sl_campaign_id" || k === "sl_campaignid" || k === "campaign"
  );
  const leadId = findIdByKey(e, (k) =>
    k === "lead_id" || k === "leadid" || k === "sl_lead_id" || k === "sl_leadid" || k === "lead"
    || k === "sl_email_lead_id" || k === "sl_email_leadid"
  );
  return { campaignId, leadId };
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    console.warn("[smartlead-webhook] rejected: secret mismatch");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try { body = await req.json(); } catch { body = null; }
  console.log("[smartlead-webhook] received:", JSON.stringify(body));
  if (body && typeof body === "object") {
    console.log("[smartlead-webhook] top-level keys:", Object.keys(body as Record<string, unknown>).join(", "));
  }

  const events: WebhookEvent[] = Array.isArray(body)
    ? body as WebhookEvent[]
    : (body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events))
      ? ((body as { events: WebhookEvent[] }).events)
      : body
        ? [body as WebhookEvent]
        : [];

  if (events.length === 0) return NextResponse.json({ ok: true, processed: 0 });

  const replyEvents = events.filter(isReplyEvent);
  const categoryEvents = events.filter((e) => !isReplyEvent(e) && isCategoryEvent(e));
  const skippedOther = events.length - replyEvents.length - categoryEvents.length;
  if (skippedOther > 0) {
    console.log(`[smartlead-webhook] skipped ${skippedOther} non-reply / non-category event(s):`,
      events.filter((e) => !isReplyEvent(e) && !isCategoryEvent(e)).map((e) => e.event_type).join(", "));
  }

  await connectDB();

  let categoryUpdates = 0;
  if (categoryEvents.length > 0) {
    let categoryNameById: Map<number, string> | null = null;
    for (const e of categoryEvents) {
      const { campaignId, leadId } = extractIds(e);
      if (campaignId == null || leadId == null) continue;
      const threadKey = `${leadId}:${campaignId}`;
      const { categoryId, categoryName, payloadHasCategoryField } = extractCategoryInfo(e);

      let finalCategory = "";
      if (categoryName) {
        finalCategory = categoryName;
      } else if (categoryId != null) {
        if (!categoryNameById) {
          const cats = await fetchLeadCategories().catch(() => []);
          categoryNameById = new Map();
          for (const c of cats) if (c.id !== undefined && c.name) categoryNameById.set(Number(c.id), c.name);
        }
        finalCategory = categoryNameById.get(categoryId) || "";
      } else if (!payloadHasCategoryField) {
        await refreshThreadCategory(leadId, campaignId, { force: true }).catch(() => {});
        categoryUpdates++;
        continue;
      }

      const res = await InboxThread.updateOne(
        { threadKey },
        { $set: { category: finalCategory, categorySyncedAt: new Date() } },
      );
      console.log(`[smartlead-webhook] category for ${threadKey} -> "${finalCategory}" (matched=${res.matchedCount})`);
      if (res.matchedCount > 0) categoryUpdates++;

      const thread = await InboxThread.findOne({ threadKey })
        .select("leadFirstName leadLastName leadEmail leadCompany leadTitle leadPhone")
        .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string; leadTitle?: string; leadPhone?: string }>();
      const pipelineSync = await syncPipelineForCategory({
        leadId,
        campaignId,
        category: finalCategory,
        source: "webhook",
        lead: thread?.leadEmail ? {
          first_name: thread.leadFirstName,
          last_name: thread.leadLastName,
          email: thread.leadEmail,
          company_name: thread.leadCompany,
          job_title: thread.leadTitle,
          phone_number: thread.leadPhone,
        } : null,
      }).catch((e) => {
        console.warn(`[smartlead-webhook] pipeline sync failed ${threadKey}:`, e instanceof Error ? e.message : e);
        return { action: "noop" as const };
      });
      console.log(`[smartlead-webhook] pipeline ${threadKey} category="${finalCategory}" action=${pipelineSync.action}`);
      if (pipelineSync.action === "noop" && finalCategory && !thread?.leadEmail) {
        await refreshThreadCategory(leadId, campaignId, { force: true }).catch(() => {});
      }
    }
    console.log(`[smartlead-webhook] category updates applied: ${categoryUpdates}/${categoryEvents.length}`);
  }

  if (replyEvents.length === 0) {
    return NextResponse.json({ ok: true, processed: 0, categoryUpdates, skippedOther });
  }

  const targets = new Map<string, { campaignId: number; leadId: number; inline?: WebhookEvent }>();
  for (const e of replyEvents) {
    const { campaignId, leadId } = extractIds(e);
    if (campaignId == null || leadId == null) continue;
    const key = `${leadId}:${campaignId}`;
    if (!targets.has(key)) targets.set(key, { campaignId, leadId, inline: e });
  }

  const results = await Promise.all(Array.from(targets.values()).slice(0, 50).map(async ({ leadId, campaignId, inline }) => {
    try {
      const persisted = await persistInlineReply({ leadId, campaignId, event: inline });
      const sync = await syncThreadMessages(leadId, campaignId, { force: true });
      return { messages: sync.messages, inlinePersisted: persisted, error: sync.error };
    } catch (e) {
      return { messages: 0, error: e instanceof Error ? e.message : "sync failed" };
    }
  }));

  await InboxSyncState.updateOne(
    { key: "global" },
    { $set: { lastSyncedAt: new Date() } },
    { upsert: true },
  );

  const targetList = Array.from(targets.keys());
  const detailed = results.map((r, i) => ({ key: targetList[i], messages: r.messages, error: r.error }));
  console.log("[smartlead-webhook] processed:", targets.size, "results:", JSON.stringify(detailed).slice(0, 500));

  return NextResponse.json({
    ok: true,
    processed: targets.size,
    categoryUpdates,
    results: detailed,
  });
}

export async function GET() {
  return NextResponse.json({ ok: true, hint: "POST events here to trigger live sync." });
}
