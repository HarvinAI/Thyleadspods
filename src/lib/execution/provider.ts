import type {
  CampaignStatusReport, LeadInput, ProviderId, ProviderResult, SequenceStepInput,
  ProviderMailbox, ScheduleInput, SettingsInput,
} from "./types";

export interface EmailExecutionProvider {
  readonly id: ProviderId;
  health(): Promise<ProviderResult<{ latencyMs: number }>>;

  createCampaign(input: { name: string; clientId?: number }): Promise<ProviderResult<{ externalId: string }>>;
  updateCampaign(externalId: string, input: { name?: string }): Promise<ProviderResult>;

  startCampaign(externalId: string): Promise<ProviderResult>;
  pauseCampaign(externalId: string): Promise<ProviderResult>;
  stopCampaign(externalId: string): Promise<ProviderResult>;

  addLeads(externalId: string, leads: LeadInput[]): Promise<ProviderResult<{ accepted: number }>>;
  removeLead(externalId: string, providerLeadId: string): Promise<ProviderResult>;

  connectMailbox(externalId: string, providerMailboxIds: string[]): Promise<ProviderResult>;
  disconnectMailbox(externalId: string, providerMailboxIds: string[]): Promise<ProviderResult>;

  pushSequence(externalId: string, steps: SequenceStepInput[]): Promise<ProviderResult>;

  setSchedule(externalId: string, schedule: ScheduleInput): Promise<ProviderResult>;
  applySettings(externalId: string, settings: SettingsInput): Promise<ProviderResult>;

  listMailboxes(): Promise<ProviderResult<ProviderMailbox[]>>;

  getCampaignStatus(externalId: string): Promise<ProviderResult<CampaignStatusReport>>;
  getCampaignStats(externalId: string): Promise<ProviderResult<Record<string, unknown>>>;
}

const registry = new Map<ProviderId, EmailExecutionProvider>();

export function registerEmailProvider(p: EmailExecutionProvider): void {
  registry.set(p.id, p);
}

export function listEmailProviders(): ProviderId[] {
  return [...registry.keys()];
}

export function getEmailProvider(id?: ProviderId): EmailExecutionProvider {
  const wanted = (id || (process.env.DEFAULT_EMAIL_PROVIDER as ProviderId) || "smartlead");
  const p = registry.get(wanted);
  if (!p) throw new Error(`No email execution provider registered for "${wanted}"`);
  return p;
}

export function hasEmailProvider(id: ProviderId): boolean {
  return registry.has(id);
}
