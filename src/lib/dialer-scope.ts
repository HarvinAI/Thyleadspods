import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { canWriteFor, hasTabAccess } from "@/lib/admin-tabs";

/**
 * Who may see which calls.
 *
 * The Dialer is one calling account shared across every client, so a call log with no
 * scope is a list of one client's contacts visible to another. That is the failure mode
 * this file exists to prevent, and it is why scope is resolved on the server from the
 * caller's identity rather than taken from a query parameter.
 *
 * Two shapes of answer:
 *   { scope: "all" }        — our own staff, who work across clients
 *   { scope: "client", ... } — a client login, pinned to its own project
 *
 * A client asking for somebody else's data does not get an empty list, it gets refused —
 * an empty list invites a second attempt, a refusal does not.
 */

export type DialerScope =
  | { ok: true; scope: "all"; client: string }
  | { ok: true; scope: "client"; client: string; projectId: string }
  | { ok: false; status: number; error: string };

export async function resolveDialerScope(actor: string, requestedClient = ""): Promise<DialerScope> {
  const email = (actor || "").toLowerCase().trim();
  if (!email) return { ok: false, status: 401, error: "Sign in to see calls." };

  await connectDB();
  const u = await UserModel.findOne({ email })
    .select("role projectId accessTabs clientAccess")
    .lean<{ role?: string; projectId?: string; accessTabs?: string[] | null; clientAccess?: Record<string, string> } | null>();
  if (!u) return { ok: false, status: 403, error: "Unknown account." };

  // ── A client sees exactly one client: their own.
  if (u.role === "client") {
    const projectId = (u.projectId || "").trim();
    if (!projectId) return { ok: false, status: 403, error: "This login has no client attached." };
    const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();
    const name = (project?.clientName || "").trim();
    if (!name) return { ok: false, status: 403, error: "This client has no name on record." };
    // Asking for a different client is a refusal, not a filter.
    if (requestedClient && requestedClient.toLowerCase() !== name.toLowerCase()) {
      return { ok: false, status: 403, error: "That is not your client." };
    }
    return { ok: true, scope: "client", client: name, projectId };
  }

  // ── Our own staff. The Dialer tab is grantable, so a member without it is refused here
  //    too — otherwise the API would be a way around a permission the UI enforces.
  const role = u.role || "";
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return { ok: false, status: 403, error: "No access to calling." };
  }
  if (!hasTabAccess(role, u.accessTabs, "dialer")) {
    return { ok: false, status: 403, error: "No access to calling." };
  }

  // Staff may narrow to one client; a pod member only to a client they can reach.
  if (requestedClient) {
    const project = await Project.findOne({ clientName: requestedClient }).select("id").lean<{ id?: string } | null>();
    if (project?.id && role === "pod" && !canWriteFor(role, u.clientAccess, project.id)) {
      // Read is the point here, and canWriteFor is the only per-client grant we keep, so
      // it stands in for "may reach this client at all".
      return { ok: false, status: 403, error: "No access to that client." };
    }
    return { ok: true, scope: "all", client: requestedClient };
  }

  return { ok: true, scope: "all", client: "" };
}
