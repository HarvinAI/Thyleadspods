import { connectDB } from "@/lib/mongodb";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import { numberKey } from "@/lib/dialer-contacts";

const WINDOW_MS = 60 * 60_000;

export type CallNoteRef = { rating: number; notes: string; memberName: string; memberEmail: string; client: string };

export async function notesForCalls(
  calls: Array<{ call_id?: string | null; id?: number; candidate_number?: string | null; call_start_time?: string | null }>,
  parseTs: (iso: string | null | undefined) => Date | null,
): Promise<Record<string, CallNoteRef>> {
  if (calls.length === 0) return {};
  const keys = Array.from(new Set(calls.map((c) => numberKey(c.candidate_number || "")).filter((k) => k.length >= 8)));
  if (keys.length === 0) return {};

  await connectDB();
  const rows = await DialerCallFeedback.find({ number: { $in: keys } })
    .sort({ at: -1 })
    .limit(2000)
    .lean<Array<{ number: string; memberEmail: string; memberName?: string; rating?: number; notes?: string; client?: string; at?: Date }>>()
    .catch(() => []);
  if (rows.length === 0) return {};

  const byNumber = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byNumber.get(r.number) || [];
    list.push(r);
    byNumber.set(r.number, list);
  }

  const out: Record<string, CallNoteRef> = {};
  const taken = new Set<string>();
  for (const c of calls) {
    const id = String(c.call_id || c.id || "");
    if (!id) continue;
    const list = byNumber.get(numberKey(c.candidate_number || ""));
    if (!list?.length) continue;
    const started = parseTs(c.call_start_time)?.getTime() || 0;
    if (!started) continue;

    let best: { gap: number; row: (typeof rows)[number]; key: string } | null = null;
    for (const r of list) {
      const at = r.at ? new Date(r.at).getTime() : 0;
      const key = `${r.number}|${at}|${r.memberEmail}`;
      if (taken.has(key)) continue;
      const gap = at - started;
      if (gap < -60_000 || gap > WINDOW_MS) continue;
      if (!best || Math.abs(gap) < Math.abs(best.gap)) best = { gap, row: r, key };
    }
    if (!best) continue;
    taken.add(best.key);
    out[id] = {
      rating: best.row.rating || 0,
      notes: best.row.notes || "",
      memberName: best.row.memberName || best.row.memberEmail.split("@")[0],
      memberEmail: best.row.memberEmail,
      client: best.row.client || "",
    };
  }
  return out;
}
