import { connectDB } from "@/lib/mongodb";
import Suppression from "@/lib/models/suppression";

export type SuppressionReason =
  | "unsubscribed" | "hard_bounce" | "spam_complaint" | "manual" | "competitor" | "imported";

const norm = (e: string): string => String(e || "").trim().toLowerCase();

function refundBounced(emails: string[]) {
  if (!emails.length) return;
  void import("@/lib/enterprise/reveal")
    .then(async (m) => { for (const value of emails) await m.refundInvalidContact({ kind: "email", value, reason: "hard_bounce" }).catch(() => 0); })
    .catch(() => undefined);
}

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
  if (input.reason === "hard_bounce") refundBounced([email]);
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
  const res = await Suppression.bulkWrite(ops, { ordered: false }).catch(() => null);
  refundBounced(rows.filter((r) => r.reason === "hard_bounce").map((r) => norm(r.email)).filter((e) => e.includes("@")));
  return res ? (res.upsertedCount || 0) + (res.modifiedCount || 0) : 0;
}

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
