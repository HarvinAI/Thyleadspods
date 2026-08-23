import { connectDB } from "@/lib/mongodb";
import DialerCallOwner from "@/lib/models/dialer-call-owner";
import UserModel from "@/lib/models/user";

/**
 * Who made each call, resolved for a page of the call log.
 *
 * Matched by the platform's call id where we have it, and otherwise by number within a
 * window around the call — an attribution is written the instant somebody presses dial,
 * which is a little before the platform's own record of the call exists.
 */

const WINDOW_MS = 15 * 60_000;

function tail(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export type OwnerRef = { email: string; name: string; manual: boolean };

export async function ownersForCalls(
  calls: Array<{ call_id?: string | null; id?: number; candidate_number?: string | null; call_start_time?: string | null }>,
): Promise<Record<string, OwnerRef>> {
  if (calls.length === 0) return {};
  await connectDB();

  const ids = calls.map((c) => String(c.call_id || c.id || "")).filter(Boolean);
  const tails = Array.from(new Set(calls.map((c) => tail(c.candidate_number || "")).filter((t) => t.length >= 8)));

  const rows = await DialerCallOwner.find({
    $or: [{ callId: { $in: ids } }, { number: { $in: tails } }],
  })
    .sort({ at: -1 })
    .limit(2000)
    .lean<Array<{ callId?: string; number?: string; at?: Date; memberEmail?: string; memberName?: string; manual?: boolean }>>()
    .catch(() => []);

  const byId = new Map<string, OwnerRef>();
  const byNumber = new Map<string, Array<{ at: number; ref: OwnerRef }>>();
  for (const r of rows) {
    const ref: OwnerRef = { email: r.memberEmail || "", name: r.memberName || "", manual: !!r.manual };
    if (r.callId) byId.set(r.callId, ref);
    const t = r.number || "";
    if (t) {
      const list = byNumber.get(t) || [];
      list.push({ at: r.at ? new Date(r.at).getTime() : 0, ref });
      byNumber.set(t, list);
    }
  }

  const out: Record<string, OwnerRef> = {};
  for (const c of calls) {
    const key = String(c.call_id || c.id || "");
    if (!key) continue;
    const direct = byId.get(key);
    if (direct) { out[key] = direct; continue; }

    const list = byNumber.get(tail(c.candidate_number || ""));
    if (!list?.length) continue;
    const started = c.call_start_time
      ? new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(c.call_start_time) ? c.call_start_time : `${c.call_start_time.replace(" ", "T")}Z`).getTime()
      : 0;
    if (!started) continue;
    // Nearest attribution inside the window; a dial three hours ago is a different call.
    let best: { gap: number; ref: OwnerRef } | null = null;
    for (const item of list) {
      const gap = Math.abs(item.at - started);
      if (gap <= WINDOW_MS && (!best || gap < best.gap)) best = { gap, ref: item.ref };
    }
    if (best) out[key] = best.ref;
  }
  return out;
}

/** Record who is placing a call, at the moment they place it. */
export async function attribute(input: { number: string; actor: string; callId?: string }): Promise<void> {
  const email = (input.actor || "").toLowerCase().trim();
  const number = tail(input.number);
  if (!email || !number) return;
  await connectDB();
  const u = await UserModel.findOne({ email }).select("name email").lean<{ name?: string; email?: string } | null>();
  await DialerCallOwner.create({
    callId: input.callId || "",
    number,
    at: new Date(),
    memberEmail: email,
    memberName: u?.name || email.split("@")[0],
    manual: false,
  }).catch(() => undefined);
}
