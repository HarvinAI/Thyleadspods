import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import AutodialSession from "@/lib/models/autodial-session";
import { placeCall, listCalls, parseDialerTs, dialerConfigured, type DialerCall } from "@/lib/dialer";
import { attribute } from "@/lib/dialer-owners";


const TICK_MS = 5_000;
const IN_FLIGHT_TIMEOUT_MS = 10 * 60_000;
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

function callFinished(c: DialerCall): boolean {
  const s = (c.status || "").toLowerCase();
  if (!s) return false;
  return !/progress|ringing|initiat|queue|dialling|dialing/.test(s);
}

async function advance(sessionDoc: Session): Promise<void> {
  const s = sessionDoc;
  const now = Date.now();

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

  if (s.nextDialAt && new Date(s.nextDialAt).getTime() > now) return;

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
  } catch {  }
}

export function startAutodialEngine(): void {
  if (started) return;
  started = true;
  setInterval(() => { void tick(); }, TICK_MS);
  setTimeout(() => { void tick(); }, 8_000);
}
