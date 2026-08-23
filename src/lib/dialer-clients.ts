import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import AutodialSession from "@/lib/models/autodial-session";

/**
 * Which client a call belongs to.
 *
 * The calling platform knows nothing about clients — it has a number and whoever dialled
 * it. The answer is on our side: the number was imported from somewhere, and that
 * somewhere belonged to a client.
 *
 * Two sources, in order of confidence. An autodial session records the client a contact
 * was imported under, which is as direct as it gets. Failing that, Meeting Details is
 * matched on the number itself — the same record that supplied the contact in the first
 * place.
 *
 * Matched on the last ten digits deliberately: the same person appears as 9876543210,
 * +919876543210 and 091-9876543210 across imports, and a client name is not worth missing
 * over a country code.
 */

function tail(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export async function clientsByNumber(numbers: string[]): Promise<Record<string, string>> {
  const tails = Array.from(new Set(numbers.map(tail).filter((t) => t.length >= 8)));
  if (tails.length === 0) return {};
  await connectDB();

  const out: Record<string, string> = {};

  // Meeting Details first, then autodial overwrites it — the more direct answer wins.
  const meetings = await MasterMeeting.find({ contactNumber: { $nin: ["", null] } })
    .select("clientName contactNumber")
    .limit(6000)
    .lean<Array<{ clientName?: string; contactNumber?: string }>>()
    .catch(() => []);
  for (const m of meetings) {
    const t = tail(m.contactNumber || "");
    if (t && tails.includes(t) && m.clientName && !out[t]) out[t] = m.clientName;
  }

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

  return out;
}

/** Look a call's number up in the map returned above. */
export function clientFor(map: Record<string, string>, number: string): string {
  return map[tail(number)] || "";
}
