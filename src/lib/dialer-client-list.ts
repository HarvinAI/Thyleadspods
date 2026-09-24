import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";

export async function clientOptionsFor(scopedClient: string, _actor: string): Promise<string[]> {
  if (scopedClient) return [scopedClient];
  await connectDB();
  const rows = await Project.find({ ...AGENCY_PROJECTS, archived: { $ne: true } })
    .select("clientName")
    .lean<Array<{ clientName?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.clientName || "").trim()).filter(Boolean))).sort();
}
