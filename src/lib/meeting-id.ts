import { connectDB } from "@/lib/mongodb";
import Counter from "@/lib/models/counter";
import { meetingIdPrefix } from "@/lib/client-data";

const COUNTER_KEY = "meeting-demo";

export async function nextDemoNumber(): Promise<number> {
  await connectDB();
  const res = await Counter.findOneAndUpdate(
    { key: COUNTER_KEY },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean<{ seq: number }>();
  return res?.seq ?? 1;
}

export async function nextMeetingId(clientName?: string | null): Promise<string> {
  const prefix = meetingIdPrefix(clientName);
  const n = await nextDemoNumber();
  return `${prefix}-D${n}`;
}

export async function resetDemoCounter(value: number): Promise<void> {
  await connectDB();
  await Counter.findOneAndUpdate(
    { key: COUNTER_KEY },
    { $set: { seq: value } },
    { upsert: true, setDefaultsOnInsert: true },
  );
}

export function isNewFormatMeetingId(id: string): boolean {
  return /-D\d+$/.test(id.trim());
}
