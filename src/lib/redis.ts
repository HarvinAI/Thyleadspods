import Redis, { Cluster } from "ioredis";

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
      c.on("error", () => {  });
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
      r.on("error", () => {  });
      client = r;
    } else {
      return null;
    }
  } catch {
    client = null;
  }
  return client;
}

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
  }
}
