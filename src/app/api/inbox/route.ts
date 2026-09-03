import { NextRequest, NextResponse } from "next/server";
import { resolveProjectForCampaign } from "@/lib/pipeline-leads";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import InboxThread from "@/lib/models/inbox-thread";
import ScheduledSend from "@/lib/models/scheduled-send";
import { getSyncState, isStale, syncMasterInbox, refreshThreadCategory } from "@/lib/inbox-sync";
import { fetchLeadCategories, mapLimited } from "@/lib/smartlead";
import { drainCategoryQueue, pendingCategoryCount } from "@/lib/category-queue";
import { getSmartleadCooldownRemainingMs, isSmartleadRateLimited } from "@/lib/smartlead";
import { wrap } from "@/lib/server-cache";
import { UNTRACKED_SENDER_PATTERN } from "@/lib/inbox-untracked";
import { scopeFor, tenancyOf } from "@/lib/tenancy";
import ClientCampaign from "@/lib/models/client-campaign";
import { HIDDEN_CATEGORY_CLAUSE, shouldHideCategories } from "@/lib/inbox-hidden-categories";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const UNMATCHED = "Other";

function normalize(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

type ThreadLike = { threadKey: string; leadId: number; campaignId: number; categorySyncedAt?: Date | null };
type SweepResult = Array<{ threadKey: string; category: string }>;

const SWEEP_STALE_MS = 5 * 60_000;
const SWEEP_MAX_REFRESH = 3;
const SWEEP_DEADLINE_MS = 3500;
const SWEEP_MIN_INTERVAL_MS = 60_000;

let lastSweepFinishedAt = 0;
let inflightSweep: Promise<SweepResult> | null = null;

async function runSharedSweep(threads: ThreadLike[]): Promise<SweepResult | null> {
  const now = Date.now();
  if (inflightSweep) return inflightSweep;
  if (now - lastSweepFinishedAt < SWEEP_MIN_INTERVAL_MS) return null;
  // Never add Smartlead load while a cooldown is active — categories arrive via
  // the webhook anyway. This keeps a rate-limit from snowballing.
  if (isSmartleadRateLimited()) return null;

  const stale = threads
    .filter((t) => !t.categorySyncedAt || now - new Date(t.categorySyncedAt).getTime() > SWEEP_STALE_MS)
    .slice(0, SWEEP_MAX_REFRESH);
  if (stale.length === 0) {
    lastSweepFinishedAt = now;
    return null;
  }

  const p = (async (): Promise<SweepResult> => {
    void drainCategoryQueue().catch(() => undefined);
    const refreshed: SweepResult = [];
    const work = mapLimited(stale, async (t) => {
      const r = await refreshThreadCategory(t.leadId, t.campaignId, { force: true }).catch(() => null);
      if (r) refreshed.push({ threadKey: t.threadKey, category: r.category });
    });
    const deadline = new Promise<void>((resolve) => setTimeout(resolve, SWEEP_DEADLINE_MS));
    await Promise.race([work, deadline]);
    return refreshed;
  })().finally(() => {
    lastSweepFinishedAt = Date.now();
    inflightSweep = null;
  });

  inflightSweep = p;
  return p;
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!(await actorTabAccess(actor, "inbox"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const campaignParam = req.nextUrl.searchParams.get("campaign") || "all";
  const clientParam = (req.nextUrl.searchParams.get("client") || "all").trim();
  const categoryRaw = req.nextUrl.searchParams.get("category") || "all";
  const categoryList = categoryRaw === "all" || categoryRaw === ""
    ? []
    : categoryRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const unread = req.nextUrl.searchParams.get("unread") === "1";
  const folder = (req.nextUrl.searchParams.get("folder") || "inbox").trim();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 100)));
  const offset = Math.max(0, Number(req.nextUrl.searchParams.get("offset") || 0));

  await connectDB();

  const state = await getSyncState();
  if (process.env.INBOX_SYNC_ENABLED === "true" && isStale(state.lastSyncedAt) && !state.syncingAt) {
    void syncMasterInbox();
  }

  // Client + campaign facets need a full-collection aggregation that rarely changes.
  // Cache it (in-memory, single-flight) so polling requests don't recompute it every time.
  // The facet is built from the projects this actor can see, so the cache key has to
  // carry the tenant. Under one global key a warmed entry crossed the boundary: whoever
  // asked first decided which client names everyone else was shown.
  const facetTenancy = await tenancyOf(actor);
  const facetKey = `inbox-facets:${facetTenancy.kind === "enterprise" ? facetTenancy.companyId : "agency"}`;
  const { campaignsWithClient, clientsFacet } = await wrap(facetKey, 60_000, async () => {
    const projects = await Project.find(await scopeFor(actor)).select("id clientName").lean<Array<{ id: string; clientName?: string }>>();
    const visibleProjects = new Set(projects.map((p) => p.id));
    const clientKeywords = Array.from(new Map(
      projects
        .map((p) => (p.clientName || "").trim())
        .filter(Boolean)
        .map((name) => [name, { name, key: normalize(name) }])
    ).values()).filter((c) => c.key);
    // Longest first: where several client names appear in one campaign name, the most
    // specific one is the answer, not whichever happened to be listed first.
    clientKeywords.sort((a, b) => b.key.length - a.key.length);

    /**
     * Which client a campaign's replies belong to.
     *
     * This used to read the campaign NAME and nothing else, which is a guess — and it
     * disagreed with the rest of the app. "Clevertap C4S Bulk New" is pinned to CT C4S and
     * still showed as Clevertap here, because the name contains "clevertap" and the pin was
     * never consulted. The pipeline resolver has always checked pins first; the inbox now
     * asks the same question, so a reply's client and the Meeting Details row it creates
     * cannot disagree about who the reply is from.
     */
    const clientFor = async (campaignId: number, campaignName: string): Promise<string> => {
      const pinned = await resolveProjectForCampaign(campaignId).catch(() => null);
      // Resolution is global; visibility is not. A tenant never sees another's client name.
      if (pinned && visibleProjects.has(pinned.projectId)) return pinned.clientName;
      const cn = normalize(campaignName || "");
      for (const c of clientKeywords) {
        if (c.key && cn.includes(c.key)) return c.name;
      }
      return UNMATCHED;
    };

    const allCampaigns = await InboxThread.aggregate<{ _id: number; name: string; count: number }>([
      { $group: { _id: "$campaignId", name: { $last: "$campaignName" }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
    const campaignsWithClient = await Promise.all(
      allCampaigns.map(async (c) => ({ id: c._id, name: c.name, count: c.count, client: await clientFor(c._id, c.name) })),
    );

    const clientGroups = new Map<string, { name: string; count: number; campaigns: Array<{ id: number; name: string; count: number }> }>();
    for (const c of campaignsWithClient) {
      if (!clientGroups.has(c.client)) clientGroups.set(c.client, { name: c.client, count: 0, campaigns: [] });
      const g = clientGroups.get(c.client)!;
      g.count += c.count;
      g.campaigns.push({ id: c.id, name: c.name, count: c.count });
    }
    const clientsFacet = Array.from(clientGroups.values())
      .map((g) => ({ name: g.name, count: g.count, campaigns: g.campaigns.sort((a, b) => b.count - a.count) }))
      .sort((a, b) => {
        if (a.name === UNMATCHED) return 1;
        if (b.name === UNMATCHED) return -1;
        return b.count - a.count;
      });
    return { campaignsWithClient, clientsFacet };
  });

  // Rebuild the client→campaigns Map locally from the cache-safe facet arrays.
  // (A Map can't survive JSON serialization into the shared Redis cache, so it
  // must NOT live inside the wrapped value — rebuilding it here is cheap.)
  const clientGroups = new Map<string, { name: string; count: number; campaigns: Array<{ id: number; name: string; count: number }> }>();
  for (const c of campaignsWithClient) {
    if (!clientGroups.has(c.client)) clientGroups.set(c.client, { name: c.client, count: 0, campaigns: [] });
    const g = clientGroups.get(c.client)!;
    g.count += c.count;
    g.campaigns.push({ id: c.id, name: c.name, count: c.count });
  }

  // Compose the thread filter.
  const filter: Record<string, unknown> = {};
  if (campaignParam !== "all") {
    const id = Number(campaignParam);
    if (Number.isFinite(id)) filter.campaignId = id;
  } else if (clientParam !== "all") {
    const ids = (clientGroups.get(clientParam)?.campaigns || []).map((c) => c.id);
    filter.campaignId = ids.length > 0 ? { $in: ids } : -1; // no match if client has no campaigns
  }
  if (categoryList.length > 0) filter.category = { $in: categoryList };
  if (unread) filter.locallyReadAt = null;

  // "Untracked Replies" = replies from automated/system/support senders (not the real
  // lead) — auto-responders, mailer-daemons, ticket bots, no-reply/support mailboxes.
  const untrackedRx = { $regex: UNTRACKED_SENDER_PATTERN, $options: "i" };
  const untrackedOr = [{ leadEmail: untrackedRx }, { replyParticipants: untrackedRx }];
  // Sender-originated bounces, do-not-contacts and flat rejections are outcomes, not
  // conversations. They stay in their own categories — picking one from the views filter
  // still shows them — but the Inbox opens on the replies that need answering.
  const hideNoise = shouldHideCategories(categoryList);
  const quiet = hideNoise ? [...untrackedOr, HIDDEN_CATEGORY_CLAUSE] : untrackedOr;
  const now = new Date();
  const scheduledKeys = await ScheduledSend.distinct("threadKey", { status: "pending" }) as string[];
  switch (folder) {
    case "unread":
      filter.locallyReadAt = null;
      filter.archivedAt = null;
      filter.$nor = quiet;
      break;
    case "important":
      filter.starred = true;
      break;
    case "snoozed":
      filter.snoozedUntil = { $gt: now };
      break;
    case "reminders":
      filter.reminderAt = { $ne: null };
      break;
    case "archived":
      filter.archivedAt = { $ne: null };
      break;
    case "untracked":
      filter.$and = [{ $or: untrackedOr }];
      filter.archivedAt = null;
      break;
    case "sent":
      filter.hasSentReply = true;
      filter.archivedAt = null;
      break;
    case "scheduled":
      filter.threadKey = scheduledKeys.length > 0 ? { $in: scheduledKeys } : "__none__";
      break;
    case "drafts":
      filter.threadKey = "__none__";
      break;
    case "inbox":
    default:
      filter.archivedAt = null;
      filter.$nor = quiet;
      break;
  }
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { leadEmail: rx },
      { leadFirstName: rx },
      { leadLastName: rx },
      { leadCompany: rx },
      { replyParticipants: rx },
      { campaignName: rx },
      { lastReplySubject: rx },
    ];
  }

  // Threads belong to a campaign, which belongs to a project, which belongs to a tenant.
  // Scoping the project list alone was not enough — the threads themselves came back
  // unfiltered, so a company saw every reply the agency had ever received.
  const tenancy = await tenancyOf(actor);
  // The tenant restriction as a clause, so it can be merged into EVERY query below rather
  // than only the one that lists threads. Scoping the list alone left the counts beside it
  // global: a company workspace showed the agency's totals in its own sidebar — 3,950 in
  // the inbox, 2,322 unread, and a Views list of the agency's reply categories — while the
  // thread list itself was correctly empty. The numbers are the leak.
  const tenantClause: Record<string, unknown> = {};
  if (tenancy.kind === "enterprise") {
    const projIds = (await Project.find(await scopeFor(actor)).select("id").lean<Array<{ id: string }>>()).map((p) => p.id);
    const camps = await ClientCampaign.find({ projectId: { $in: projIds } })
      .select("smartleadCampaignId").lean<Array<{ smartleadCampaignId?: number }>>();
    const ids = camps.map((c) => c.smartleadCampaignId).filter((n): n is number => Number.isFinite(n));
    // No campaigns yet means no inbox — never "everything".
    tenantClause.campaignId = ids.length ? { $in: ids } : -1;
    Object.assign(filter, tenantClause);
  }
  // Counts are cached; a global key hands the first caller's tenant to everyone after them.
  const tenantKey = tenancy.kind === "enterprise" ? tenancy.companyId : "agency";

  const [threads, total, categories, unreadCount, availableCategories, folderCounts] = await Promise.all([
    InboxThread.find(filter).sort({ lastReplyAt: -1 }).skip(offset).limit(limit).lean(),
    InboxThread.countDocuments(filter),
    wrap(`inbox-categoryfacet:${tenantKey}`, 30_000, () => InboxThread.aggregate<{ _id: string; count: number }>([
      { $match: { ...tenantClause, category: { $ne: "" } } },
      { $group: { _id: "$category", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ])),
    InboxThread.countDocuments({ ...tenantClause, locallyReadAt: null, archivedAt: null, $nor: [...untrackedOr, HIDDEN_CATEGORY_CLAUSE] }),
    fetchLeadCategories().catch(() => []),
    wrap(`inbox-foldercounts:${tenantKey}`, 15_000, async () => {
      const [inbox, unreadReplies, important, sent, snoozed, reminders, archived, untracked] = await Promise.all([
        InboxThread.countDocuments({ ...tenantClause, archivedAt: null, $nor: [...untrackedOr, HIDDEN_CATEGORY_CLAUSE] }),
        InboxThread.countDocuments({ ...tenantClause, locallyReadAt: null, archivedAt: null, $nor: [...untrackedOr, HIDDEN_CATEGORY_CLAUSE] }),
        InboxThread.countDocuments({ ...tenantClause, starred: true }),
        InboxThread.countDocuments({ ...tenantClause, hasSentReply: true, archivedAt: null }),
        InboxThread.countDocuments({ ...tenantClause, snoozedUntil: { $gt: now } }),
        InboxThread.countDocuments({ ...tenantClause, reminderAt: { $ne: null } }),
        InboxThread.countDocuments({ ...tenantClause, archivedAt: { $ne: null } }),
        InboxThread.countDocuments({ ...tenantClause, $or: untrackedOr, archivedAt: null }),
      ]);
      return { inbox, unread: unreadReplies, drafts: 0, sent, important, snoozed, reminders, scheduled: scheduledKeys.length, archived, untracked };
    }),
  ]);

  // The per-request Smartlead sweep runs only off the worker role. On web
  // instances it is skipped so N replicas never multiply Smartlead load —
  // category freshness comes from the worker's webhook + background sync.
  const sweepDisabled = req.nextUrl.searchParams.get("sweep") === "0"
    || (process.env.APP_ROLE || "worker").toLowerCase() === "web";
  if (!sweepDisabled) {
    void runSharedSweep(threads as unknown as ThreadLike[]).catch(() => null);
  }

  return NextResponse.json({
    threads,
    total,
    unreadCount,
    folderCounts,
    facets: {
      clients: clientsFacet,
      campaigns: campaignsWithClient,
      categories: categories.map((c) => ({ key: c._id, count: c.count })),
    },
    availableCategories: (availableCategories || []).map((c) => ({ id: c.id, name: c.name, description: c.description || "" })),
    sync: {
      lastSyncedAt: state.lastSyncedAt,
      syncingAt: state.syncingAt,
      heartbeatAt: state.heartbeatAt,
      cancelRequested: !!state.cancelRequested,
      progress: state.progress || null,
      stale: isStale(state.lastSyncedAt),
      lastError: state.lastError || "",
      lastSyncCompletedAt: state.lastSyncCompletedAt || null,
      lastSyncNewThreads: state.lastSyncNewThreads || 0,
      lastSyncRefreshed: state.lastSyncRefreshed || 0,
    },
    queue: {
      pendingCategoryUpdates: await pendingCategoryCount().catch(() => 0),
      rateLimitedFor: getSmartleadCooldownRemainingMs(),
    },
  });
}
