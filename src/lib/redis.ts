import Redis, { Cluster } from "ioredis";

// Shared cache client. Optional: if neither REDIS_CLUSTER_ENDPOINT nor REDIS_URL
// is set, or Redis is unreachable, getRedis() returns null and all callers fall
// back to in-memory / DB. The app must never hang or crash because Redis is
// down — every use is best-effort.
//
// Two connection modes:
//   - REDIS_CLUSTER_ENDPOINT="host:port"  → Memorystore for Redis Cluster
//     (ioredis Cluster client; discovers shards from the endpoint). Scales
//     horizontally as shards are added, so the cache layer grows with traffic.
//   - REDIS_URL="redis://[:pass@]host:port" → single-node Redis (legacy).
// Cluster mode wins when both are set. Flip back to single-node by unsetting
// REDIS_CLUSTER_ENDPOINT — no code change needed.

type Client = Redis | Cluster;

let client: Client | null = null;
let tried = false;
let clustered = false;

export function isCluster(): boolean {
  return clustered;
}

export function getRedis(): Client | null {
  if (tried) return client;
  tried = true;
  const clusterEndpoint = process.env.REDIS_CLUSTER_ENDPOINT;
  const url = process.env.REDIS_URL;
  const useTls = process.env.REDIS_TLS === "1";
  try {
    if (clusterEndpoint) {
      const [host, portStr] = clusterEndpoint.split(":");
      const c = new Cluster(
        [{ host, port: Number(portStr) || 6379 }],
        {
          enableOfflineQueue: false,
          slotsRefreshTimeout: 2000,
          clusterRetryStrategy: (times) => (times > 10 ? null : Math.min(times * 300, 3000)),
          redisOptions: {
            maxRetriesPerRequest: 1,
            connectTimeout: 1500,
            ...(useTls ? { tls: {} } : {}),
          },
        }
      );
      c.on("error", () => { /* swallowed — fall back to memory/DB */ });
      client = c;
      clustered = true;
    } else if (url) {
      const r = new Redis(url, {
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        enableOfflineQueue: false,
        retryStrategy: (times) => (times > 10 ? null : Math.min(times * 300, 3000)),
        ...(useTls ? { tls: {} } : {}),
      });
      r.on("error", () => { /* swallowed — fall back to memory/DB */ });
      client = r;
    } else {
      return null;
    }
  } catch {
    client = null;
  }
  return client;
}

// Delete every key matching a glob pattern. In cluster mode KEYS/SCAN only hit
// one node, so we fan out across every master shard. Best-effort — errors are
// swallowed so cache invalidation never throws into a request path.
export async function deleteByPattern(pattern: string): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    if (clustered) {
      const masters = (r as Cluster).nodes("master");
      await Promise.all(
        masters.map(async (node) => {
          const ks = await node.keys(pattern).catch(() => [] as string[]);
          if (ks.length) await node.del(...ks).catch(() => {});
        })
      );
    } else {
      const ks = await (r as Redis).keys(pattern);
      if (ks.length) await (r as Redis).del(...ks);
    }
  } catch {
    /* ignore */
  }
}
