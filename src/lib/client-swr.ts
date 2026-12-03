const MEM = new Map<string, unknown>();

export function peekJson<T>(url: string): T | undefined {
  return MEM.get(url) as T | undefined;
}

export function rememberJson(url: string, value: unknown): void {
  MEM.delete(url);
  MEM.set(url, value);
  if (MEM.size > 150) { const first = MEM.keys().next().value; if (first !== undefined) MEM.delete(first); }
}

export function forgetJson(prefix: string): void {
  for (const k of Array.from(MEM.keys())) if (k.startsWith(prefix)) MEM.delete(k);
}
