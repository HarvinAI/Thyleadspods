import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import { addSmartleadSequences } from "@/lib/smartlead";
import { emailEngine } from "@/lib/execution";
import { isDemoProject, demoClientCampaigns } from "@/lib/demo-data";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { canWriteFor } from "@/lib/admin-tabs";
import { enforceCampaignName } from "@/lib/campaign-naming";
import Project from "@/lib/models/project";

async function actorCanWrite(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return true;
  if (e === SUPERADMIN_EMAIL) return true;
  const u = await UserModel.findOne({ email: e }).select("role clientAccess").lean<{ role?: string; clientAccess?: Record<string, string> }>();
  if (!u) return true;
  return canWriteFor(u.role || "pod", u.clientAccess, projectId);
}

export async function GET(req: NextRequest) {
  await connectDB();
  const projectId = req.nextUrl.searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json(demoClientCampaigns());
  }
  const includeArchived = req.nextUrl.searchParams.get("includeArchived") === "1";
  const filter: Record<string, unknown> = { projectId };
  if (!includeArchived) filter.archived = { $ne: true };
  const campaigns = await ClientCampaign.find(filter).sort({ createdAt: -1 }).lean();
  const localIds = campaigns.map((c) => c.id as string).filter(Boolean);
  const snaps = localIds.length
    ? await CampaignSnapshot.find({ localId: { $in: localIds } }).select("localId totalLeads leadStatusCounts analytics uniqueReplies positiveReplies syncedAt").lean<Array<{ localId: string; totalLeads?: number; leadStatusCounts?: Record<string, number>; analytics?: Record<string, unknown> | null; uniqueReplies?: number; positiveReplies?: number; syncedAt?: Date }>>()
    : [];
  const leadsByLocal = new Map(snaps.map((s) => [s.localId, s.totalLeads || 0]));
  // Derive the live metrics the campaign card shows from the DB snapshot, so the new
  // card design renders for EVERY linked campaign even when the live Smartlead list
  // fetch is empty/rate-limited (which is why some clients showed the old design).
  const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const liveStatsByLocal = new Map<string, Record<string, number>>();
  for (const s of snaps) {
    const a = s.analytics || {};
    liveStatsByLocal.set(s.localId, {
      sent: num(a.sent_count),
      total: num(a.total_count) || (s.totalLeads || 0),
      opens: num(a.unique_open_count) || num(a.open_count),
      replies: num(a.unique_reply_count) || num(a.reply_count) || num(s.uniqueReplies),
      positive: num(a.positive_reply_count) || num(s.positiveReplies),
      bounces: num(a.bounce_count),
      unsub: num(a.unsubscribed_count),
    });
  }
  // Bucket Smartlead's per-lead statuses into the 4 buckets shown on the card.
  const bucketOf = (raw: string): "completed" | "blocked" | "inProgress" | "notStarted" => {
    const s = String(raw || "").toLowerCase();
    if (/complet/.test(s)) return "completed";
    if (/block|bounce|stopped|revenue/.test(s)) return "blocked";
    if (/not.?start|pending|paused|^$/.test(s)) return "notStarted";
    return "inProgress"; // started / inprogress / in_sequence / etc.
  };
  const statsByLocal = new Map<string, { total: number; notStarted: number; inProgress: number; completed: number; blocked: number }>();
  for (const s of snaps) {
    const total = s.totalLeads || 0;
    // campaign_lead_stats is what the provider's own dashboard shows, and it is exact
    // rather than a bounded sample, so use it whenever the sync captured it.
    const cls = (s.analytics as Record<string, unknown> | undefined)?.campaign_lead_stats as Record<string, unknown> | undefined;
    if (cls && Number(cls.total) > 0) {
      const t = num(cls.total);
      const completed = num(cls.completed);
      const blocked = num(cls.blocked) + num(cls.stopped) + num(cls.bounced);
      const notStarted = num(cls.notStarted);
      statsByLocal.set(s.localId, {
        total: t, notStarted, completed, blocked,
        inProgress: Math.max(0, t - notStarted - completed - blocked),
      });
      continue;
    }
    const counts = s.leadStatusCounts || {};
    let completed = 0, blocked = 0, inProgress = 0;
    for (const [k, v] of Object.entries(counts)) {
      const n = Number(v) || 0;
      const b = bucketOf(k);
      if (b === "completed") completed += n;
      else if (b === "blocked") blocked += n;
      else if (b === "inProgress") inProgress += n;
    }
    // Anything not surveyed / not started falls into "not started" so the buckets
    // always sum to the real total (leadStatusCounts is a bounded sample).
    const notStarted = Math.max(0, total - completed - blocked - inProgress);
    statsByLocal.set(s.localId, { total, notStarted, inProgress, completed, blocked });
  }
  // How far through the campaign each one actually is.
  //
  // Counting only leads who finished the WHOLE sequence is too coarse: a 4-step campaign
  // that has delivered step 1 to everybody has genuinely done a quarter of its work, but
  // reads 0% for days. Progress is measured per step — a lead on step 1 of 4 is 25% done
  // — while a lead that stopped (replied, bounced, unsubscribed) counts as fully done,
  // because no further email is coming for them.
  const TERMINAL = ["replied", "bounced", "unsubscribed", "stopped", "completed"];
  const stepsByLocal = new Map<string, number>();
  for (const c of campaigns) {
    const own = Array.isArray(c.sequenceSteps) ? (c.sequenceSteps as unknown[]).length : 0;
    const snapSeq = snaps.find((s) => s.localId === c.id) as { sequences?: unknown[] } | undefined;
    stepsByLocal.set(c.id as string, own || (Array.isArray(snapSeq?.sequences) ? snapSeq!.sequences!.length : 0));
  }

  // Emails delivered is the freshest measure of progress there is — it is the same
  // number as "sequence steps completed", and it does not wait for the per-lead sync to
  // catch up. Counting finished leads alone left a campaign that had emailed all five
  // recipients reading 0%, because none had reached the end of a four-step sequence.
  //
  // The one thing the email count cannot see is that a lead who replied or bounced will
  // never receive the rest of their sequence. Those undelivered steps are written off,
  // which is what lets a genuinely finished campaign reach 100% instead of stalling.
  const terminalByLocal = new Map<string, { count: number; steps: number }>();
  if (localIds.length) {
    const agg = await CampaignEnrolment.aggregate([
      { $match: { harvinId: { $in: localIds }, status: { $in: TERMINAL } } },
      { $group: { _id: "$harvinId", count: { $sum: 1 }, steps: { $sum: "$step" } } },
    ]).catch(() => [] as Array<{ _id: string; count: number; steps: number }>);
    for (const r of agg) terminalByLocal.set(r._id, { count: r.count, steps: r.steps });
  }

  const sanitized = campaigns.map((c: Record<string, unknown>) => {
    const { _id, __v, ...rest } = c;
    void _id; void __v;
    const ended = c.status === "completed" || c.status === "archived";
    const live = liveStatsByLocal.get(c.id as string);
    const leadTotals = statsByLocal.get(c.id as string);
    const n = stepsByLocal.get(c.id as string) || 0;
    const term = terminalByLocal.get(c.id as string) || { count: 0, steps: 0 };
    const planned = live?.total || (leadTotals && n ? leadTotals.total * n : 0);
    const completionPct = (() => {
      if (ended) return 100;
      if (!planned) return null;
      // Steps that will never be delivered because the lead already stopped.
      const writtenOff = n ? Math.max(0, term.count * n - term.steps) : 0;
      const done = Math.min(planned, (live?.sent || 0) + writtenOff);
      const everyLeadDone = !!leadTotals && leadTotals.total > 0 && term.count >= leadTotals.total;
      if (everyLeadDone || done >= planned) return 100;
      return Math.min(99, Math.round((done / planned) * 100));
    })();
    return {
      ...rest,
      snapshotLeads: leadsByLocal.get(c.id as string) || 0,
      leadStats: statsByLocal.get(c.id as string) || null,
      liveStats: liveStatsByLocal.get(c.id as string) || null,
      completionPct,
      sequenceLength: stepsByLocal.get(c.id as string) || 0,
    };
  });
  return NextResponse.json({ campaigns: sanitized });
}

