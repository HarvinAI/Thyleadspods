import { connectDB } from "@/lib/mongodb";
import ContactDirectory from "@/lib/models/contact-directory";
import { linkedinKey } from "@/lib/enterprise/reveal-rules";

export async function rememberPhoto(linkedin: string, photoUrl: string) {
  const li = linkedinKey(linkedin);
  if (!li || !photoUrl) return;
  await connectDB();
  await ContactDirectory.updateOne({ key: `li:${li}` }, { $set: { photoUrl }, $setOnInsert: { key: `li:${li}`, linkedinKey: li } }, { upsert: true });
}

export async function photosFor(linkedins: string[]): Promise<Map<string, string>> {
  const keys = Array.from(new Set(linkedins.map(linkedinKey).filter(Boolean)));
  const out = new Map<string, string>();
  if (!keys.length) return out;
  await connectDB();
  for (let i = 0; i < keys.length; i += 1000) {
    const rows = await ContactDirectory.find({ linkedinKey: { $in: keys.slice(i, i + 1000) }, photoUrl: { $nin: ["", null] } }).select("linkedinKey photoUrl").lean<Array<{ linkedinKey: string; photoUrl: string }>>();
    for (const r of rows) out.set(r.linkedinKey, r.photoUrl);
  }
  return out;
}

export const photoOf = (photos: Map<string, string>, linkedin?: string) => photos.get(linkedinKey(linkedin)) || "";
