// Harvin's own vocabulary for campaign execution. Nothing in here mentions a vendor:
// providers are interchangeable execution infrastructure, Harvin owns the meaning.

export type Channel = "email" | "linkedin";

export type ProviderId = "smartlead" | "instantly" | "harvin-native" | "heyreach";

/** What the operator asked for. Harvin's truth. */
export type DesiredStatus = "draft" | "running" | "paused" | "stopped" | "completed";

/** What the provider last told us it is actually doing. */
export type ProviderStatus = "unknown" | "draft" | "running" | "paused" | "stopped" | "completed";

/** Whether desired and actual agree. */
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
  /** Raw provider payload, kept verbatim for the audit trail. */
  raw?: unknown;
  error?: string;
  /** True when retrying cannot help (bad request, not found, forbidden). */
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

/** A sender as the provider knows it. `email` is the identity that survives a swap. */
export type ProviderMailbox = {
  externalId: string;
  email: string;
  name?: string;
  /** False when the provider says this sender cannot currently send. */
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