export async function POST(req: NextRequest) {
  // The demo client renders synthetic campaigns, so anything created here could never be
  // displayed — but the create path still reached the provider, leaving a real campaign
  // in the live account with no UI able to show or remove it.
  const demoGuard = await req.clone().json().catch(() => ({} as { projectId?: string }));
  if (isDemoProject(String((demoGuard as { projectId?: string }).projectId || ""))) {
    return NextResponse.json({ error: "Acme Demo is a synthetic dataset — campaigns cannot be created against it." }, { status: 400 });
  }
  await connectDB();
  const body = await req.json();
  if (!body?.projectId || !body?.name) {
    return NextResponse.json({ error: "projectId and name required" }, { status: 400 });
  }
  const actor = String(body.actor || body.createdBy || "").toLowerCase().trim();
  if (actor && !(await actorCanWrite(actor, String(body.projectId)))) {
    return NextResponse.json({ error: "You do not have write access for this client." }, { status: 403 });
  }
  const id = body.id || (typeof crypto !== "undefined" && "randomUUID" in crypto ? `cmp_${crypto.randomUUID()}` : `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  // Campaign names always carry their client. Resolved from the project rather than the
  // request body so a caller cannot skip it by omitting clientName.
  const owningProject = await Project.findOne({ id: String(body.projectId) }).select("clientName").lean<{ clientName?: string } | null>();
  const resolvedClientName = owningProject?.clientName || String(body.clientName || "");
  const campaignName = enforceCampaignName(resolvedClientName, String(body.name || ""));

  const sequenceSteps = Array.isArray(body.sequenceSteps)
    ? body.sequenceSteps
        .map((s: { step?: number; delayDays?: number; subject?: string; body?: string }, i: number) => ({
          step: Number(s.step) || i + 1,
          delayDays: Number(s.delayDays) || 0,
          subject: typeof s.subject === "string" ? s.subject : "",
          body: typeof s.body === "string" ? s.body : "",
        }))
        .filter((s: { subject: string; body: string }) => s.subject.trim() || s.body.trim())
    : [];

  let smartleadCampaignId: number | null = body.smartleadCampaignId ? Number(body.smartleadCampaignId) : null;
  let smartleadPushError: string | null = null;
  const wantsPush = !!body.pushToSmartlead && !smartleadCampaignId;

  if (wantsPush) {
    try {
      // Through the engine: it creates the campaign on whichever provider is active and
      // records the binding, so this route never names a vendor and the campaign can be
      // repointed later without touching it.
      const created = await emailEngine.createCampaign({
        harvinId: id, projectId: String(body.projectId), actor: actor || undefined, name: campaignName,
      });
      if (!created.ok) throw new Error(created.error);
      smartleadCampaignId = Number(created.externalId) || null;
      if (sequenceSteps.length > 0 && smartleadCampaignId) {
        try {
          await addSmartleadSequences(smartleadCampaignId, sequenceSteps);
        } catch (e) {
          smartleadPushError = `Campaign created, but sequences failed: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
    } catch (e) {
      smartleadPushError = e instanceof Error ? e.message : "campaign creation failed";
    }
  }

  const doc = {
    id,
    projectId: body.projectId,
    clientName: resolvedClientName,
    name: campaignName,
    month: body.month || "",
    year: typeof body.year === "number" ? body.year : Number(body.year) || new Date().getFullYear(),
    status: body.status || "planning",
    owner: body.owner || "",
    description: body.description || "",
    targetLeads: Number(body.targetLeads) || 0,
    targetMeetings: Number(body.targetMeetings) || 0,
    targetSignups: Number(body.targetSignups) || 0,
    angles: Array.isArray(body.angles) ? body.angles : [],
    workingNotes: body.workingNotes || "",
    notWorkingNotes: body.notWorkingNotes || "",
    smartleadCampaignId,
    sequenceSteps,
    createdBy: body.createdBy || "",
  };
  const createdDoc = await ClientCampaign.create(doc);
  const obj = createdDoc.toObject();
  return NextResponse.json({
    ok: true,
    campaign: { ...obj, _id: undefined, __v: undefined },
    smartleadPushed: !!smartleadCampaignId && wantsPush && !smartleadPushError,
    smartleadPushError,
  });
}
