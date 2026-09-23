import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import ExecutionBinding from "@/lib/models/execution-binding";
import type { CampaignSchedule, CampaignSettings } from "./spec";

// Every write that configures a campaign also records it in Harvin.
//
// The wizard's schedule, settings and sender pickers used to post straight to the vendor
// and stop there, which is why the campaign definition only ever existed inside the
// vendor. These helpers close that loop: the provider still gets the instruction, and
// Harvin keeps the decision.

/** Find the Harvin campaign behind a provider's campaign id. */
export async function harvinCampaignFor(externalId: string | number): Promise<{ id: string; projectId: string } | null> {
  await connectDB();
  const ext = String(externalId);

  const bound = await ExecutionBinding.findOne({ kind: "campaign", externalId: ext })
    .select("harvinId projectId").lean<{ harvinId?: string; projectId?: string } | null>();
  if (bound?.harvinId) {
    const c = await ClientCampaign.findOne({ id: bound.harvinId }).select("id projectId").lean<{ id: string; projectId: string } | null>();
    if (c) return { id: c.id, projectId: c.projectId };
  }

  // Campaigns created before bindings existed are still reachable by the legacy column.
  const n = Number(ext);
  if (!Number.isFinite(n)) return null;
  const c = await ClientCampaign.findOne({ smartleadCampaignId: n }).select("id projectId").lean<{ id: string; projectId: string } | null>();
  return c ? { id: c.id, projectId: c.projectId } : null;
}

export async function persistSchedule(externalId: string | number, schedule: Partial<CampaignSchedule>): Promise<void> {
  const c = await harvinCampaignFor(externalId);
  if (!c) return;
  const set: Record<string, unknown> = {};
  if (schedule.timezone) set["schedule.timezone"] = schedule.timezone;
  if (Array.isArray(schedule.daysOfWeek)) set["schedule.daysOfWeek"] = schedule.daysOfWeek;
  if (schedule.startHour) set["schedule.startHour"] = schedule.startHour;
  if (schedule.endHour) set["schedule.endHour"] = schedule.endHour;
  if (schedule.minGapMinutes != null) set["schedule.minGapMinutes"] = Number(schedule.minGapMinutes);
  if (schedule.maxNewLeadsPerDay != null) set["schedule.maxNewLeadsPerDay"] = Number(schedule.maxNewLeadsPerDay);
  if (schedule.startDate !== undefined) set["schedule.startDate"] = schedule.startDate ? new Date(schedule.startDate) : null;
  if (!Object.keys(set).length) return;
  await ClientCampaign.updateOne({ id: c.id }, { $set: set }).catch(() => undefined);
}

export async function persistSettings(externalId: string | number, settings: Partial<CampaignSettings>): Promise<void> {
  const c = await harvinCampaignFor(externalId);
  if (!c) return;
  const set: Record<string, unknown> = {};
  if (settings.stopOn) set["settings.stopOn"] = settings.stopOn;
  if (settings.trackOpens != null) set["settings.trackOpens"] = !!settings.trackOpens;
  if (settings.trackClicks != null) set["settings.trackClicks"] = !!settings.trackClicks;
  if (settings.plainText != null) set["settings.plainText"] = !!settings.plainText;
  if (settings.espMatching != null) set["settings.espMatching"] = !!settings.espMatching;
  if (settings.followUpPercentage != null) set["settings.followUpPercentage"] = Number(settings.followUpPercentage);
  if (settings.unsubscribeText != null) set["settings.unsubscribeText"] = String(settings.unsubscribeText);
  if (!Object.keys(set).length) return;
  await ClientCampaign.updateOne({ id: c.id }, { $set: set }).catch(() => undefined);
}

/**
 * Record senders by address. Provider account ids are deliberately not stored on the
 * campaign — they are the one thing guaranteed to be wrong after a provider change.
 */
export async function persistMailboxes(externalId: string | number, emails: string[]): Promise<void> {
  const c = await harvinCampaignFor(externalId);
  if (!c) return;
  const clean = [...new Set(emails.map((e) => String(e || "").trim().toLowerCase()).filter((e) => e.includes("@")))];
  await ClientCampaign.updateOne({ id: c.id }, { $set: { mailboxes: clean } }).catch(() => undefined);
}
