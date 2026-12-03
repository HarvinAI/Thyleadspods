import { getRedis } from "@/lib/redis";

const LAST_RUN = new Map<string, number>();
const RUNNING = new Set<string>();

export function staleAfter(lastRunMs: number | null | undefined, ttlMs: number): boolean {
  if (!lastRunMs) return true;
  return Date.now() - lastRunMs > ttlMs;
}

export function lastRunAt(key: string): number | null {
  return LAST_RUN.get(key) ?? null;
}

export function isRunning(key: string): boolean {
  return RUNNING.has(key);
}

export async function runOnceAwait(key: string, ttlMs: number, task: () => Promise<unknown>): Promise<boolean> {
  if (RUNNING.has(key)) return false;
  if (!staleAfter(LAST_RUN.get(key), ttlMs)) return false;

  RUNNING.add(key);
  try {
    await task();
    LAST_RUN.set(key, Date.now());
    return true;
  } finally {
    RUNNING.delete(key);
  }
}

export function runOnce(key: string, ttlMs: number, task: () => Promise<unknown>): boolean {
  if (RUNNING.has(key)) return false;
  if (!staleAfter(LAST_RUN.get(key), ttlMs)) return false;

  RUNNING.add(key);
  void (async () => {
    try {
      await task();
      LAST_RUN.set(key, Date.now());
    } catch {
    } finally {
      RUNNING.delete(key);
    }
  })();
  return true;
}

export function runOnceShared(key: string, ttlMs: number, task: () => Promise<unknown>): boolean {
  if (RUNNING.has(key) || !staleAfter(LAST_RUN.get(key), ttlMs)) return false;
  const r = getRedis();
  if (!r) return runOnce(key, ttlMs, task);
  RUNNING.add(key);
  void (async () => {
    try {
      const got = await r.set(`once:${key}`, "1", "PX", ttlMs, "NX").catch(() => "OK");
      LAST_RUN.set(key, Date.now());
      if (got !== "OK") return;
      await task();
    } catch {
    } finally {
      RUNNING.delete(key);
    }
  })();
  return true;
}
