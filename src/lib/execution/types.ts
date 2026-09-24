
export type Channel = "email" | "linkedin";

export type ProviderId = "smartlead" | "instantly" | "harvin-native" | "heyreach";

export type DesiredStatus = "draft" | "running" | "paused" | "stopped" | "completed";

export type ProviderStatus = "unknown" | "draft" | "running" | "paused" | "stopped" | "completed";

export type SyncStatus = "synced" | "pending" | "failed" | "drifted";

export type EntityKind = "campaign" | "lead" | "mailbox" | "sequence" | "message";

export type OperationName =
  | "createCampaign" | "updateCampaign"
  | "startCampaign" | "pauseCampaign" | "stopCampaign"
  | "addLeads" | "removeLead"
  | "connectMailbox" | "disconnectMailbox"
  | "pushSequence" | "setSchedule" | "applySettings"
  | "getCampaignStatus" | "getCampaignStats" | "getReplies" | "getBounces";

export type ProviderResult<T = unknown> = {
  ok: boolean;
  data?: T;
  raw?: unknown;
  error?: string;
  permanent?: boolean;
};

export type CampaignStatusReport = {
  status: ProviderStatus;
  raw?: unknown;
};

export type LeadInput = {
  email: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  customFields?: Record<string, string>;
};

export type SequenceStepInput = {
  step: number;
  delayDays: number;
  subject: string;
  body: string;
};

export type ProviderMailbox = {
  externalId: string;
  email: string;
  name?: string;
  healthy: boolean;
  dailyLimit?: number;
  issue?: string;
};

export type ScheduleInput = {
  timezone: string;
  daysOfWeek: number[];
  startHour: string;
  endHour: string;
  minGapMinutes: number;
  maxNewLeadsPerDay: number;
  startDate: string | null;
};

export type SettingsInput = {
  stopOn: "reply" | "click" | "open";
  trackOpens: boolean;
  trackClicks: boolean;
  plainText: boolean;
  espMatching: boolean;
  followUpPercentage: number;
  unsubscribeText: string;
};
