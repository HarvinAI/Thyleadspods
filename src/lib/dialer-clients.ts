import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import AutodialSession from "@/lib/models/autodial-session";
import DialerCallOwner from "@/lib/models/dialer-call-owner";

function tail(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export async function clientsByNumber(numbers: string[]): Promise<Record<string, string>> {
  const tails = Array.from(new Set(numbers.map(tail).filter((t) => t.length >= 8)));
  if (tails.length === 0) return {};
  await connectDB();

  const out: Record<string, string> = {};

  const meetings = await MasterMeeting.find({ contactNumber: { $nin: ["", null] } })
    .select("clientName contactNumber")
    .limit(6000)
    .lean<Array<{ clientName?: string; contactNumber?: string }>>()
    .catch(() => []);
  for (const m of meetings) {
    const t = tail(m.contactNumber || "");
    if (t && tails.includes(t) && m.clientName && !out[t]) out[t] = m.clientName;
  }

  const manual = await DialerCallOwner.find({ number: { $in: tails }, client: { $nin: ["", null] } })
    .select("number client")
    .lean<Array<{ number?: string; client?: string }>>()
    .catch(() => []);

  const sessions = await AutodialSession.find({ "contacts.client": { $nin: ["", null] } })
    .select("contacts.number contacts.client")
    .limit(500)
    .lean<Array<{ contacts?: Array<{ number?: string; client?: string }> }>>()
    .catch(() => []);
  for (const s of sessions) {
    for (const c of s.contacts || []) {
      const t = tail(c.number || "");
      if (t && tails.includes(t) && c.client) out[t] = c.client;
    }
  }

  for (const m of manual) {
    const t = tail(m.number || "");
    if (t && m.client) out[t] = m.client;
  }

  return out;
}

export function clientFor(map: Record<string, string>, number: string): string {
  return map[tail(number)] || "";
}

export async function manualClientsByCallId(callIds: string[]): Promise<Record<string, string>> {
  const ids = Array.from(new Set(callIds.filter(Boolean)));
  if (ids.length === 0) return {};
  await connectDB();
  const rows = await DialerCallOwner.find({ callId: { $in: ids }, client: { $nin: ["", null] } })
    .select("callId client")
    .lean<Array<{ callId?: string; client?: string }>>()
    .catch(() => []);
  const out: Record<string, string> = {};
  for (const r of rows) if (r.callId && r.client) out[r.callId] = r.client;
  return out;
}
