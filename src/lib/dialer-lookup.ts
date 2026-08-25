import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import InboxThread from "@/lib/models/inbox-thread";
import DialerContactName from "@/lib/models/dialer-contact-name";
import { numberKey } from "@/lib/dialer-contacts";
import { wrap } from "@/lib/server-cache";
import { listCalls, listNumbers, listUsers, dialerConfigured } from "@/lib/dialer";

/**
 * Who is on the other end of a number.
 *
 * A ringing phone showing eleven digits tells you nothing you can act on, and by the time
 * you have looked the number up the call has gone to voicemail. So the answer has to be
 * ready before the phone rings, which is why the whole phonebook is built once and held
 * rather than queried per call.
 *
 * It is small enough to justify that: only Meeting Details carries phone numbers at all
 * (874 of 2,338 rows), and imported leads have none — checked across every client.
 */

export type CallerIdentity = {
  name: string;
  company: string;
  role: string;
  client: string;
  /** Where the name came from, so the UI can say how confident it is. */
  source: "saved" | "team" | "line" | "history" | "meetings" | "inbox";
};

/** Numbers arrive with country codes, separators and extensions; the last ten digits are
 *  the only part that reliably identifies the same person across all of them. */
const PHONEBOOK_TTL_MS = 5 * 60_000;

// Extensions and switchboard notes ("91-731-2720143 Ext. No. 111") live in these fields
// too, so anything absurdly long is a note rather than a number.
function key(raw: string): string {
  const head = String(raw || "").split(/ext/i)[0];
  const digits = head.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return numberKey(head);
}

/**
 * Some meeting records have the person and the job title in each other's fields — the
 * same one-sided correction the import uses. Applied for display only; the stored records
 * still need mending at the source.
 */
const TITLE_WORDS = /\b(chief|head|director|vp|vice president|president|manager|lead|specialist|officer|founder|owner|ceo|cto|cfo|cmo|coo|cdo|cio|avp|svp|gm|dgm|agm|analyst|engineer|executive|partner|principal|associate|consultant|architect|procurement|finance|operations)\b/i;

function unswap(name: string, role: string): { name: string; role: string } {
  const nameIsTitle = TITLE_WORDS.test(name);
  const roleIsTitle = TITLE_WORDS.test(role);
  return nameIsTitle && !roleIsTitle && role.trim() ? { name: role, role: name } : { name, role };
}

type Book = Record<string, CallerIdentity>;

async function buildPhonebook(): Promise<Book> {
  await connectDB();
  const book: Book = {};

  // Weakest first, so a better source simply overwrites it.
  const threads = await InboxThread.find({ leadPhone: { $nin: ["", null] } })
    .select("leadPhone leadFirstName leadLastName leadCompany leadTitle")
    .lean<Array<{ leadPhone?: string; leadFirstName?: string; leadLastName?: string; leadCompany?: string; leadTitle?: string }>>()
    .catch(() => []);
  for (const t of threads) {
    const k = key(t.leadPhone || "");
    if (!k) continue;
    const name = `${t.leadFirstName || ""} ${t.leadLastName || ""}`.trim();
    if (!name) continue;
    book[k] = { name, company: t.leadCompany || "", role: t.leadTitle || "", client: "", source: "inbox" };
  }

  const meetings = await MasterMeeting.find({ contactNumber: { $nin: ["", null] } })
    .select("contactNumber contactName contactTitle companyName clientName")
    .lean<Array<{ contactNumber?: string; contactName?: string; contactTitle?: string; companyName?: string; clientName?: string }>>()
    .catch(() => []);
  for (const m of meetings) {
    const k = key(m.contactNumber || "");
    if (!k) continue;
    const fixed = unswap(m.contactName || "", m.contactTitle || "");
    if (!fixed.name.trim()) continue;
    book[k] = {
      name: fixed.name.trim(),
      company: m.companyName || "",
      role: fixed.role.trim(),
      client: m.clientName || "",
      source: "meetings",
    };
  }

  // Numbers we have called before, under the name they were called as.
  //
  // The single most useful source for an INCOMING call: whoever is ringing back is
  // usually somebody we rang first, and that call carried their name. Three pages is a
  // deliberate ceiling — this runs behind a five-minute cache, but it still runs while
  // somebody may be waiting on a ringing phone.
  if (dialerConfigured()) {
    for (let page = 1; page <= 3; page++) {
      const res = await listCalls({ page, pageSize: 100 }).catch(() => null);
      if (!res?.ok) break;
      for (const c of res.data.results) {
        const k = key(c.candidate_number || "");
        const name = String(c.candidate_name || "").trim();
        if (!k || !name || book[k]) continue;
        book[k] = { name, company: "", role: "", client: "", source: "history" };
      }
      if (!res.data.next) break;
    }

    // Our own lines, by the label they carry on the platform.
    const numbers = await listNumbers().catch(() => null);
    if (numbers?.ok) {
      for (const n of numbers.data) {
        const k = key(`${n.country_code || ""}${n.number || ""}`);
        if (!k) continue;
        book[k] = { name: String(n.name || "").trim() || `${n.country_code || ""}${n.number || ""}`, company: "", role: "Our line", client: "", source: "line" };
      }
    }

    // Colleagues, by the phone their seat is registered against. A call to or from one of
    // these is a teammate, and showing their own number back at them is the case that
    // made this obviously wrong.
    const users = await listUsers().catch(() => null);
    if (users?.ok) {
      for (const u of users.data) {
        const k = key(u.phone || "");
        if (!k) continue;
        const name = `${u.first_name || ""} ${u.last_name || ""}`.trim() || (u.email || "").split("@")[0];
        book[k] = { name, company: "", role: "Teammate", client: "", source: "team" };
      }
    }
  }

  // A name somebody typed against the number beats anything inferred from a record.
  const saved = await DialerContactName.find({ name: { $ne: "" } })
    .select("number name")
    .lean<Array<{ number: string; name?: string }>>()
    .catch(() => []);
  for (const s of saved) {
    if (!s.number || !s.name) continue;
    const prev = book[s.number];
    book[s.number] = {
      name: s.name,
      company: prev?.company || "",
      role: prev?.role || "",
      client: prev?.client || "",
      source: "saved",
    };
  }

  return book;
}

export async function phonebook(): Promise<Book> {
  return wrap("dialer-phonebook", PHONEBOOK_TTL_MS, buildPhonebook);
}

/** One number. Returns null rather than a blank record when nobody is known. */
export async function identifyNumber(raw: string): Promise<CallerIdentity | null> {
  const k = key(raw);
  if (!k) return null;
  const book = await phonebook().catch((): Book => ({}));
  return book[k] || null;
}

/** Several at once, for a list that would otherwise make one request per row. */
export async function identifyNumbers(raws: string[]): Promise<Record<string, CallerIdentity>> {
  const book = await phonebook().catch((): Book => ({}));
  const out: Record<string, CallerIdentity> = {};
  for (const raw of raws) {
    const k = key(raw);
    if (k && book[k]) out[raw] = book[k];
  }
  return out;
}
