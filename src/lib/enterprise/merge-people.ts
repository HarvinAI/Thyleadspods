export function mergeSamePeople<T extends { name?: string; title?: string; email?: string }>(list: T[]): T[] {
  const norm = (v?: string) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const out: T[] = [];
  const at = new Map<string, number>();
  for (const l of list) {
    const email = norm(l.email);
    const person = norm(l.name) ? `${norm(l.name)}|${norm(l.title)}` : "";
    const i = (email ? at.get(`e:${email}`) : undefined) ?? (person ? at.get(`p:${person}`) : undefined);
    if (i == null) {
      if (email) at.set(`e:${email}`, out.length);
      if (person) at.set(`p:${person}`, out.length);
      out.push({ ...l });
      continue;
    }
    const cur = out[i] as Record<string, unknown>;
    for (const [k, v] of Object.entries(l as Record<string, unknown>)) if ((cur[k] == null || cur[k] === "") && v != null && v !== "") cur[k] = v;
    if (email) at.set(`e:${email}`, i);
  }
  return out;
}
