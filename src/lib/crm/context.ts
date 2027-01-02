import type { CrmClient, Connection, CrmObject, SyncSettings } from "@/lib/crm/types";
import type { FieldMap } from "@/lib/crm/values";

export type SyncError = { object: string; name: string; message: string };
export type Counts = { companiesRead: number; peopleRead: number; dealsRead: number; deletedRead: number; created: number; updated: number; unchanged: number; skipped: number; failed: number; companiesIn: number; peopleIn: number };
export const noCounts = (): Counts => ({ companiesRead: 0, peopleRead: 0, dealsRead: 0, deletedRead: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, companiesIn: 0, peopleIn: 0 });

export type Job = {
  conn: Connection;
  client: CrmClient;
  settings: SyncSettings;
  fields: Partial<Record<CrmObject, FieldMap>>;
  maps: Partial<Record<CrmObject, Record<string, string>>>;
  counts: Counts;
  errors: SyncError[];
  tick(progress?: string): Promise<void>;
};

export const where = (j: Job) => ({ companyId: j.conn.companyId, provider: j.conn.provider });
export const note = (j: Job, object: string, name: string, message: string) => { if (j.errors.length < 200) j.errors.push({ object, name: name.slice(0, 160), message: message.slice(0, 400) }); };
export const crmListId = (companyId: string, provider: string) => `crm_${provider}_${companyId}`;
export const isCrmList = (id: string) => /^crm_(hubspot|salesforce)_/.test(id);
export const syncedBy = (label: string) => `${label} sync`;
