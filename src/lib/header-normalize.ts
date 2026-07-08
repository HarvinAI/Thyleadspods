export function canonicalHeaderKey(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "col";
}

export function headerMatchesCanonically(a: string, b: string): boolean {
  return canonicalHeaderKey(a) === canonicalHeaderKey(b);
}

export function resolveHeaderCanonically(target: string, headers: string[]): string {
  if (!target) return "";
  const exact = headers.find((h) => h === target);
  if (exact) return exact;
  const canon = canonicalHeaderKey(target);
  return headers.find((h) => canonicalHeaderKey(h) === canon) || "";
}

export function collapseColumns<T extends { key: string; label?: string; system?: boolean }>(
  columns: T[],
): { columns: T[]; remap: Map<string, string> } {
  const winnerByCanon = new Map<string, T>();
  const remap = new Map<string, string>();
  const out: T[] = [];
  for (const c of columns) {
    const canon = c.system ? `sys:${c.key}` : canonicalHeaderKey(c.label || c.key);
    const winner = winnerByCanon.get(canon);
    if (!winner) {
      winnerByCanon.set(canon, c);
      out.push(c);
    } else if (c.key !== winner.key) {
      remap.set(c.key, winner.key);
    }
  }
  return { columns: out, remap };
}

export function foldRowExtras(rows: Array<{ extras: Record<string, string> }>, remap: Map<string, string>): void {
  if (remap.size === 0) return;
  for (const r of rows) {
    const ex = r.extras;
    if (!ex) continue;
    for (const [dup, win] of remap) {
      if (ex[dup] === undefined) continue;
      if (!ex[win]) ex[win] = ex[dup];
      delete ex[dup];
    }
  }
}
