import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ExecutionBinding from "@/lib/models/execution-binding";
import { canViewControlCenter } from "@/lib/execution/access";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// One-time lift for campaigns that predate the spec.
//
// Their schedule and senders were only ever mirrored into CampaignSnapshot by the sync,
// so they exist in Harvin but as a description of the provider rather than as Harvin's
// own decision. This promotes that mirror into the authored spec, and binds the campaign
// so provider identity stops living in the smartleadCampaignId column.
//
// Reads only from what has already been synced — it makes no provider calls, so it is
// safe to run at any time. Dry-run by default.

type Snap = {
  localId: string;
  schedule?: {
    timezone?: string; days_of_the_week?: number[]; start_hour?: string; end_hour?: string;
    min_time_btw_emails?: number; max_new_leads_per_day?: number; schedule_start_time?: string | null;
  } | null;
  // The sync stores senders camelCased (fromEmail), not in the vendor's snake_case.
  emailAccounts?: Array<{ fromEmail?: string; from_email?: string; email?: string }>;
  analytics?: Record<string, unknown> | null;
};

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await canViewControlCenter(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const apply = body.apply === true;
  const onlyProject = String(body.projectId || "");

  await connectDB();
  const filter: Record<string, unknown> = { smartleadCampaignId: { $ne: null } };
  if (onlyProject) filter.projectId = onlyProject;

  const campaigns = await ClientCampaign.find(filter)
    .select("id projectId name smartleadCampaignId schedule settings mailboxes")
    .lean<Array<{
      id: string; projectId: string; name: string; smartleadCampaignId: number;
      schedule?: { timezone?: string }; mailboxes?: string[];
    }>>();

  const snaps = await CampaignSnapshot.find({ localId: { $in: campaigns.map((c) => c.id) } })
    .select("localId schedule emailAccounts analytics").lean<Snap[]>();
  const byLocal = new Map(snaps.map((s) => [s.localId, s]));

  const changes: Array<{ id: string; name: string; schedule: boolean; mailboxes: number; bound: boolean }> = [];

  for (const c of campaigns) {
    const snap = byLocal.get(c.id);
    const set: Record<string, unknown> = {};
    let didSchedule = false;

    const sch = snap?.schedule;
    // Only fill a gap — never overwrite a schedule somebody has since authored in Harvin.
    if (sch && !c.schedule?.timezone) {
      if (sch.timezone) set["schedule.timezone"] = sch.timezone;
      if (Array.isArray(sch.days_of_the_week)) set["schedule.daysOfWeek"] = sch.days_of_the_week.map(Number);
      if (sch.start_hour) set["schedule.startHour"] = sch.start_hour;
      if (sch.end_hour) set["schedule.endHour"] = sch.end_hour;
      if (sch.min_time_btw_emails != null) set["schedule.minGapMinutes"] = Number(sch.min_time_btw_emails);
      if (sch.max_new_leads_per_day != null) set["schedule.maxNewLeadsPerDay"] = Number(sch.max_new_leads_per_day);
      if (sch.schedule_start_time) set["schedule.startDate"] = new Date(sch.schedule_start_time);
      didSchedule = Object.keys(set).length > 0;
    }

    const emails = [...new Set((snap?.emailAccounts || [])
      .map((a) => String(a.fromEmail || a.from_email || a.email || "").trim().toLowerCase())
      .filter((e) => e.includes("@")))];
    if (emails.length && !(c.mailboxes || []).length) set.mailboxes = emails;

    const needsBinding = !(await ExecutionBinding.exists({
      kind: "campaign", harvinId: c.id, provider: "smartlead",
    }));

    if (!Object.keys(set).length && !needsBinding) continue;
    changes.push({
      id: c.id, name: c.name, schedule: didSchedule,
      mailboxes: (set.mailboxes as string[] | undefined)?.length || 0,
      bound: needsBinding,
    });

    if (apply) {
      if (Object.keys(set).length) {
        await ClientCampaign.updateOne({ id: c.id }, { $set: set }).catch(() => undefined);
      }
      if (needsBinding) {
        await ExecutionBinding.updateOne(
          { kind: "campaign", harvinId: c.id, provider: "smartlead" },
          {
            $set: { externalId: String(c.smartleadCampaignId), channel: "email", projectId: c.projectId },
            $setOnInsert: { desiredStatus: "draft", providerStatus: "unknown", syncStatus: "pending" },
          },
          { upsert: true },
        ).catch(() => undefined);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    apply,
    campaignsExamined: campaigns.length,
    campaignsChanged: changes.length,
    scheduleFilled: changes.filter((c) => c.schedule).length,
    mailboxesFilled: changes.filter((c) => c.mailboxes > 0).length,
    bindingsCreated: changes.filter((c) => c.bound).length,
    sample: changes.slice(0, 25),
    note: apply ? "applied" : "dry run — POST { apply: true } to write",
  });
}
