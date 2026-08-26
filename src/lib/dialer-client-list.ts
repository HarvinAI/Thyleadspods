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
// The actor is taken for signature parity with the stage branch, which scopes
// projects per-tenant; here every agency project is in scope.
export async function clientOptionsFor(scopedClient: string, _actor: string): Promise<string[]> {
  // A client login has exactly one answer, and it is not a choice.
  if (scopedClient) return [scopedClient];
  await connectDB();
  // Archived clients are not current work — offering one is offering a mistake.
  const rows = await Project.find({ ...AGENCY_PROJECTS, archived: { $ne: true } })
    .select("clientName")
    .lean<Array<{ clientName?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.clientName || "").trim()).filter(Boolean))).sort();
}
