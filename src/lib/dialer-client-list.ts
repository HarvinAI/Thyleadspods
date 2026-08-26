import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import { scopeFor } from "@/lib/tenancy";

/**
 * The clients a call can be assigned to.
 *
 * The projects this person can actually see — not every clientName ever written on a
 * meeting record. That list had grown to seventy, most of it history and near-duplicates
 * ("Awign", "Awign Audit", "Awign-Audit", "BlueDove", "Bluedove"), which made the picker
 * useless for the one job it has.
 */
export async function clientOptionsFor(scopedClient: string, actor: string): Promise<string[]> {
  // A client login has exactly one answer, and it is not a choice.
  if (scopedClient) return [scopedClient];
  await connectDB();
  // Archived clients are not current work — offering one is offering a mistake.
  const rows = await Project.find({ ...(await scopeFor(actor)), archived: { $ne: true } })
    .select("clientName")
    .lean<Array<{ clientName?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.clientName || "").trim()).filter(Boolean))).sort();
}
