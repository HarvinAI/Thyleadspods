import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import InboxThread from "@/lib/models/inbox-thread";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import {
  fetchAllCampaigns,
  fetchCampaignLeads,
  fetchLeadCategories,
  type SmartleadLeadRow,
} from "@/lib/smartlead";
import { ensurePipelineCapture, isTrackedPipelineCategory, invalidatePipelineProjectCache, syncPipelineForCategory } from "@/lib/pipeline-leads";

export const maxDuration = 120;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type SyncStats = {
  scanned: number;
  matched: number;
  recorded: number;
  skipped: number;
  reasons: Record<string, number>;
  samples: Array<{ leadId: number; campaignId: number; email: string; category: string; recorded: boolean; reason?: string }>;
};

function bumpReason(stats: SyncStats, reason: string) {
  stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
}

export async function POST(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({ error: "SMARTLEAD_API_KEY not configured" }, { status: 503 });
  }

  invalidatePipelineProjectCache();

  const emailFilter = (req.nextUrl.searchParams.get("email") || "").trim().toLowerCase();
  const campaignFilter = (req.nextUrl.searchParams.get("campaign") || "").trim();
  const stats: SyncStats = { scanned: 0, matched: 0, recorded: 0, skipped: 0, reasons: {}, samples: [] };

  await connectDB();

  // Path 1: enrich from existing InboxThreads that already have a tracked category.
  const inboxFilter: Record<string, unknown> = {};
  if (emailFilter) inboxFilter.leadEmail = emailFilter;
  if (campaignFilter && Number.isFinite(Number(campaignFilter))) inboxFilter.campaignId = Number(campaignFilter);
  const threads = await InboxThread
    .find(inboxFilter)
    .select("leadId campaignId category leadEmail")
    .lean<{ leadId: number; campaignId: number; category?: string; leadEmail?: string }[]>();

  let removedCount = 0;
  for (const t of threads) {
    stats.scanned++;
    const currentCategory = t.category || "";
    const tracked = isTrackedPipelineCategory(currentCategory);

    if (tracked) {
      stats.matched++;
      const res = await ensurePipelineCapture({
        leadId: t.leadId,
        campaignId: t.campaignId,
        category: currentCategory,
        source: "backfill",
      }).catch((e) => ({ recorded: false, reason: e instanceof Error ? e.message : "error" } as { recorded: boolean; reason?: string }));
      if (res.recorded) stats.recorded++;
      else bumpReason(stats, res.reason || "unknown");
      if (stats.samples.length < 25) {
        stats.samples.push({
          leadId: t.leadId,
          campaignId: t.campaignId,
          email: t.leadEmail || "",
          category: currentCategory,
          recorded: res.recorded,
          reason: res.reason,
        });
      }
    } else {
      const sync = await syncPipelineForCategory({
        leadId: t.leadId,
        campaignId: t.campaignId,
        category: currentCategory,
        source: "backfill",
      }).catch(() => ({ action: "noop" as const }));
      if (sync.action === "removed") {
        removedCount++;
        if (stats.samples.length < 25) {
          stats.samples.push({
            leadId: t.leadId,
            campaignId: t.campaignId,
            email: t.leadEmail || "",
            category: currentCategory,
            recorded: false,
            reason: "removed-from-pipeline",
          });
        }
      } else {
        stats.skipped++;
        bumpReason(stats, "thread-untracked");
      }
    }
  }
  (stats as SyncStats & { removed?: number }).removed = removedCount;

  // Path 2: sweep Smartlead directly for leads with tracked categories that
  // may not yet be in our InboxThread DB. This catches the case where someone
  // marked a lead Interested in Smartlead before any sync ran for that thread.
  if (!emailFilter && !campaignFilter) {
    // Sweep mode is heavy — only run on explicit ?sweep=1.
  }
  const sweep = req.nextUrl.searchParams.get("sweep") === "1" || !!emailFilter || !!campaignFilter;
  if (sweep) {
    const [campaigns, categories] = await Promise.all([
      fetchAllCampaigns().catch(() => []),
      fetchLeadCategories().catch(() => []),
    ]);
    const categoryById = new Map<number, string>();
    for (const c of categories) {
      if (c.id != null && c.name) categoryById.set(Number(c.id), c.name);
    }
    const trackedCategoryIds = new Set<number>();
    for (const [id, name] of categoryById) if (isTrackedPipelineCategory(name)) trackedCategoryIds.add(id);

    const targetCampaigns = campaignFilter
      ? campaigns.filter((c) => String(c.id) === campaignFilter)
      : campaigns;

    const LIMIT = 100;
    const MAX_PAGES = 30;
    for (const camp of targetCampaigns) {
      if (camp.id == null) continue;
      const campaignId = Number(camp.id);
      for (let page = 0; page < MAX_PAGES; page++) {
        let resp;
        try {
          resp = await fetchCampaignLeads(String(campaignId), { limit: LIMIT, offset: page * LIMIT });
        } catch {
          break;
        }
        const rows: SmartleadLeadRow[] = resp.data || [];
        if (rows.length === 0) break;
        for (const row of rows) {
          const lead = (row.lead || {}) as Record<string, unknown>;
          const email = String(lead.email || "").trim().toLowerCase();
          if (emailFilter && email !== emailFilter) continue;
          const map = (row.campaign_lead_map || {}) as Record<string, unknown>;
          const catId = Number((map.lead_category_id ?? (row as Record<string, unknown>).lead_category_id) || 0);
          if (!catId || !trackedCategoryIds.has(catId)) continue;
          const leadIdRaw = (lead.id ?? (row as Record<string, unknown>).lead_id);
          const leadId = Number(leadIdRaw);
          if (!Number.isFinite(leadId)) continue;
          const categoryName = categoryById.get(catId) || "";

          stats.scanned++;
          stats.matched++;
          const res = await ensurePipelineCapture({
            leadId, campaignId, category: categoryName, source: "backfill",
          }).catch((e) => ({ recorded: false, reason: e instanceof Error ? e.message : "error" } as { recorded: boolean; reason?: string }));
          if (res.recorded) stats.recorded++;
          else bumpReason(stats, res.reason || "unknown");
          if (stats.samples.length < 25) {
            stats.samples.push({
              leadId,
              campaignId,
              email,
              category: categoryName,
              recorded: res.recorded,
              reason: res.reason,
            });
          }
        }
        if (rows.length < LIMIT) break;
      }
    }
  }

  return NextResponse.json({ ok: true, stats });
}

export async function GET(req: NextRequest) {
  return POST(req);
}
