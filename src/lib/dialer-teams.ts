import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Pod from "@/lib/models/pod";

/**
 * Which team a call belongs to.
 *
 * The calling platform has no concept of teams — it knows users, roles and licenses, and
 * nothing that groups them. So the Team column is answered from our own side: the call
 * carries the email of the person who made it, and that person is already one of ours,
 * sitting in a pod.
 *
 * Resolved here rather than stored on the call, because team membership changes and the
 * column should read as "the team this person is on", not "the team they were on when
 * this call happened" — a call log is not the place to freeze an org chart.
 *
 * Anyone we cannot match reads as "—", which is honest: it means the dialer has a user
 * the dashboard does not.
 */
export async function teamsByEmail(emails: string[]): Promise<Record<string, string>> {
  const wanted = Array.from(new Set(emails.map((e) => (e || "").toLowerCase().trim()).filter(Boolean)));
  if (wanted.length === 0) return {};
  await connectDB();

  const [users, pods] = await Promise.all([
    UserModel.find({ email: { $in: wanted } }).select("email name podId").lean<Array<{ email?: string; name?: string; podId?: string }>>(),
    Pod.find({}).select("id name members").lean<Array<{ id: string; name?: string; members?: string[] }>>(),
  ]);

  const podName = new Map(pods.map((p) => [p.id, p.name || ""]));
  // A pod records members by first name, which is how the rest of the product joins them.
  const podByMember = new Map<string, string>();
  for (const p of pods) {
    for (const m of p.members || []) {
      const key = String(m || "").split(" ")[0].toLowerCase();
      if (key && !podByMember.has(key)) podByMember.set(key, p.name || "");
    }
  }

  const out: Record<string, string> = {};
  for (const u of users) {
    const email = (u.email || "").toLowerCase();
    if (!email) continue;
    const byId = u.podId ? podName.get(u.podId) || "" : "";
    const byName = byId || podByMember.get(String(u.name || "").split(" ")[0].toLowerCase()) || "";
    if (byName) out[email] = byName;
  }
  return out;
}
