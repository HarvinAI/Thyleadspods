import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { AGENCY_PROJECTS } from "@/lib/agency-scope";

/**
 * The clients a call can be assigned to.
 *
 * The projects on the dashboard — not every clientName ever written on a meeting record.
 * That list had grown to seventy, most of it history and near-duplicates ("Awign",
 * "Awign Audit", "Awign-Audit", "BlueDove", "Bluedove"), which made the picker useless for
 * the one job it has.
 */
export async function clientOptionsFor(scopedClient: string): Promise<string[]> {
  // A client login has exactly one answer, and it is not a choice.
  if (scopedClient) return [scopedClient];
  await connectDB();
  const rows = await Project.find(AGENCY_PROJECTS)
    .select("clientName")
    .lean<Array<{ clientName?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.clientName || "").trim()).filter(Boolean))).sort();
}
