import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import InboxSyncState from "@/lib/models/inbox-sync-state";
import { listInstantlyEmails, instantlyConfigured, type InstantlyEmail } from "@/lib/instantly";
import { ingestInstantlyReply } from "@/lib/instantly-inbox";
import { isUntrackedSender } from "@/lib/inbox-untracked";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PAGE = 100;
const PACE_MS = 3500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pagedWithRetry(campaignId: string, after: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await listInstantlyEmails({ ...(campaignId ? { campaignId } : {}), limit: PAGE, startingAfter: after });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (!/429|rate limit/i.test(msg) || attempt === 2) throw e;
      await sleep(20_000);
    }
  }
  return { items: [], next: "" };
}

function isInbound(e: InstantlyEmail, senders: Set<string>): boolean {
  const from = String(e.from_address_email || "").toLowerCase().trim();
  if (!from) return false;
  if (senders.has(from)) return false;
  if (typeof e.ue_type === "number" && e.ue_type === 1) return false;
  return true;
}

function bodyOf(e: InstantlyEmail): string {
  return String(e.body?.html || e.body?.text || "").trim();
}

function timeOf(e: InstantlyEmail): Date {
  const raw = e.timestamp_email || e.timestamp_created || "";
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!instantlyConfigured()) return NextResponse.json({ error: "Instantly is not configured" }, { status: 503 });

  const apply = body.apply === true;
  const probe = body.probe === true;
  const maxPages = Math.min(20, Math.max(1, Number(body.maxPages) || 5));
  const only = String(body.campaignId || "").trim();

  await connectDB();
  const campaigns = await ClientCampaign.find({
    activeProvider: "instantly",
    providerExternalId: { $nin: ["", null] },
    ...(only ? { providerExternalId: only } : {}),
  }).select("id name providerExternalId").lean<Array<{ id: string; name?: string; providerExternalId?: string }>>();

  if (campaigns.length === 0) return NextResponse.json({ ok: true, campaigns: 0, note: "no campaigns bound to Instantly" });

  const senders = new Set<string>();
  const results: Array<{ campaign: string; externalId: string; scanned: number; inbound: number; ingested: number; created: number; error?: string }> = [];
  let firstRaw: InstantlyEmail | null = null;

  const known = new Map(campaigns.map((c) => [String(c.providerExternalId), c.name || c.id]));

  if (body.scope === "all") {
    const byCampaign: Record<string, { name: string; inbound: number; bound: boolean; sample: string[] }> = {};
    let scanned = 0, inbound = 0, ingested = 0, created = 0, error = "";
    try {
      let after = "";
      for (let page = 0; page < maxPages; page++) {
        const { items, next } = await pagedWithRetry("", after);
        if (!firstRaw && items.length) firstRaw = items[0];
        scanned += items.length;
        for (const e of items) {
          if (!isInbound(e, senders)) continue;
          const from = String(e.from_address_email || "").toLowerCase().trim();
          if (isUntrackedSender(from)) continue;
          inbound++;
          const cid = String(e.campaign_id || "");
          const bucket = byCampaign[cid] || (byCampaign[cid] = {
            name: known.get(cid) || "(not bound here)", inbound: 0, bound: known.has(cid), sample: [],
          });
          bucket.inbound++;
          if (bucket.sample.length < 4) bucket.sample.push(from);
          if (!apply || !bucket.bound) continue;
          const res = await ingestInstantlyReply({
            campaignExternalId: cid,
            email: from,
            subject: String(e.subject || ""),
            body: bodyOf(e),
            time: timeOf(e),
            sender: String(e.eaccount || ""),
            providerMessageId: String(e.message_id || e.id || ""),
            campaignNameFallback: bucket.name,
          });
          ingested++;
          if (res.created) created++;
        }
        if (!next || items.length < PAGE) break;
        after = next;
        await sleep(PACE_MS);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "failed";
    }
    if (apply) await InboxSyncState.updateOne({ key: "global" }, { $set: { lastSyncedAt: new Date() } }, { upsert: true });
    return NextResponse.json({
      ok: !error, apply, scope: "all", scanned, inbound, ingested, created, error,
      byCampaign, ...(probe && firstRaw ? { sampleRaw: firstRaw } : {}),
    });
  }

  for (const c of campaigns) {
    const externalId = String(c.providerExternalId);
    const row = { campaign: c.name || c.id, externalId, scanned: 0, inbound: 0, ingested: 0, created: 0 } as typeof results[number];
    try {
      let after = "";
      for (let page = 0; page < maxPages; page++) {
        const { items, next } = await pagedWithRetry(externalId, after);
        if (!firstRaw && items.length) firstRaw = items[0];
        row.scanned += items.length;

        for (const e of items) {
          if (!isInbound(e, senders)) continue;
          const from = String(e.from_address_email || "").toLowerCase().trim();
          if (isUntrackedSender(from)) continue;
          row.inbound++;
          if (!apply) continue;
          const res = await ingestInstantlyReply({
            campaignExternalId: externalId,
            email: from,
            subject: String(e.subject || ""),
            body: bodyOf(e),
            time: timeOf(e),
            sender: String(e.eaccount || ""),
            providerMessageId: String(e.message_id || e.id || ""),
            campaignNameFallback: c.name || "",
          });
          row.ingested++;
          if (res.created) row.created++;
        }

        if (!next || items.length < PAGE) break;
        after = next;
        await sleep(PACE_MS);
      }
    } catch (e) {
      row.error = e instanceof Error ? e.message : "failed";
    }
    results.push(row);
  }

  if (apply) {
    await InboxSyncState.updateOne({ key: "global" }, { $set: { lastSyncedAt: new Date() } }, { upsert: true });
  }

  return NextResponse.json({
    ok: results.every((r) => !r.error),
    apply,
    campaigns: campaigns.length,
    scanned: results.reduce((n, r) => n + r.scanned, 0),
    inbound: results.reduce((n, r) => n + r.inbound, 0),
    created: results.reduce((n, r) => n + r.created, 0),
    results,
    ...(probe && firstRaw ? { sampleRaw: firstRaw } : {}),
  });
}
