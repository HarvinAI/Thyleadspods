import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { canWriteFor, hasTabAccess } from "@/lib/admin-tabs";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import DialerViewGrant from "@/lib/models/dialer-view-grant";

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
  | { ok: true; scope: "all"; client: string; seatEmail?: string; seatCanCall?: boolean; numberId?: string; number?: string; viewingMember?: string }
  | { ok: true; scope: "seat"; client: string; seatEmail: string; seatCanCall: boolean; numberId: string; number: string; viewingMember?: string }
  | { ok: true; scope: "client"; client: string; projectId: string; numberId?: string; number?: string }
  | { ok: false; status: number; error: string };

/**
 * Roles that see the whole account rather than their own seat.
 *
 * A member has a calling seat and a number; what they should see is their own calling,
 * the way they see their own inbox. Everyone else's calls are not theirs to read just
 * because the account is shared.
 */
const ACCOUNT_WIDE = ["superadmin", "admin"];

/**
 * The colleagues this person has been allowed to look at.
 *
 * Read-only, additive, and set by an admin — see DialerViewGrant.
 */
export async function viewableMembers(actor: string): Promise<string[]> {
  const email = (actor || "").toLowerCase().trim();
  if (!email) return [];
  await connectDB();
  const rows = await DialerViewGrant.find({ viewerEmail: email })
    .select("subjectEmail")
    .lean<Array<{ subjectEmail?: string }>>()
    .catch(() => []);
  return Array.from(new Set(rows.map((r) => (r.subjectEmail || "").toLowerCase()).filter(Boolean)));
}

/**
 * @param viewAs a colleague to look at instead of oneself. Honoured only if an admin has
 *   allowed it (or the caller is an admin, who can see everyone anyway), and always
 *   read-only — the returned scope reports it cannot call.
 */
export async function resolveDialerScope(actor: string, requestedClient = "", viewAs = ""): Promise<DialerScope> {
  const email = (actor || "").toLowerCase().trim();
  if (!email) return { ok: false, status: 401, error: "Sign in to see calls." };

  // Looking at somebody else resolves THEIR scope, then strips the ability to act on it.
  // Working it out any other way would mean teaching every route a second set of rules.
  const subject = (viewAs || "").toLowerCase().trim();
  if (subject && subject !== email) {
    await connectDB();
    const me = await UserModel.findOne({ email }).select("role").lean<{ role?: string } | null>();
    const isAdmin = ["superadmin", "admin"].includes(me?.role || "");
    const allowed = isAdmin || (await viewableMembers(email)).includes(subject);
    if (!allowed) return { ok: false, status: 403, error: "You have not been given access to that person's calls." };

    const theirs = await resolveDialerScope(subject, requestedClient);
    if (!theirs.ok) return theirs;
    if (theirs.scope === "client") return theirs;
    return { ...theirs, seatCanCall: false, viewingMember: subject } as DialerScope;
  }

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

  // A member is pinned to their own seat: the calls they made, and the numbers assigned
  // to them. Narrowing to a client on top of that is still allowed — it is a filter
  // within what they can already see, not a way out of it.
  if (!ACCOUNT_WIDE.includes(role)) {
    if (requestedClient) {
      const project = await Project.findOne({ clientName: requestedClient }).select("id").lean<{ id?: string } | null>();
      if (project?.id && !canWriteFor(role, u.clientAccess, project.id)) {
        return { ok: false, status: 403, error: "No access to that client." };
      }
    }
    // A member normally looks at their own seat. A grant points them at somebody else's —
    // there are three calling seats and many more members, so without one a member with
    // no seat of their own sees nothing, which is correct and useless.
    const grant = await DialerSeatGrant.findOne({ memberEmail: email })
      .select("seatEmail canCall numberId number")
      .lean<{ seatEmail?: string; canCall?: boolean; numberId?: string; number?: string } | null>()
      .catch(() => null);
    const granted = (grant?.seatEmail || "").toLowerCase().trim();
    const seatEmail = granted || email;
    // Being pinned to a line of your OWN seat is not the same as being lent somebody
    // else's. Only the latter needs calling rights granted: treating the former as a loan
    // would take away the calling of anyone who happens to be pinned to their own line.
    const borrowed = !!granted && granted !== email;
    const seatCanCall = !borrowed || !!grant?.canCall;
    // Pinned to one line of the seat when the grant names one — everything downstream
    // narrows to it, so two people sharing a line see that line and nothing else.
    return {
      ok: true, scope: "seat", client: requestedClient, seatEmail, seatCanCall,
      numberId: granted ? (grant?.numberId || "") : "",
      number: granted ? (grant?.number || "") : "",
    };
  }

  // An admin can be put on a line too.
  //
  // It changes what they CALL FROM, never what they see — seeing everything is the whole
  // point of being an admin. Without this an admin who works a shared line with somebody
  // would dial out on the seat's default number while their colleague dialled out on the
  // shared one, and the far end would see two different callers for one team.
  const adminGrant = await DialerSeatGrant.findOne({ memberEmail: email })
    .select("numberId number")
    .lean<{ numberId?: string; number?: string } | null>()
    .catch(() => null);

  return {
    ok: true,
    scope: "all",
    client: requestedClient,
    numberId: adminGrant?.numberId || "",
    number: adminGrant?.number || "",
  };
}
