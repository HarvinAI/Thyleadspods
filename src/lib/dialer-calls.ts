import { listCalls, type DialerCall } from "@/lib/dialer";
import { ownAccountStatus, ownAccountMembers, RECONNECT_MESSAGE } from "@/lib/dialer-oauth";

export type WideCalls =
  | { ok: true; results: DialerCall[]; count: number; truncated: boolean }
  | { ok: false; error: string; status: number };

async function pages(opts: { userEmail?: string; token?: string; number?: string; from?: string; to?: string }, maxPages: number): Promise<WideCalls> {
  const results: DialerCall[] = [];
  let count = 0;
  let truncated = false;
  for (let p = 1; p <= maxPages; p++) {
    const r = await listCalls({ ...opts, page: p, pageSize: 100 });
    if (!r.ok) {
      if (p === 1) return { ok: false, error: r.error, status: r.status };
      truncated = true;
      break;
    }
    if (p === 1) count = r.data.count || 0;
    results.push(...r.data.results);
    if (!r.data.next) break;
    if (p === maxPages) truncated = true;
  }
  return { ok: true, results, count, truncated };
}

function callKey(c: DialerCall): string {
  return `${c.call_id || c.id || ""}|${c.call_start_time || ""}|${c.candidate_number || ""}`;
}

export async function callsAcrossAccounts(opts: { seat?: string; number?: string; from?: string; to?: string; maxPages?: number }): Promise<WideCalls> {
  const maxPages = opts.maxPages || 20;
  const filter = { number: opts.number || undefined, from: opts.from || undefined, to: opts.to || undefined };
  const seat = (opts.seat || "").toLowerCase().trim();
  if (seat) {
    const own = await ownAccountStatus(seat).catch(() => ({ own: false, token: "" }));
    if (own.own && !own.token) return { ok: false, error: RECONNECT_MESSAGE, status: 409 };
    return pages(own.token ? { ...filter, token: own.token } : { ...filter, userEmail: seat }, maxPages);
  }
  const [main, members] = await Promise.all([pages(filter, maxPages), ownAccountMembers().catch(() => [])]);
  if (!main.ok) return main;
  const extra = await Promise.all(members.map((m) => pages({ ...filter, token: m.token }, maxPages)));
  const seen = new Set(main.results.map(callKey));
  const results = [...main.results];
  let count = main.count;
  let truncated = main.truncated;
  for (const r of extra) {
    if (!r.ok) continue;
    count += r.count;
    truncated = truncated || r.truncated;
    for (const c of r.results) {
      const k = callKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      results.push(c);
    }
  }
  return { ok: true, results, count, truncated };
}
