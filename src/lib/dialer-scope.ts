import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { canWriteFor, hasTabAccess } from "@/lib/admin-tabs";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import DialerViewGrant from "@/lib/models/dialer-view-grant";
import { activeImpersonation } from "@/lib/tenancy";

export type DialerScope =
  | { ok: true; scope: "all"; client: string; seatEmail?: string; seatCanCall?: boolean; numberId?: string; number?: string; viewingMember?: string }
  | { ok: true; scope: "seat"; client: string; seatEmail: string; seatCanCall: boolean; numberId: string; number: string; viewingMember?: string }
  | { ok: true; scope: "client"; client: string; projectId: string; numberId?: string; number?: string }
  | { ok: false; status: number; error: string };

const ACCOUNT_WIDE = ["superadmin", "admin"];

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

export async function resolveDialerScope(actor: string, requestedClient = "", viewAs = ""): Promise<DialerScope> {
  const email = (actor || "").toLowerCase().trim();
  if (!email) return { ok: false, status: 401, error: "Sign in to see calls." };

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
    .select("role projectId accessTabs clientAccess accountType companyId")
    .lean<{ role?: string; projectId?: string; accessTabs?: string[] | null; clientAccess?: Record<string, string>; accountType?: string; companyId?: string } | null>();
  if (!u) return { ok: false, status: 403, error: "Unknown account." };

  if (u.accountType !== "enterprise") {
    const acting = await activeImpersonation(email).catch(() => null);
    if (acting) {
      let as = (acting.as || "").toLowerCase();
      if (!as && acting.role === "ent_admin") {
        const head = await UserModel.findOne({ companyId: acting.companyId, accountType: "enterprise", entRole: "ent_admin" }).select("email").lean<{ email?: string } | null>();
        as = (head?.email || "").toLowerCase();
      }
      if (!as || as === email) return { ok: false, status: 403, error: "Calling isn't connected for this workspace yet." };
      const theirs = await resolveDialerScope(as, requestedClient);
      if (!theirs.ok || theirs.scope === "client") return theirs;
      return { ...theirs, seatCanCall: false, viewingMember: as } as DialerScope;
    }
  }

  if (u.role === "client") {
    const projectId = (u.projectId || "").trim();
    if (!projectId) return { ok: false, status: 403, error: "This login has no client attached." };
    const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();
    const name = (project?.clientName || "").trim();
    if (!name) return { ok: false, status: 403, error: "This client has no name on record." };
    if (requestedClient && requestedClient.toLowerCase() !== name.toLowerCase()) {
      return { ok: false, status: 403, error: "That is not your client." };
    }
    return { ok: true, scope: "client", client: name, projectId };
  }

  const role = u.role || "";
  if (!["superadmin", "admin", "pod"].includes(role)) {
    return { ok: false, status: 403, error: "No access to calling." };
  }
  if (!hasTabAccess(role, u.accessTabs, "dialer")) {
    return { ok: false, status: 403, error: "No access to calling." };
  }

  if (!ACCOUNT_WIDE.includes(role)) {
    if (requestedClient) {
      const project = await Project.findOne({ clientName: requestedClient }).select("id").lean<{ id?: string } | null>();
      if (project?.id && !canWriteFor(role, u.clientAccess, project.id)) {
        return { ok: false, status: 403, error: "No access to that client." };
      }
    }
    const grant = await DialerSeatGrant.findOne({ memberEmail: email })
      .select("seatEmail canCall numberId number")
      .lean<{ seatEmail?: string; canCall?: boolean; numberId?: string; number?: string } | null>()
      .catch(() => null);
    const granted = (grant?.seatEmail || "").toLowerCase().trim();
    const seatEmail = granted || email;
    const borrowed = !!granted && granted !== email;
    const seatCanCall = !borrowed || !!grant?.canCall;
    return {
      ok: true, scope: "seat", client: requestedClient, seatEmail, seatCanCall,
      numberId: granted ? (grant?.numberId || "") : "",
      number: granted ? (grant?.number || "") : "",
    };
  }

  if (u.accountType === "enterprise") {
    return { ok: true, scope: "seat", client: requestedClient, seatEmail: email, seatCanCall: true, numberId: "", number: "" };
  }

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
