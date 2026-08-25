import { connectDB } from "@/lib/mongodb";
import DialerContactName from "@/lib/models/dialer-contact-name";
import { invalidateCached } from "@/lib/server-cache";

/**
 * Names people have given to the numbers in the call log.
 *
 * A correction here outranks whatever the platform reported: the platform's name is
 * whatever was typed when the call was placed, and the whole point of the pencil is that
 * it was wrong or missing.
 */

/** Last ten digits — the same person however their number happened to be written. */
export function numberKey(raw: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export async function namesByNumber(numbers: string[]): Promise<Record<string, string>> {
  const keys = Array.from(new Set(numbers.map(numberKey).filter((k) => k.length >= 8)));
  if (keys.length === 0) return {};
  await connectDB();
  const rows = await DialerContactName.find({ number: { $in: keys } })
    .select("number name")
    .lean<Array<{ number: string; name?: string }>>()
    .catch(() => []);
  const out: Record<string, string> = {};
  for (const r of rows) if (r.name) out[r.number] = r.name;
  return out;
}

/** Name a number, or clear the name and fall back to whatever the platform reported. */
export async function renameContact(input: { number: string; name: string; actor: string }): Promise<boolean> {
  const key = numberKey(input.number);
  if (key.length < 8) return false;
  const name = String(input.name || "").trim().slice(0, 120);
  await connectDB();
  if (!name) {
    await DialerContactName.deleteOne({ number: key });
    // The caller-ID phonebook is held for minutes at a time; renaming somebody and then
    // watching their old name come up on the next call would look like the rename failed.
    invalidateCached("dialer-phonebook");
    return true;
  }
  await DialerContactName.updateOne(
    { number: key },
    { $set: { number: key, name, setBy: (input.actor || "").toLowerCase().trim() } },
    { upsert: true },
  );
  invalidateCached("dialer-phonebook");
  return true;
}
