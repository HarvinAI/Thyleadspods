import { AsyncLocalStorage } from "node:async_hooks";
import { getRedis } from "@/lib/redis";

const STALE_MARK = new AsyncLocalStorage<{ stale: boolean }>();

export function markStale() {
  const box = STALE_MARK.getStore();
  if (box) box.stale = true;
}

export async function trackStale<T>(run: () => Promise<T>): Promise<{ value: T; stale: boolean }> {
  const box = { stale: false };
  const value = await STALE_MARK.run(box, run);
  return { value, stale: box.stale };
}

const ACTIVE_KEY = "dbwarm:actors";
const NOTE_EVERY_MS = 5 * 60_000;
const ACTIVE_WINDOW_MS = 3 * 60 * 60_000;
const noted = new Map<string, number>();

export function noteActive(actor: string, workspace: string) {
  if (!actor) return;
  const field = `${actor.toLowerCase()}\t${workspace}`;
  const now = Date.now();
  if (now - (noted.get(field) || 0) < NOTE_EVERY_MS) return;
  noted.set(field, now);
  getRedis()?.hset(ACTIVE_KEY, field, String(now)).catch(() => undefined);
}

export async function activeActors(limit = 20): Promise<Array<{ actor: string; workspace: string }>> {
  const now = Date.now();
  const seen = new Map<string, number>(noted);
  const r = getRedis();
  if (r) {
    const all = await r.hgetall(ACTIVE_KEY).catch(() => ({} as Record<string, string>));
    const old: string[] = [];
    for (const [field, at] of Object.entries(all || {})) {
      const t = Number(at) || 0;
      if (now - t > 7 * 24 * 60 * 60_000) old.push(field);
      seen.set(field, Math.max(seen.get(field) || 0, t));
    }
    if (old.length) r.hdel(ACTIVE_KEY, ...old).catch(() => undefined);
  }
  return Array.from(seen.entries())
    .filter(([, t]) => now - t < ACTIVE_WINDOW_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([field]) => { const [actor, workspace = ""] = field.split("\t"); return { actor, workspace }; });
}
