import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import InboxThread from "@/lib/models/inbox-thread";
import ScheduledSend from "@/lib/models/scheduled-send";
import Template from "@/lib/models/template";
import { fetchLeadCategories } from "@/lib/smartlead";
import { wrap } from "@/lib/server-cache";
import { getSyncState } from "@/lib/inbox-sync";
import { UNTRACKED_SENDER_PATTERN } from "@/lib/inbox-untracked";
import { HIDDEN_CATEGORY_CLAUSE, shouldHideCategories } from "@/lib/inbox-hidden-categories";
import { campaignClause, companyMembers, sdrInboxScope, withTimeout } from "./scope";

export const dynamic = "force-dynamic";

const FALLBACK_CATEGORIES = ["Interested", "Meeting Request", "Information Request", "Out Of Office", "Not Interested", "Do Not Contact", "Wrong Person"];

type ThreadRow = {
  threadKey: string; leadId: number; campaignId: number; campaignName?: string; leadFirstName?: string; leadLastName?: string;
  leadEmail?: string; leadCompany?: string; leadTitle?: string; leadPhone?: string; category?: string; replyCount?: number;
  lastReplyAt?: Date | null; lastReplyPreview?: string; lastReplySubject?: string; locallyReadAt?: Date | null; starred?: boolean;
  archivedAt?: Date | null; assignedTo?: string; labels?: string[]; snoozedUntil?: Date | null; reminderAt?: Date | null; sdrNote?: string;
};

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const scope = await sdrInboxScope(sp.get("actor") || "");
  if (!scope) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const folder = (sp.get("folder") || "inbox").trim();
  const categoryList = (sp.get("category") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const campaign = (sp.get("campaign") || "all").trim();
  const label = (sp.get("label") || "").trim();
  const q = (sp.get("q") || "").trim();
  const oldest = sp.get("sort") === "oldest";
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit") || 50)));
  const offset = Math.max(0, Number(sp.get("offset") || 0));

  await connectDB();
  const tenant = campaignClause(scope);
  const now = new Date();
  const untrackedRx = { $regex: UNTRACKED_SENDER_PATTERN, $options: "i" };
  const untrackedOr = [{ leadEmail: untrackedRx }, { replyParticipants: untrackedRx }];
  const quiet = shouldHideCategories(categoryList) ? [...untrackedOr, HIDDEN_CATEGORY_CLAUSE] : untrackedOr;
  const scheduledKeys = scope.campaignIds.length
    ? await ScheduledSend.distinct("threadKey", { status: "pending", campaignId: { $in: scope.campaignIds } }) as string[]
    : [];

  const filter: Record<string, unknown> = { ...tenant };
  if (campaign !== "all") {
    const id = Number(campaign);
    filter.campaignId = scope.campaignIds.includes(id) ? id : -1;
  }
  if (categoryList.length) filter.category = { $in: categoryList };
  if (label) filter.labels = label;
  switch (folder) {
    case "unread": Object.assign(filter, { locallyReadAt: null, archivedAt: null, $nor: quiet }); break;
    case "important": filter.starred = true; break;
    case "snoozed": filter.snoozedUntil = { $gt: now }; break;
    case "reminders": filter.reminderAt = { $ne: null }; break;
    case "archived": filter.archivedAt = { $ne: null }; break;
    case "untracked": Object.assign(filter, { $and: [{ $or: untrackedOr }], archivedAt: null }); break;
    case "sent": Object.assign(filter, { hasSentReply: true, archivedAt: null }); break;
    case "scheduled": filter.threadKey = scheduledKeys.length ? { $in: scheduledKeys } : "__none__"; break;
    case "drafts": filter.threadKey = "__none__"; break;
    default: Object.assign(filter, { archivedAt: null, $nor: quiet }); break;
  }
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { leadEmail: rx }, { leadFirstName: rx }, { leadLastName: rx }, { leadCompany: rx },
      { campaignName: rx }, { lastReplySubject: rx }, { lastReplyPreview: rx },
    ];
  }

  const factsKey = `sdr-inbox-facts:${scope.me.email}`;
  const [threads, total, facts, members, templates, categoriesLive, state] = await Promise.all([
    InboxThread.find(filter).sort({ lastReplyAt: oldest ? 1 : -1 }).skip(offset).limit(limit).lean<ThreadRow[]>(),
    InboxThread.countDocuments(filter),
    wrap(factsKey, 10_000, async () => {
      const noise = [...untrackedOr, HIDDEN_CATEGORY_CLAUSE];
      const [inbox, unread, important, sent, snoozed, reminders, archived, untracked, cats, camps, labels] = await Promise.all([
        InboxThread.countDocuments({ ...tenant, archivedAt: null, $nor: noise }),
        InboxThread.countDocuments({ ...tenant, locallyReadAt: null, archivedAt: null, $nor: noise }),
        InboxThread.countDocuments({ ...tenant, starred: true }),
        InboxThread.countDocuments({ ...tenant, hasSentReply: true, archivedAt: null }),
        InboxThread.countDocuments({ ...tenant, snoozedUntil: { $gt: now } }),
        InboxThread.countDocuments({ ...tenant, reminderAt: { $ne: null } }),
        InboxThread.countDocuments({ ...tenant, archivedAt: { $ne: null } }),
        InboxThread.countDocuments({ ...tenant, $or: untrackedOr, archivedAt: null }),
        InboxThread.aggregate<{ _id: string; count: number }>([
          { $match: { ...tenant, category: { $ne: "" } } },
          { $group: { _id: "$category", count: { $sum: 1 } } },
        ]),
        InboxThread.aggregate<{ _id: number; name: string; count: number }>([
          { $match: tenant },
          { $group: { _id: "$campaignId", name: { $last: "$campaignName" }, count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        InboxThread.aggregate<{ _id: string; count: number }>([
          { $match: { ...tenant, labels: { $exists: true, $ne: [] } } },
          { $unwind: "$labels" },
          { $group: { _id: "$labels", count: { $sum: 1 } } },
        ]),
      ]);
      return {
        folderCounts: { inbox, unread, drafts: 0, sent, important, snoozed, reminders, scheduled: 0, archived, untracked },
        categories: cats.map((c) => ({ key: c._id, count: c.count })),
        campaigns: camps.map((c) => ({ id: c._id, name: c.name || `Campaign ${c._id}`, count: c.count })),
        labels: labels.map((l) => ({ name: l._id, count: l.count })),
      };
    }),
    wrap(`sdr-inbox-members:${scope.me.companyId}`, 60_000, () => companyMembers(scope.me.companyId)),
    wrap(`sdr-inbox-templates:${scope.me.email}`, 60_000, () =>
      Template.find({ projectId: { $in: scope.me.projectIds } }).sort({ updatedAt: -1 }).limit(60)
        .select("id name subject body").lean<Array<{ id: string; name: string; subject?: string; body?: string }>>()),
    withTimeout(wrap("sdr-inbox-lead-categories", 10 * 60_000, () => fetchLeadCategories()), 1200),
    getSyncState().catch(() => null),
  ]);

  const live = (categoriesLive || []).map((c) => ({ id: Number(c.id), name: String(c.name) })).filter((c) => c.name);
  const seen = new Set(live.map((c) => c.name.toLowerCase()));
  const extra = [...FALLBACK_CATEGORIES, ...facts.categories.map((c) => c.key)]
    .filter((n) => n && !seen.has(n.toLowerCase()) && (seen.add(n.toLowerCase()), true))
    .map((name) => ({ id: 0, name }));

  return NextResponse.json({
    me: { name: scope.me.name, email: scope.me.email },
    threads: threads.map((t) => ({
      threadKey: t.threadKey,
      leadId: t.leadId,
      campaignId: t.campaignId,
      campaignName: t.campaignName || "",
      leadFirstName: t.leadFirstName || "",
      leadLastName: t.leadLastName || "",
      leadEmail: t.leadEmail || "",
      leadCompany: t.leadCompany || "",
      leadTitle: t.leadTitle || "",
      leadPhone: t.leadPhone || "",
      category: t.category || "",
      replyCount: t.replyCount || 0,
      lastReplyAt: t.lastReplyAt || null,
      lastReplyPreview: t.lastReplyPreview || "",
      lastReplySubject: t.lastReplySubject || "",
      unread: !t.locallyReadAt,
      starred: !!t.starred,
      archived: !!t.archivedAt,
      assignedTo: t.assignedTo || "",
      labels: Array.isArray(t.labels) ? t.labels : [],
      snoozedUntil: t.snoozedUntil || null,
      reminderAt: t.reminderAt || null,
      note: t.sdrNote || "",
    })),
    total,
    offset,
    limit,
    folderCounts: { ...facts.folderCounts, scheduled: scheduledKeys.length },
    facets: { categories: facts.categories, campaigns: facts.campaigns, labels: facts.labels },
    availableCategories: [...live, ...extra],
    members,
    templates: templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject || "", body: t.body || "" })),
    lastSyncedAt: state?.lastSyncedAt || null,
  });
}
