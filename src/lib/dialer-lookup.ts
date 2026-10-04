import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import InboxThread from "@/lib/models/inbox-thread";
import DialerContactName from "@/lib/models/dialer-contact-name";
import { numberKey } from "@/lib/dialer-contacts";
import { wrap } from "@/lib/server-cache";
import { listCalls, listNumbers, listUsers, dialerConfigured } from "@/lib/dialer";

export type CallerIdentity = {
  name: string;
  company: string;
  role: string;
  client: string;
  source: "saved" | "team" | "line" | "history" | "meetings" | "inbox";
};

const PHONEBOOK_TTL_MS = 5 * 60_000;

function key(raw: string): string {
  const head = String(raw || "").split(/ext/i)[0];
  const digits = head.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return numberKey(head);
}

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

    const numbers = await listNumbers().catch(() => null);
    if (numbers?.ok) {
      for (const n of numbers.data) {
        const k = key(`${n.country_code || ""}${n.number || ""}`);
        if (!k) continue;
        book[k] = { name: String(n.name || "").trim() || `${n.country_code || ""}${n.number || ""}`, company: "", role: "Our line", client: "", source: "line" };
      }
    }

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

export async function identifyNumber(raw: string): Promise<CallerIdentity | null> {
  const k = key(raw);
  if (!k) return null;
  const book = await phonebook().catch((): Book => ({}));
  return book[k] || null;
}

export async function identifyNumbers(raws: string[]): Promise<Record<string, CallerIdentity>> {
  const book = await phonebook().catch((): Book => ({}));
  const out: Record<string, CallerIdentity> = {};
  for (const raw of raws) {
    const k = key(raw);
    if (k && book[k]) out[raw] = book[k];
  }
  return out;
}
