import type {
  CampaignStatusReport, LeadInput, ProviderId, ProviderResult, SequenceStepInput,
  ProviderMailbox, ScheduleInput, SettingsInput,
} from "./types";

// The contract every execution provider implements. Application code calls the engine,
// the engine calls this — so swapping Smartlead for Instantly or a native sender is a
// registry change, not a rewrite. Adding a provider must not touch product code.
export interface EmailExecutionProvider {
  readonly id: ProviderId;
  /** Cheap liveness probe for the control centre. */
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

  /**
   * Apply the sending window and per-campaign options. These used to be set by calling
   * vendor endpoints directly from route handlers, which meant a campaign could only
   * ever be rebuilt on the vendor that already held them.
   */
  setSchedule(externalId: string, schedule: ScheduleInput): Promise<ProviderResult>;
  applySettings(externalId: string, settings: SettingsInput): Promise<ProviderResult>;

  /**
   * Senders the provider has connected, keyed by email address. This is what lets the
   * engine attach mailboxes by address — the portable identity — instead of by an account
   * id that means nothing on any other provider.
   */
  listMailboxes(): Promise<ProviderResult<ProviderMailbox[]>>;

  /** Verification read — the engine uses this to confirm an action actually landed. */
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

/**
 * Resolve a provider. `DEFAULT_EMAIL_PROVIDER` lets an environment switch execution
 * infrastructure without a deploy of product code.
 */
export function getEmailProvider(id?: ProviderId): EmailExecutionProvider {
  const wanted = (id || (process.env.DEFAULT_EMAIL_PROVIDER as ProviderId) || "smartlead");
  const p = registry.get(wanted);
  if (!p) throw new Error(`No email execution provider registered for "${wanted}"`);
  return p;
}

export function hasEmailProvider(id: ProviderId): boolean {
  return registry.has(id);
}
