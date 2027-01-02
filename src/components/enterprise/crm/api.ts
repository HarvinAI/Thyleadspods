import type { Provider, SyncSettings } from "@/lib/crm/types";

export type SyncRun = { id: string; status: "running" | "done" | "partial" | "error"; startedAt: string | null; endedAt: string | null; counts: Record<string, number>; errors: Array<{ object: string; name: string; message: string }>; errorCount: number; message: string };
export type CrmConn = {
  provider: Provider; label: string; status: "active" | "paused" | "reconnect"; accountName: string; syncing: boolean;
  lists: Array<{ id: string; companies: boolean; people: boolean; once: boolean; name?: string }>;
  accountUrl?: string; connectedBy?: string; connectedAt?: string | null; settings?: SyncSettings; progress?: string; lastSyncAt?: string | null; nextSyncAt?: string | null;
  lastError?: string; totals?: Record<string, number>; withoutWebsite?: number; listId?: string; runs?: SyncRun[];
};
export type CrmStatus = { admin: boolean; unlocked: boolean; email: string; included: boolean; available: Array<{ provider: Provider; label: string; ready: boolean }>; connections: CrmConn[] };
export type FieldObject = { object: "company" | "contact" | "lead"; map: Record<string, string>; locked: string[]; keys: Array<{ key: string; label: string; oneWay: boolean }>; fields: Array<{ name: string; label: string; type: string }> };

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string; locked: boolean };

async function read<T>(req: Promise<Response>, fail: string): Promise<Reply<T>> {
  const r = await req.catch(() => null);
  const j = r ? ((await r.json().catch(() => ({}))) as T & { error?: string; locked?: boolean }) : null;
  if (!r || !r.ok || !j) return { ok: false, error: j?.error || fail, locked: !!j?.locked };
  return { ok: true, data: j };
}

export const crmStatus = (actor: string) => read<CrmStatus>(fetch(`/api/crm?actor=${encodeURIComponent(actor)}`, { cache: "no-store" }), "Couldn't load your CRM connections. Try again.");
export const crmFields = (actor: string, provider: Provider) => read<{ objects: FieldObject[]; canCreate: boolean }>(fetch(`/api/crm?actor=${encodeURIComponent(actor)}&view=fields&provider=${provider}`, { cache: "no-store" }), "Couldn't read the CRM's fields. Try again.");
export const crmPost = <T extends object = { message?: string }>(actor: string, body: Record<string, unknown>) => read<T>(fetch("/api/crm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actor, ...body }) }), "Something went wrong. Try again.");
