import { connectDB } from "@/lib/mongodb";
import Suppression from "@/lib/models/suppression";

// The one gate every enrolment passes through, whichever provider is executing.
//
// Enforcing this in Harvin rather than in a provider is the point: the promise not to
// email someone has to outlive the vendor that happened to record it.

export type SuppressionReason =
  | "unsubscribed" | "hard_bounce" | "spam_complaint" | "manual" | "competitor" | "imported";

const norm = (e: string): string => String(e || "").trim().toLowerCase();

/**
 * Suppress an address. Idempotent — re-suppressing updates the reason rather than
 * creating a second row, so a webhook that fires twice cannot corrupt the list.
 */
export async function suppress(input: {
  email: string;
  projectId?: string;
  reason?: SuppressionReason;
  source?: string;
  note?: string;
  harvinId?: string;
  addedBy?: string;
}): Promise<boolean> {
  const email = norm(input.email);
  if (!email || !email.includes("@")) return false;
  await connectDB();
  await Suppression.updateOne(
    { email, projectId: input.projectId || "" },
    {
      $set: {
        reason: input.reason || "manual",
        source: input.source || "manual",
        note: input.note || "",
        harvinId: input.harvinId || "",
        addedBy: input.addedBy || "",
      },
      $setOnInsert: { addedAt: new Date() },
    },
    { upsert: true },
  );
  return true;
}

export async function suppressMany(
  rows: Array<{ email: string; reason?: SuppressionReason }>,
  ctx: { projectId?: string; source?: string; harvinId?: string; addedBy?: string },
): Promise<number> {
  const seen = new Set<string>();
  const ops: Parameters<typeof Suppression.bulkWrite>[0] = [];
  for (const r of rows) {
    const email = norm(r.email);
    if (!email || !email.includes("@") || seen.has(email)) continue;
    seen.add(email);
    ops.push({
      updateOne: {
        filter: { email, projectId: ctx.projectId || "" },
        update: {
          $set: { reason: r.reason || "unsubscribed", source: ctx.source || "import", harvinId: ctx.harvinId || "", addedBy: ctx.addedBy || "" },
          $setOnInsert: { addedAt: new Date() },
        },
        upsert: true,
      },
    });
  }
  if (!ops.length) return 0;
  await connectDB();
  // Unordered so one malformed row cannot abort the rest of the batch.
  const res = await Suppression.bulkWrite(ops, { ordered: false }).catch(() => null);
  return res ? (res.upsertedCount || 0) + (res.modifiedCount || 0) : 0;
}

/**
 * Which of these addresses must not be contacted, checking both the client's own list
 * and the account-wide one.
 */
export async function suppressedAmong(emails: string[], projectId?: string): Promise<Set<string>> {
  const wanted = [...new Set(emails.map(norm).filter(Boolean))];
  if (!wanted.length) return new Set();
  await connectDB();
  const rows = await Suppression.find({
    email: { $in: wanted },
    $or: [{ projectId: "" }, { projectId: projectId || "" }],
  }).select("email").lean<Array<{ email: string }>>();
  return new Set(rows.map((r) => norm(r.email)));
}

/** Split a lead list into what may be contacted and what must not. */
export async function filterSuppressed<T extends { email: string }>(
  leads: T[],
  projectId?: string,
): Promise<{ allowed: T[]; blocked: T[] }> {
  const blockedSet = await suppressedAmong(leads.map((l) => l.email), projectId);
  const allowed: T[] = [];
  const blocked: T[] = [];
  for (const l of leads) (blockedSet.has(norm(l.email)) ? blocked : allowed).push(l);
  return { allowed, blocked };
}

export async function isSuppressed(email: string, projectId?: string): Promise<boolean> {
  return (await suppressedAmong([email], projectId)).size > 0;
}

export async function unsuppress(email: string, projectId?: string): Promise<void> {
  await connectDB();
  await Suppression.deleteOne({ email: norm(email), projectId: projectId || "" });
}

export async function suppressionCounts(projectId?: string): Promise<{ total: number; global: number; scoped: number }> {
  await connectDB();
  const [global, scoped] = await Promise.all([
    Suppression.countDocuments({ projectId: "" }),
    projectId ? Suppression.countDocuments({ projectId }) : Promise.resolve(0),
  ]);
  return { total: global + scoped, global, scoped };
}
