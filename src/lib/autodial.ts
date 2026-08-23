import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import AutodialSession from "@/lib/models/autodial-session";
import { placeCall, listCalls, parseDialerTs, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { attribute } from "@/lib/dialer-owners";

/**
 * The autodial engine.
 *
 * The calling platform deliberately does not ship one: it exposes "place a call" and a
 * call log, and documents that the dial loop belongs to whoever is driving it. So this is
 * that loop — take the next contact, place the call, wait for it to finish, pause for the
 * configured gap, repeat.
 *
 * Two decisions worth keeping:
 *
 * It runs on the worker, never on a web request. A dial loop is long-lived by definition,
 * and a request that owns one would hold a connection open for the length of a calling
 * session. Same rule the campaign sync follows.
 *
 * It learns that a call ended by reading the call log, not by webhook. A webhook would be
 * faster, but it needs a public endpoint, a subscription and a shared secret to be trusted
 * — and if any of that lapses the loop stops dead with calls half-placed. Polling a log we
 * already read is slower by a few seconds and cannot get stuck, which for something that
 * dials real people is the better trade.
 */

const TICK_MS = 5_000;
/** A call that never reports an end — abandoned rather than blocking the session forever. */
const IN_FLIGHT_TIMEOUT_MS = 10 * 60_000;
/** How many sessions may be advancing at once, so one tick cannot fan out unbounded. */
const MAX_SESSIONS_PER_TICK = 3;

let started = false;

export function newSessionId(): string {
  return `ad_${crypto.randomUUID().slice(0, 12)}`;
}

type Contact = {
  name: string; number: string; status: string; callId: string; callStatus: string;
  durationMinutes: number; dialledAt: Date | null; error: string;
};
type Session = {
  sessionId: string; userEmail: string; createdBy?: string; virtualNumber?: string; contacts: Contact[];
  gapSeconds: number; status: string; cursor: number; inFlightIndex: number;
  inFlightSince?: Date | null; nextDialAt?: Date | null;
};

/**
 * Find the call that was just placed to this number.
 *
 * There is no id handed back at dial time that the log can be queried by, so the call is
 * identified the only way available: the most recent call to that number, placed after we
 * asked for it. The dialledAt floor is what stops a previous call to the same person
 * being mistaken for this one.
 */
async function findCall(number: string, since: Date): Promise<DialerCall | null> {
  const res = await listCalls({ number, pageSize: 5 });
  if (!res.ok) return null;
  const floor = since.getTime() - 60_000;
  const matches = res.data.results.filter((c) => {
    const t = parseDialerTs(c.call_start_time)?.getTime() || 0;
    return t >= floor;
  });
  return matches[0] || null;
}

/** A call log row is only final once the platform has stopped calling it in-progress. */
function callFinished(c: DialerCall): boolean {
  const s = (c.status || "").toLowerCase();
  if (!s) return false;
  return !/progress|ringing|initiat|queue|dialling|dialing/.test(s);
}

async function advance(sessionDoc: Session): Promise<void> {
  const s = sessionDoc;
  const now = Date.now();

  // ── A call is out: has it landed?
  if (s.inFlightIndex >= 0) {
    const idx = s.inFlightIndex;
    const contact = s.contacts[idx];
    const since = s.inFlightSince ? new Date(s.inFlightSince) : new Date(now);
    const found = contact ? await findCall(contact.number, since) : null;

    if (found && callFinished(found)) {
      await AutodialSession.updateOne({ sessionId: s.sessionId }, {
        $set: {
          [`contacts.${idx}.status`]: "done",
          [`contacts.${idx}.callId`]: found.call_id || String(found.id || ""),
          [`contacts.${idx}.callStatus`]: found.status || "",
          [`contacts.${idx}.durationMinutes`]: Number(found.call_duration) || 0,
          inFlightIndex: -1,
          inFlightSince: null,
          nextDialAt: new Date(now + Math.max(0, s.gapSeconds) * 1000),
        },
      });
      return;
    }

    // Nothing came back in ten minutes. Rather than hold the whole session on one
    // unresolved call, mark it and move on — the log is still there to look at.
    if (now - since.getTime() > IN_FLIGHT_TIMEOUT_MS) {
      await AutodialSession.updateOne({ sessionId: s.sessionId }, {
        $set: {
          [`contacts.${idx}.status`]: "failed",
          [`contacts.${idx}.error`]: "No result reported for this call",
          inFlightIndex: -1,
          inFlightSince: null,
          nextDialAt: new Date(now + Math.max(0, s.gapSeconds) * 1000),
        },
      });
    }
    return;
  }

  // ── Between calls: is the gap up?
  if (s.nextDialAt && new Date(s.nextDialAt).getTime() > now) return;

  // ── Everyone dialled?
  if (s.cursor >= s.contacts.length) {
    await AutodialSession.updateOne({ sessionId: s.sessionId }, {
      $set: { status: "completed", finishedAt: new Date(), nextDialAt: null },
    });
    return;
  }

  const idx = s.cursor;
  const contact = s.contacts[idx];
  if (!contact?.number) {
    await AutodialSession.updateOne({ sessionId: s.sessionId }, {
      $set: { [`contacts.${idx}.status`]: "skipped", cursor: idx + 1 },
    });
    return;
  }

  // Claim the contact BEFORE dialling. If the place-call succeeds and the process dies
  // before we record it, the worst case is one call marked unresolved — far better than
  // a tick overlap ringing the same person twice.
  const claimed = await AutodialSession.updateOne(
    { sessionId: s.sessionId, inFlightIndex: -1, cursor: idx, status: "running" },
    { $set: { inFlightIndex: idx, inFlightSince: new Date(), cursor: idx + 1, [`contacts.${idx}.status`]: "dialling", [`contacts.${idx}.dialledAt`]: new Date() } },
  );
  if (!claimed.modifiedCount) return;

  const res = await placeCall({
    userEmail: s.userEmail,
    number: contact.number,
    virtualNumber: s.virtualNumber || undefined,
    name: contact.name || undefined,
  });

  // Credit the person who set the session running, not the shared calling seat.
  if (s.createdBy) void attribute({ number: contact.number, actor: s.createdBy });

  if (!res.ok) {
    await AutodialSession.updateOne({ sessionId: s.sessionId }, {
      $set: {
        [`contacts.${idx}.status`]: "failed",
        [`contacts.${idx}.error`]: res.error,
        inFlightIndex: -1,
        inFlightSince: null,
        lastError: res.error,
        nextDialAt: new Date(Date.now() + Math.max(0, s.gapSeconds) * 1000),
      },
    });
  }
}

async function tick(): Promise<void> {
  if (!dialerConfigured()) return;
  try {
    await connectDB();
    const sessions = await AutodialSession.find({ status: "running" })
      .sort({ updatedAt: 1 })
      .limit(MAX_SESSIONS_PER_TICK)
      .lean<Session[]>();
    for (const s of sessions) {
      await advance(s).catch(async (e) => {
        await AutodialSession.updateOne({ sessionId: s.sessionId }, {
          $set: { lastError: e instanceof Error ? e.message : "Autodial error" },
        }).catch(() => undefined);
      });
    }
  } catch { /* a bad tick must never take the worker down */ }
}

export function startAutodialEngine(): void {
  if (started) return;
  started = true;
  setInterval(() => { void tick(); }, TICK_MS);
  setTimeout(() => { void tick(); }, 8_000);
}
