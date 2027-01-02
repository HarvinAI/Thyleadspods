export type Provider = "hubspot" | "salesforce";
export type CrmObject = "company" | "contact" | "lead" | "deal";

export const PROVIDERS: Provider[] = ["hubspot", "salesforce"];
export const PROVIDER_LABEL: Record<Provider, string> = { hubspot: "HubSpot", salesforce: "Salesforce" };
export const isProvider = (v: unknown): v is Provider => v === "hubspot" || v === "salesforce";

export type CrmField = { name: string; label: string; type: string; writable: boolean; options?: Array<{ label: string; value: string }>; maxLength?: number };
export type Values = Record<string, string>;
export type Patch = Record<string, string | number | boolean>;

export type CrmRow = {
  id: string;
  fields: Record<string, unknown>;
  parentIds: string[];
  deleted?: boolean;
  mergedInto?: string;
  mergedFrom?: string[];
  customer?: boolean;
  open?: boolean;
  won?: boolean;
  modifiedAt?: string;
};

export type Page = { rows: CrmRow[]; next: string | null };
export type WriteRow = { ref: string; id?: string; patch: Patch };
export type WriteResult = { ref: string; id?: string; error?: string; gone?: boolean };

export type SyncSettings = {
  pull: boolean;
  push: boolean;
  createNew: boolean;
  overwrite: boolean;
  peopleNeedEmail: boolean;
  peopleAs: "contact" | "lead";
  excludeCustomers: boolean;
  excludeExisting: boolean;
  allLists: boolean;
};

export const DEFAULT_SETTINGS: SyncSettings = {
  pull: true, push: true, createNew: true, overwrite: false, peopleNeedEmail: true, peopleAs: "contact",
  excludeCustomers: true, excludeExisting: false, allLists: false,
};

export type Mapping = Partial<Record<"company" | "contact" | "lead", Record<string, string>>>;
export type ListSync = { id: string; people: boolean; companies: boolean; by: string; at: string; since: string | null; once?: boolean; full?: string };

export type Connection = {
  _id: unknown;
  companyId: string;
  provider: Provider;
  status: "active" | "paused" | "reconnect";
  accountId: string;
  accountName: string;
  accountUrl: string;
  apiBase: string;
  loginHost: string;
  apiVersion: string;
  scopes: string[];
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date | null;
  connectedBy: string;
  connectedAt: Date | null;
  settings: Partial<SyncSettings>;
  mapping: Mapping;
  lists: ListSync[];
  cursors: Record<string, { since?: string; until?: string; page?: string } | undefined>;
  listId: string;
  listRemoved: boolean;
  statusDirty: boolean;
  resetLists?: boolean;
  resetAll?: boolean;
  fullCheckAt: Date | null;
  nextSyncAt: Date | null;
  leaseUntil: Date | null;
  lastSyncAt: Date | null;
  lastError: string;
  failures: number;
  progress: string;
  totals: Record<string, number>;
};

export const settingsOf = (c: { settings?: Partial<SyncSettings> | null }): SyncSettings => ({ ...DEFAULT_SETTINGS, ...(c.settings || {}) });

export type CrmErrorKind = "auth" | "limit" | "temporary" | "unknown_result" | "request";
export class CrmError extends Error {
  constructor(public kind: CrmErrorKind, message: string, public status = 0, public body: unknown = null, public retryAt: Date | null = null) { super(message); }
}

export type CrmClient = {
  provider: Provider;
  describe(object: CrmObject): Promise<CrmField[]>;
  pull(object: CrmObject, fields: string[], window: { since: string; until: string }, page: string | null): Promise<Page>;
  deletedSince(object: CrmObject, since: string, page: string | null): Promise<Page>;
  read(object: CrmObject, ids: string[], fields: string[]): Promise<Map<string, Record<string, unknown>>>;
  findByDomain(domains: string[]): Promise<Map<string, string>>;
  findByEmail(object: CrmObject, emails: string[]): Promise<Map<string, string>>;
  create(object: CrmObject, rows: WriteRow[]): Promise<WriteResult[]>;
  update(object: CrmObject, rows: WriteRow[]): Promise<WriteResult[]>;
  linkPeople(pairs: Array<{ personId: string; companyId: string }>): Promise<void>;
  ensureField?(object: CrmObject, key: string): Promise<string>;
};
