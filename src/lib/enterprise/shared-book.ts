import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { getRedis } from "@/lib/redis";

const zip = promisify(gzip);
const unzip = promisify(gunzip);

const KEEP_S = 26 * 60 * 60;
const LOCK_MS = 120_000;
const MAX_BYTES = 80_000_000;
const PREFIX = "book:v1:";

const slot = (key: string) => `${PREFIX}${createHash("sha1").update(key).digest("hex")}`;
const invKey = (projectId: string) => `${PREFIX}inv:${projectId}`;

function projectsOf(key: string): string[] {
  return (key.split(":")[1] || "").split(",").filter((p) => p && !p.includes("@"));
}

function replacer(this: Record<string, unknown>, k: string, v: unknown): unknown {
  const raw = this[k];
  if (raw instanceof Date) return { __d: raw.getTime() };
  if (v instanceof Map) return { __m: Array.from(v.entries()) };
  if (v instanceof Set) return { __s: Array.from(v.values()) };
  return v;
}

function reviver(_k: string, v: unknown): unknown {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o);
    if (keys.length === 1) {
      if (keys[0] === "__m" && Array.isArray(o.__m)) return new Map(o.__m as Array<[unknown, unknown]>);
      if (keys[0] === "__s" && Array.isArray(o.__s)) return new Set(o.__s as unknown[]);
      if (keys[0] === "__d" && typeof o.__d === "number") return new Date(o.__d);
    }
  }
  return v;
}

export async function readShared<T>(key: string, newerThan = 0): Promise<{ at: number; value: T } | null> {
  const r = getRedis();
  if (!r) return null;
  try {
    const id = slot(key);
    const pids = projectsOf(key);
    const [head, ...invs] = await Promise.all([r.getrangeBuffer(id, 0, 7), ...pids.map((p) => r.get(invKey(p)))]);
    if (!head || head.length < 8) return null;
    const at = Number(head.readBigUInt64BE(0));
    if (at <= newerThan) return null;
    if (invs.some((x) => x && Number(x) > at)) return null;
    const buf = await r.getBuffer(id);
    if (!buf || buf.length < 9 || Number(buf.readBigUInt64BE(0)) !== at) return null;
    const text = (await unzip(buf.subarray(8))).toString("utf8");
    return { at, value: JSON.parse(text, reviver) as T };
  } catch {
    return null;
  }
}

export async function invalidatedAfter(key: string, at: number): Promise<boolean> {
  const r = getRedis();
  const pids = projectsOf(key);
  if (!r || pids.length === 0) return false;
  try {
    const invs = await r.mget(...pids.map(invKey));
    return invs.some((x) => x && Number(x) > at);
  } catch {
    return false;
  }
}

export async function writeShared(key: string, at: number, value: unknown): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    const body = await zip(Buffer.from(JSON.stringify(value, replacer), "utf8"), { level: 3 });
    if (body.length > MAX_BYTES) return;
    const head = Buffer.alloc(8);
    head.writeBigUInt64BE(BigInt(at));
    await r.set(slot(key), Buffer.concat([head, body]), "EX", KEEP_S);
  } catch {
  }
}

export async function lockShared(key: string): Promise<boolean> {
  const r = getRedis();
  if (!r) return true;
  const got = await r.set(`${slot(key)}:lock`, "1", "PX", LOCK_MS, "NX").catch(() => "OK");
  return got === "OK";
}

export async function unlockShared(key: string): Promise<void> {
  await getRedis()?.del(`${slot(key)}:lock`).catch(() => undefined);
}

export async function invalidateShared(projectIds: string[]): Promise<void> {
  const r = getRedis();
  if (!r || projectIds.length === 0) return;
  const now = String(Date.now());
  await Promise.all(projectIds.map((p) => r.set(invKey(p), now, "EX", KEEP_S).catch(() => undefined)));
}
