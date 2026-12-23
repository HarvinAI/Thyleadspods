import { createHash } from "crypto";
import { swr } from "@/lib/server-cache";

const HOLD = 60;
const memory = new Map<string, { at: number; value: unknown }>();

export const hashOf = (v: unknown) => createHash("sha1").update(JSON.stringify(v)).digest("hex");

export async function sharedResult<T>(key: string, freshMs: number, keepMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < freshMs) return hit.value as T;
  const r = await swr(key, { freshMs, snapshotTtlMs: keepMs }, async () => {
    const value = await load();
    memory.delete(key);
    memory.set(key, { at: Date.now(), value });
    if (memory.size > HOLD) memory.delete(memory.keys().next().value as string);
    return value;
  });
  if (!r.stale) {
    memory.delete(key);
    memory.set(key, { at: r.computedAt, value: r.value });
    if (memory.size > HOLD) memory.delete(memory.keys().next().value as string);
  }
  return r.value;
}
