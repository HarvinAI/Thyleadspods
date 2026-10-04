import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { scopeFor } from "@/lib/tenancy";

export async function clientOptionsFor(scopedClient: string, actor: string): Promise<string[]> {
  if (scopedClient) return [scopedClient];
  await connectDB();
  const rows = await Project.find({ ...(await scopeFor(actor)), archived: { $ne: true } })
    .select("clientName")
    .lean<Array<{ clientName?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.clientName || "").trim()).filter(Boolean))).sort();
}
