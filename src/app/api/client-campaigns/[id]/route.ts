import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import Template from "@/lib/models/template";
import {
  fetchCampaignAnalytics,
  fetchCampaignAnalyticsByDate,
  fetchCampaignSequences,
  getCampaignReplyMetrics,
  deleteSmartleadCampaign,
  createSmartleadCampaign,
  renameSmartleadCampaign,
} from "@/lib/smartlead";
import { isDemoCampaignLocalId, demoCampaignIntel } from "@/lib/demo-data";
import { enforceCampaignName, defaultCampaignName } from "@/lib/campaign-naming";
import { removeImportedTemplatesForCampaign } from "@/lib/templates-sync";

type LeanCampaign = Record<string, unknown> & {
  id: string;
  projectId: string;
  name: string;
  month?: string;
  year?: number;
  smartleadCampaignId?: number | null;
  sequenceSteps?: Array<{ step: number; delayDays: number; subject: string; body: string }>;
};

const ALLOWED_RANGES = [1, 7, 14, 30] as const;
type RangeDays = (typeof ALLOWED_RANGES)[number];

type TrendBuckets = {
  rangeDays: number;
  labels: string[];
  isoDates: string[];
  sent: number[];
  opens: number[];
  replies: number[];
  meetings: number[];
};

function parseRange(raw: string | null): RangeDays {
  const n = Number(raw);
  if (ALLOWED_RANGES.includes(n as RangeDays)) return n as RangeDays;
  return 14;
}

function startOfLocalDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildDayWindow(rangeDays: number): { labels: string[]; isoDates: string[]; startMs: number } {
  const today = startOfLocalDay(new Date());
  const labels: string[] = [];
  const isoDates: string[] = [];
  for (let i = rangeDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
    isoDates.push(formatIsoDate(d));
  }
  return { labels, isoDates, startMs: today.getTime() - (rangeDays - 1) * 86_400_000 };
}

function emptyTrend(rangeDays: number): TrendBuckets {
  const { labels, isoDates } = buildDayWindow(rangeDays);
  return {
    rangeDays,
    labels,
    isoDates,
    sent: new Array(rangeDays).fill(0),
    opens: new Array(rangeDays).fill(0),
    replies: new Array(rangeDays).fill(0),
    meetings: new Array(rangeDays).fill(0),
  };
}

