import Redis from "ioredis";

// Shared cache client. Optional: if REDIS_URL is unset or Redis is unreachable,
// getRedis() returns null and all callers fall back to in-memory / DB. The app
// must never hang or crash because Redis is down — every use is best-effort.
let client: Redis | null = null;
let tried = false;

export function getRedis(): Redis | null {
  if (tried) return client;
  tried = true;
  const url = process.env.REDIS_URL;
  if (!url) return null;
  try {
    const r = new Redis(url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 10 ? null : Math.min(times * 300, 3000)),
    });
    r.on("error", () => { /* swallowed — fall back to memory/DB */ });
    client = r;
  } catch {
    client = null;
  }
  return client;
}
