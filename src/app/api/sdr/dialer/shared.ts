import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import DialerCallFeedback from "@/lib/models/dialer-call-feedback";
import { sdrIdentity, type SdrIdentity } from "@/lib/sdr-scope";
import { isDemoEnterpriseActor } from "@/lib/demo-linkedin";
import { listCalls, parseDialerTs, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { ownersForCalls } from "@/lib/dialer-owners";
import { identifyNumbers } from "@/lib/dialer-lookup";
import { namesByNumber, numberKey } from "@/lib/dialer-contacts";
import { wrap } from "@/lib/server-cache";
import type { SdrCallRow } from "@/lib/sdr-demo-dialer";

export type SdrSeat = { seat: string; borrowed: boolean; canCall: boolean; number: string };

export type SdrContext = { me: SdrIdentity; seat: SdrSeat; demo: boolean };

export async function sdrDialerContext(actor: string): Promise<SdrContext | NextResponse> {
  const me = await sdrIdentity(actor);
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const demo = await isDemoEnterpriseActor(me.email).catch(() => false);
  await connectDB();
  const grant = await DialerSeatGrant.findOne({ memberEmail: me.email })
    .select("seatEmail canCall number")
    .lean<{ seatEmail?: string; canCall?: boolean; number?: string } | null>()
    .catch(() => null);
  const granted = (grant?.seatEmail || "").toLowerCase().trim();
  const borrowed = !!granted && granted !== me.email;
  return {
    me,
    demo,
    seat: {
      seat: granted || me.email,
      borrowed,
      canCall: !me.viaImpersonation && (!borrowed || !!grant?.canCall),
      number: granted ? grant?.number || "" : "",
    },
  };
}

export type FeedbackRow = {
  _id: unknown;
  number: string;
  callId?: string;
  contactName?: string;
  client?: string;
  memberEmail: string;
  notes?: string;
  outcome?: string;
  reason?: string;
  nextStep?: string;
  nextStepAt?: Date | null;
  callNotes?: string;
  at?: Date;
};

export async function feedbackFor(email: string, since: Date): Promise<FeedbackRow[]> {
  await connectDB();
  return DialerCallFeedback.collection
    .find({ memberEmail: email, at: { $gte: since } })
    .sort({ at: -1 })
    .limit(5000)
    .toArray()
    .then((rows) => rows as unknown as FeedbackRow[])
    .catch(() => []);
}

function answered(c: DialerCall): boolean {
  if (String(c.recording_url || "").trim()) return true;
  return /^answer/i.test(c.status || "") || (Number(c.call_duration) || 0) > 0;
}

const MAX_PAGES = 20;

export async function seatCalls(ctx: SdrContext, from: Date, to: Date): Promise<{ ok: true; calls: SdrCallRow[]; truncated: boolean } | { ok: false; error: string; status: number }> {
  if (!dialerConfigured()) return { ok: true, calls: [], truncated: false };
  const fromDay = from.toISOString().slice(0, 10);
  const toDay = to.toISOString().slice(0, 10);
  const key = `sdr-dialer:calls:${ctx.seat.seat}:${fromDay}:${toDay}`;
  const snap = await wrap(key, 30_000, async () => {
    const out: DialerCall[] = [];
    let truncated = false;
    for (let p = 1; p <= MAX_PAGES; p++) {
      const r = await listCalls({ page: p, pageSize: 100, userEmail: ctx.seat.seat, from: `${fromDay}T00:00:00`, to: `${toDay}T23:59:59` });
      if (!r.ok) {
        if (p === 1) return { ok: false as const, error: r.error, status: r.status };
        truncated = true;
        break;
      }
      out.push(...r.data.results);
      if (!r.data.next) break;
      if (p === MAX_PAGES) truncated = true;
    }
    return { ok: true as const, calls: out, truncated };
  });
  if (!snap.ok) return snap;

  let calls = snap.calls;
  const pinned = (ctx.seat.number || "").replace(/\D/g, "").slice(-10);
  if (pinned) calls = calls.filter((c) => String(c.virtual_number || "").replace(/\D/g, "").slice(-10) === pinned);
  if (ctx.seat.borrowed) {
    const owners = await ownersForCalls(calls).catch((): Record<string, { email: string }> => ({}));
    calls = calls.filter((c) => (owners[String(c.call_id || c.id || "")]?.email || "").toLowerCase() === ctx.me.email);
  }

  const numbers = calls.map((c) => c.candidate_number || "");
  const [named, identities, feedback] = await Promise.all([
    namesByNumber(numbers).catch((): Record<string, string> => ({})),
    identifyNumbers(numbers).catch((): Record<string, { name: string; company: string; role: string }> => ({})),
    feedbackFor(ctx.me.email, new Date(from.getTime() - 86_400_000)),
  ]);

  const byCallId = new Map<string, FeedbackRow>();
  const byNumber = new Map<string, FeedbackRow[]>();
  for (const f of feedback) {
    if (f.callId) byCallId.set(String(f.callId), f);
    const k = numberKey(f.number || "");
    if (!k) continue;
    const list = byNumber.get(k) || [];
    list.push(f);
    byNumber.set(k, list);
  }

  const rows: SdrCallRow[] = calls.map((c) => {
    const id = String(c.call_id || c.id || "");
    const start = parseDialerTs(c.call_start_time);
    const k = numberKey(c.candidate_number || "");
    let fb = byCallId.get(id);
    if (!fb && start) {
      const t = start.getTime();
      fb = (byNumber.get(k) || []).find((f) => {
        const at = f.at ? new Date(f.at).getTime() : 0;
        return at >= t - 5 * 60_000 && at <= t + 3 * 3600_000;
      });
    }
    const who = identities[c.candidate_number || ""];
    const isAnswered = answered(c);
    return {
      id: id || String(c.id),
      callId: id,
      name: named[k] || c.candidate_name || who?.name || fb?.contactName || "",
      number: c.candidate_number || "",
      company: who?.company || "",
      title: who?.role || "",
      at: start ? start.toISOString() : null,
      durationSec: Math.round((Number(c.call_duration) || 0) * 60),
      answered: isAnswered,
      outcome: fb?.outcome || (isAnswered ? "Connected" : "No Answer"),
      reason: fb?.reason || "",
      recording: String(c.recording_url || ""),
      direction: /^in/i.test(c.call_type || "") ? "in" : "out",
      notes: fb?.callNotes || fb?.notes || "",
    };
  });
  rows.sort((a, b) => Date.parse(b.at || "") - Date.parse(a.at || ""));
  return { ok: true, calls: rows, truncated: snap.truncated };
}

export function istDayStart(offsetDays = 0): Date {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 5.5 * 3600_000);
  return new Date(day.getTime() + offsetDays * 86_400_000);
}