function parseMeetingDate(s: unknown): number | null {
  if (!s || typeof s !== "string") return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  let d = new Date(trimmed);
  if (!Number.isFinite(d.getTime())) {
    const m = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (m) {
      const month = Number(m[1]);
      const day = Number(m[2]);
      let year = Number(m[3]);
      if (year < 100) year += 2000;
      d = new Date(year, month - 1, day);
    }
  }
  if (!Number.isFinite(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

async function buildDailyTrend(
  campaignId: string,
  rangeDays: number,
  meetings: Array<Record<string, unknown>>,
): Promise<TrendBuckets> {
  const trend = emptyTrend(rangeDays);

  const dayResults = await Promise.all(
    trend.isoDates.map((iso) =>
      fetchCampaignAnalyticsByDate(campaignId, iso, iso).catch(() => null),
    ),
  );
  dayResults.forEach((day, i) => {
    if (!day) return;
    trend.sent[i] = Number(day.sent_count) || 0;
    trend.opens[i] = Number(day.unique_open_count ?? day.open_count) || 0;
    trend.replies[i] = Number(day.unique_reply_count ?? day.reply_count) || 0;
  });

  const startMs = startOfLocalDay(new Date()).getTime() - (rangeDays - 1) * 86_400_000;
  for (const d of meetings) {
    const status = String(d.meetingStatus || "");
    if (status !== "scheduled" && status !== "done") continue;
    const t = parseMeetingDate(d.meetingDate);
    if (t == null) continue;
    const idx = Math.floor((t - startMs) / 86_400_000);
    if (idx >= 0 && idx < rangeDays) trend.meetings[idx]++;
  }

  return trend;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rangeDays = parseRange(req.nextUrl.searchParams.get("range"));
  if (isDemoCampaignLocalId(id)) return NextResponse.json(demoCampaignIntel(id, rangeDays));

  await connectDB();
  const includeMetrics = req.nextUrl.searchParams.get("metrics") !== "0";

  const campaign = await ClientCampaign.findOne({ id }).lean<LeanCampaign | null>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { _id, __v, ...rest } = campaign as Record<string, unknown>;
  void _id; void __v;

  let meetingsBooked = 0;
  let signups = 0;
  let noShow = 0;
  let notInterested = 0;
  let allMeetings: Array<Record<string, unknown>> = [];
  let recentMeetings: Array<Record<string, unknown>> = [];
  if (includeMetrics) {
    const detailFilter: Record<string, unknown> = { projectId: campaign.projectId };
    if (campaign.month) detailFilter.month = campaign.month;
    if (campaign.year) detailFilter.year = campaign.year;
    const details = await ClientDetail.find(detailFilter)
      .sort({ meetingDate: -1, meetingTime: -1 })
      .limit(500)
      .lean();
    allMeetings = details as Array<Record<string, unknown>>;
    for (const d of allMeetings) {
      const status = (d.meetingStatus as string) || "";
      if (status === "scheduled" || status === "done") meetingsBooked++;
      if (status === "signupCompleted" || status === "firstTransactionDone") signups++;
      if (status === "noShow") noShow++;
      if (status === "notInterested") notInterested++;
    }
    recentMeetings = allMeetings.slice(0, 8).map((d) => ({
      id: d.id,
      meetingId: d.meetingId,
      companyName: d.companyName,
      contactName: d.contactName,
      meetingStatus: d.meetingStatus,
      meetingDate: d.meetingDate,
      meetingTime: d.meetingTime,
    }));
  }

  // DB-ONLY: read the worker-maintained snapshot — never call Smartlead here, so
  // page traffic can never overload Smartlead or the server.
  let smartleadAnalytics: Record<string, unknown> | null = null;
  let smartleadSequences: unknown[] = [];
  let trend: TrendBuckets = emptyTrend(rangeDays);
  let syncing = false;
  if (includeMetrics && campaign.smartleadCampaignId) {
    const snap = await CampaignSnapshot.findOne({ localId: id })
      .select("analytics sequences dailyReach uniqueReplies positiveReplies syncedAt")
      .lean<{ analytics?: Record<string, unknown>; sequences?: unknown[]; dailyReach?: Array<{ date: string; sent: number; replied: number }>; uniqueReplies?: number; positiveReplies?: number; syncedAt?: Date } | null>();
    if (snap?.syncedAt) {
      smartleadAnalytics = snap.analytics ? { ...snap.analytics, unique_reply_count: snap.uniqueReplies || 0, positive_reply_count: snap.positiveReplies || 0 } : null;
      smartleadSequences = snap.sequences || [];
      const { labels, isoDates } = buildDayWindow(rangeDays);
      const reach = new Map((snap.dailyReach || []).map((d) => [d.date, d]));
      const meetByDay = new Map<string, number>();
      for (const m of allMeetings) { const md = String(m.meetingDate || "").slice(0, 10); if (md) meetByDay.set(md, (meetByDay.get(md) || 0) + 1); }
      trend = {
        rangeDays, labels, isoDates,
        sent: isoDates.map((d) => reach.get(d)?.sent || 0),
        opens: isoDates.map(() => 0),
        replies: isoDates.map((d) => reach.get(d)?.replied || 0),
        meetings: isoDates.map((d) => meetByDay.get(d) || 0),
      };
      // Keep Performance in sync with Smartlead: if the snapshot is stale, queue a
      // background refresh (worker pulls from Smartlead) and tell the UI to re-poll —
      // we still return the current snapshot immediately, never blocking on Smartlead.
      const STALE_MS = 10 * 60_000;
      if (Date.now() - new Date(snap.syncedAt).getTime() > STALE_MS) {
        syncing = true;
        await CampaignSnapshot.updateOne({ localId: id }, { $set: { requestedAt: new Date(), smartleadCampaignId: campaign.smartleadCampaignId, projectId: campaign.projectId || "" } }, { upsert: true }).catch(() => undefined);
      }
    } else {
      syncing = true;
      await CampaignSnapshot.updateOne({ localId: id }, { $set: { requestedAt: new Date(), smartleadCampaignId: campaign.smartleadCampaignId, projectId: campaign.projectId || "" } }, { upsert: true }).catch(() => undefined);
    }
  }

  // Fallback: if the Smartlead snapshot has no sequences yet (not synced, rate
  // limited, or all steps filtered out), surface the templates the team linked to
  // this campaign from the library so "Templates" never shows an empty 0 for a
  // campaign that is actually running email steps.
  if (smartleadSequences.length === 0 && campaign.smartleadCampaignId) {
    const linkedTemplates = await Template.find({
      projectId: campaign.projectId,
      linkedCampaignIds: campaign.smartleadCampaignId,
    })
      .select("name subject body createdAt")
      .sort({ createdAt: 1 })
      .lean<Array<{ name?: string; subject?: string; body?: string }>>();
    if (linkedTemplates.length > 0) {
      smartleadSequences = linkedTemplates.map((t, i) => ({
        step: i + 1,
        delayDays: 0,
        subject: t.subject || t.name || "",
        body: t.body || "",
      }));
      if (syncing) syncing = false;
    }
  }

  return NextResponse.json({
    campaign: rest,
    smartleadAnalytics,
    smartleadSequences,
    syncing,
    derived: {
      meetingsBooked,
      signups,
      noShow,
      notInterested,
      recentMeetings,
      trend,
    },
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const body = await req.json();
  const allowed = [
    "name", "month", "year", "status", "owner", "description",
    "targetLeads", "targetMeetings", "targetSignups",
    "angles", "workingNotes", "notWorkingNotes",
    "smartleadCampaignId", "sequenceSteps", "archived", "tags",
    "privateInfra", "privateInfraAppliedAt",
  ];
  const update: Record<string, unknown> = {};
  for (const k of allowed) {
    if (k in body) update[k] = body[k];
  }


  // Resolved once and shared by the rename below and the push further down, both of
  // which need it to build a name — the push previously had no client to fall back on.
  let ownerClientName: string | null = null;
  const clientNameForCampaign = async (): Promise<string> => {
    if (ownerClientName !== null) return ownerClientName;
    const owner = await ClientCampaign.findOne({ id }).select("clientName projectId").lean<{ clientName?: string; projectId?: string } | null>();
    let n = owner?.clientName || "";
    if (!n && owner?.projectId) {
      const proj = await Project.findOne({ id: owner.projectId }).select("clientName").lean<{ clientName?: string } | null>();
      n = proj?.clientName || "";
    }
    ownerClientName = n;
    return n;
  };

  // A rename must keep the client prefix too, otherwise the convention only holds at
  // creation time and drifts the first time someone edits a name.
  if ("name" in update) {
    update.name = enforceCampaignName(await clientNameForCampaign(), String(update.name || ""));
  }  if ("year" in update) update.year = Number(update.year) || 0;
  if ("targetLeads" in update) update.targetLeads = Number(update.targetLeads) || 0;
  if ("targetMeetings" in update) update.targetMeetings = Number(update.targetMeetings) || 0;
  if ("targetSignups" in update) update.targetSignups = Number(update.targetSignups) || 0;
  if ("smartleadCampaignId" in update) {
    update.smartleadCampaignId = update.smartleadCampaignId ? Number(update.smartleadCampaignId) : null;
  }

  // Push an unlinked campaign to the sending platform so it can open in the
  // single create/edit wizard (no separate legacy form).
  if (body.pushToSmartlead) {
    const existing = await ClientCampaign.findOne({ id }).select("smartleadCampaignId name").lean<{ smartleadCampaignId?: number | null; name?: string }>();
    if (existing && !existing.smartleadCampaignId) {
      try {
        const created = await createSmartleadCampaign(String(update.name || existing.name || defaultCampaignName(await clientNameForCampaign())));
        if (created?.id) update.smartleadCampaignId = Number(created.id);
        else throw new Error("no campaign id returned");
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't create the campaign on the sending platform" }, { status: 502 });
      }
    }
  }

  const updated = await ClientCampaign.findOneAndUpdate(
    { id },
    { $set: update },
    { new: true },
  ).lean<LeanCampaign | null>();
  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Archiving a campaign takes it off the client, so the copy it auto-imported has to go
  // with it — otherwise that campaign's templates keep ranking as this client's own.
  if (update.archived === true && updated.smartleadCampaignId) {
    void removeImportedTemplatesForCampaign(updated.projectId, updated.smartleadCampaignId)
      .catch(() => undefined);
  }

  // Keep the sending-platform campaign name in sync so it isn't stuck as "Untitled".
  if ("name" in update && updated.smartleadCampaignId && String(updated.name || "").trim()) {
    void renameSmartleadCampaign(updated.smartleadCampaignId, String(updated.name)).catch(() => undefined);
  }

  const { _id, __v, ...rest } = updated as Record<string, unknown>;
  void _id; void __v;
  return NextResponse.json({ ok: true, campaign: rest });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connectDB();
  const { id } = await params;
  const campaign = await ClientCampaign.findOne({ id }).select("smartleadCampaignId").lean<{ smartleadCampaignId?: number | null }>();
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let smartlead: { ok: boolean; error?: string } = { ok: true };
  if (campaign.smartleadCampaignId) {
    smartlead = await deleteSmartleadCampaign(campaign.smartleadCampaignId).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : "Delete failed on the sending platform" }));
  }
  await ClientCampaign.deleteOne({ id });
  await CampaignSnapshot.deleteOne({ localId: id }).catch(() => undefined);
  return NextResponse.json({ ok: true, smartleadDeleted: smartlead.ok, smartleadError: smartlead.ok ? undefined : smartlead.error });
}
