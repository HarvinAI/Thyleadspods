import v8 from "node:v8";

type Trimmable = { name: string; map: Map<unknown, unknown>; keep: number };

const MAPS: Trimmable[] = [];
const TIGHT = Number(process.env.MEM_GUARD_RATIO || 0.6);
let lastCheck = 0;
let lastTight = false;

export function guardMap<K, V>(name: string, map: Map<K, V>, keep = 1): Map<K, V> {
  MAPS.push({ name, map: map as Map<unknown, unknown>, keep });
  return map;
}

export function heapRatio(): number {
  const s = v8.getHeapStatistics();
  return s.heap_size_limit ? s.used_heap_size / s.heap_size_limit : 0;
}

function tight(): boolean {
  const now = Date.now();
  if (now - lastCheck < 250) return lastTight;
  lastCheck = now;
  lastTight = heapRatio() > TIGHT;
  return lastTight;
}

export function capMap<K, V>(map: Map<K, V>, max: number): void {
  while (map.size > max) {
    const first = map.keys().next();
    if (first.done) break;
    map.delete(first.value);
  }
}

export function relieve(): void {
  if (!tight()) return;
  let dropped = 0;
  for (let round = 0; round < 64; round++) {
    let any = false;
    for (const t of MAPS) {
      if (t.map.size <= t.keep) continue;
      const first = t.map.keys().next();
      if (first.done) continue;
      t.map.delete(first.value);
      dropped++;
      any = true;
    }
    if (!any) break;
    if (round % 4 === 3) { lastCheck = 0; if (!tight()) break; }
  }
  if (dropped) console.warn(`[mem-guard] heap ${(heapRatio() * 100).toFixed(0)}% of limit; dropped ${dropped} cached entries`);
}
