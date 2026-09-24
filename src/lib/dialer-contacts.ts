import { connectDB } from "@/lib/mongodb";
import DialerContactName from "@/lib/models/dialer-contact-name";
import { invalidateCached } from "@/lib/server-cache";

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

export async function renameContact(input: { number: string; name: string; actor: string }): Promise<boolean> {
  const key = numberKey(input.number);
  if (key.length < 8) return false;
  const name = String(input.name || "").trim().slice(0, 120);
  await connectDB();
  if (!name) {
    await DialerContactName.deleteOne({ number: key });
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
