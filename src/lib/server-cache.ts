type Entry = { value: unknown; expiresAt: number };

const STORE = new Map<string, Entry>();
const INFLIGHT = new Map<string, Promise<unknown>>();

export function getCached<T>(key: string): T | undefined {
  const hit = STORE.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt < Date.now()) {
    STORE.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  STORE.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateCached(prefix: string): void {
  for (const key of STORE.keys()) {
    if (key.startsWith(prefix)) STORE.delete(key);
  }
}

export async function wrap<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const cached = getCached<T>(key);
  if (cached !== undefined) return cached;

  const existing = INFLIGHT.get(key);
  if (existing) return existing as Promise<T>;

  const p = (async () => {
    try {
      const value = await loader();
      setCached(key, value, ttlMs);
      return value;
    } finally {
      INFLIGHT.delete(key);
    }
  })();

  INFLIGHT.set(key, p);
  return p;
}
