export function splitTitles(raw: string | null | undefined): string[] {
  return String(raw || "").toLowerCase().split(/[|,]/).map((t) => t.trim()).filter(Boolean);
}

const escRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function titleMatcher(terms: string[]): (title: string) => boolean {
  if (!terms.length) return () => true;
  const rx = new RegExp(`(^|[^a-z0-9])(${terms.map(escRx).join("|")})`, "i");
  return (title) => rx.test(title || "");
}

export function titleSuggestions(titles: Iterable<string>, q: string, limit = 25): Array<{ value: string; count: number }> {
  const needle = q.toLowerCase().trim();
  const hits = titleMatcher(needle ? [needle] : []);
  const counts = new Map<string, number>();
  for (const t of titles) {
    const norm = String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!norm || norm.length > 80 || !hits(norm)) continue;
    counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count, starts: needle && value.startsWith(needle) ? 0 : 1 }))
    .sort((a, b) => b.count - a.count || a.starts - b.starts || a.value.length - b.value.length)
    .slice(0, limit)
    .map(({ value, count }) => ({ value, count }));
}
