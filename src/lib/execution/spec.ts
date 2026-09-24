import { connectDB } from "@/lib/mongodb";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignEnrolment from "@/lib/models/campaign-enrolment";
import { suppressedAmong } from "./suppression";
import type { DesiredStatus, LeadInput, SequenceStepInput } from "./types";

export type CampaignSchedule = {
  timezone: string;
  daysOfWeek: number[];
  startHour: string;
  endHour: string;
  minGapMinutes: number;
  maxNewLeadsPerDay: number;
  startDate: string | null;
};

export type CampaignSettings = {
  stopOn: "reply" | "click" | "open";
  trackOpens: boolean;
  trackClicks: boolean;
  plainText: boolean;
  espMatching: boolean;
  followUpPercentage: number;
  unsubscribeText: string;
};

export type LeadEnrolment = LeadInput & {
  step: number;
  lastSentAt: string | null;
  status: string;
};

export type CampaignSpec = {
  harvinId: string;
  projectId: string;
  clientName: string;
  name: string;
  desiredStatus: DesiredStatus;
  sequence: SequenceStepInput[];
  schedule: CampaignSchedule;
  settings: CampaignSettings;
  mailboxes: string[];
  leads: LeadEnrolment[];
  suppressed: string[];
};

export const DEFAULT_SCHEDULE: CampaignSchedule = {
  timezone: "Asia/Kolkata",
  daysOfWeek: [1, 2, 3, 4, 5],
  startHour: "09:00",
  endHour: "18:00",
  minGapMinutes: 20,
  maxNewLeadsPerDay: 100,
  startDate: null,
};

export const DEFAULT_SETTINGS: CampaignSettings = {
  stopOn: "reply",
  trackOpens: true,
  trackClicks: true,
  plainText: false,
  espMatching: false,
  followUpPercentage: 100,
  unsubscribeText: "",
};

const TERMINAL = new Set(["replied", "bounced", "unsubscribed", "stopped"]);

const localStatusToDesired = (s: string): DesiredStatus => {
  switch (String(s || "").toLowerCase()) {
    case "active": return "running";
    case "paused": return "paused";
    case "completed": return "completed";
    case "archived": return "stopped";
    default: return "draft";
  }
};

type CampaignDoc = {
  id: string; projectId: string; clientName?: string; name: string; status?: string;
  sequenceSteps?: SequenceStepInput[];
  schedule?: Partial<CampaignSchedule> & { startDate?: Date | null };
  settings?: Partial<CampaignSettings>;
  mailboxes?: string[];
};

export async function buildCampaignSpec(
  harvinId: string,
  opts: { includeTerminal?: boolean } = {},
): Promise<CampaignSpec | null> {
  await connectDB();
  const c = await ClientCampaign.findOne({ id: harvinId }).lean<CampaignDoc | null>();
  if (!c) return null;

  const enrolments = await CampaignEnrolment.find({ harvinId }).lean<Array<{
    email: string; firstName?: string; lastName?: string; companyName?: string;
    customFields?: Record<string, string>; step?: number; lastSentAt?: Date | null; status?: string;
  }>>();

  const usable = opts.includeTerminal
    ? enrolments
    : enrolments.filter((e) => !TERMINAL.has(String(e.status || "")));

  const blocked = await suppressedAmong(usable.map((e) => e.email), c.projectId);

  const leads: LeadEnrolment[] = usable
    .filter((e) => !blocked.has(String(e.email || "").toLowerCase()))
    .map((e) => ({
      email: e.email,
      firstName: e.firstName || "",
      lastName: e.lastName || "",
      companyName: e.companyName || "",
      customFields: e.customFields,
      step: Number(e.step) || 0,
      lastSentAt: e.lastSentAt ? new Date(e.lastSentAt).toISOString() : null,
      status: String(e.status || "pending"),
    }));

  const sched = c.schedule || {};
  const set = c.settings || {};

  return {
    harvinId: c.id,
    projectId: c.projectId,
    clientName: c.clientName || "",
    name: c.name,
    desiredStatus: localStatusToDesired(c.status || ""),
    sequence: (c.sequenceSteps || [])
      .map((s, i) => ({
        step: Number(s.step) || i + 1,
        delayDays: Number(s.delayDays) || 0,
        subject: String(s.subject || ""),
        body: String(s.body || ""),
      }))
      .filter((s) => s.subject.trim() || s.body.trim())
      .sort((a, b) => a.step - b.step),
    schedule: {
      timezone: sched.timezone || DEFAULT_SCHEDULE.timezone,
      daysOfWeek: Array.isArray(sched.daysOfWeek) && sched.daysOfWeek.length ? sched.daysOfWeek : DEFAULT_SCHEDULE.daysOfWeek,
      startHour: sched.startHour || DEFAULT_SCHEDULE.startHour,
      endHour: sched.endHour || DEFAULT_SCHEDULE.endHour,
      minGapMinutes: Number(sched.minGapMinutes) || DEFAULT_SCHEDULE.minGapMinutes,
      maxNewLeadsPerDay: Number(sched.maxNewLeadsPerDay) || DEFAULT_SCHEDULE.maxNewLeadsPerDay,
      startDate: sched.startDate ? new Date(sched.startDate).toISOString() : null,
    },
    settings: {
      stopOn: (set.stopOn as CampaignSettings["stopOn"]) || DEFAULT_SETTINGS.stopOn,
      trackOpens: set.trackOpens !== false,
      trackClicks: set.trackClicks !== false,
      plainText: !!set.plainText,
      espMatching: !!set.espMatching,
      followUpPercentage: Number(set.followUpPercentage ?? DEFAULT_SETTINGS.followUpPercentage),
      unsubscribeText: String(set.unsubscribeText || ""),
    },
    mailboxes: (c.mailboxes || []).map((m) => String(m).trim().toLowerCase()).filter(Boolean),
    leads,
    suppressed: [...blocked],
  };
}

export function specGaps(spec: CampaignSpec): string[] {
  const gaps: string[] = [];
  if (!spec.sequence.length) gaps.push("no sequence steps stored in Thyleads");
  if (!spec.mailboxes.length) gaps.push("no sender mailboxes recorded — the rebuild would have nothing to send from");
  if (!spec.leads.length) gaps.push("no contactable leads (all terminal or suppressed)");
  if (!spec.name.trim()) gaps.push("campaign has no name");
  const empty = spec.sequence.filter((s) => !s.subject.trim() && !s.body.trim()).length;
  if (empty) gaps.push(`${empty} sequence step(s) have neither subject nor body`);
  return gaps;
}
