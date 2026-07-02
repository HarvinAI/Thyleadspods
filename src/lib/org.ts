import Organization from "@/lib/models/organization";
import AuditLog from "@/lib/models/audit-log";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const DEFAULT_SEATS = 3;

// Resolve which org an actor may manage. Org Admins manage only their own org
// (their projectId); superadmin/admin may manage any org via requestedOrgId.
export async function resolveOrgForActor(
  actorEmail: string,
  requestedOrgId?: string,
): Promise<{ orgId: string; projectId: string; isStaff: boolean } | null> {
  const e = (actorEmail || "").toLowerCase().trim();
  if (!e) return null;

  if (e === SUPERADMIN_EMAIL) {
    const orgId = (requestedOrgId || "").trim();
    return orgId ? { orgId, projectId: orgId, isStaff: true } : null;
  }

  const u = await UserModel.findOne({ email: e }).select("role orgRole orgId projectId").lean<{ role?: string; orgRole?: string; orgId?: string; projectId?: string }>();
  if (!u) return null;

  if (u.role === "superadmin" || u.role === "admin") {
    const orgId = (requestedOrgId || "").trim();
    return orgId ? { orgId, projectId: orgId, isStaff: true } : null;
  }

  if (u.role === "client" && u.orgRole === "org_admin") {
    const orgId = (u.orgId || u.projectId || "").trim();
    if (!orgId) return null;
    return { orgId, projectId: u.projectId || orgId, isStaff: false };
  }

  return null;
}

export type OrgDoc = {
  orgId: string;
  projectId: string;
  name: string;
  adminEmail: string;
  plan: string;
  seats: number;
  createdAt?: Date;
  createdBy?: string;
};

export async function writeAudit(entry: {
  orgId?: string;
  projectId?: string;
  actorEmail?: string;
  action: string;
  targetEmail?: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    await AuditLog.create({
      orgId: entry.orgId || "",
      projectId: entry.projectId || "",
      actorEmail: (entry.actorEmail || "").toLowerCase(),
      action: entry.action,
      targetEmail: (entry.targetEmail || "").toLowerCase(),
      meta: entry.meta,
      at: new Date(),
    });
  } catch {
    /* audit is best-effort */
  }
}

// Count the members (seat holders) of an org. The Org Admin does not consume a seat.
export async function orgUsedSeats(orgId: string): Promise<number> {
  if (!orgId) return 0;
  return UserModel.countDocuments({ orgId, orgRole: "member", status: { $ne: "rejected" } });
}

// Ensure an Organization exists for a client project and its client login is the Org Admin.
export async function ensureOrganization(
  project: { id: string; clientName?: string; clientId?: string; adminEmail?: string },
  actor?: string,
): Promise<OrgDoc | null> {
  if (!project?.id) return null;
  const projectId = project.id;

  const existing = await Organization.findOne({ projectId }).lean<OrgDoc>();

  // Resolve the org admin (the role:"client" login for this project).
  let adminEmail = (project.adminEmail || "").toLowerCase();
  if (!adminEmail) {
    const client = await UserModel.findOne({ projectId, role: "client" }).select("email").lean<{ email?: string }>();
    adminEmail = (client?.email || "").toLowerCase();
  }

  // Make the client login the Org Admin.
  if (adminEmail) {
    await UserModel.updateOne(
      { projectId, role: "client" },
      { $set: { orgId: projectId, orgRole: "org_admin" } },
    );
  }

  if (existing) {
    const patch: Record<string, unknown> = {};
    if (project.clientName && existing.name !== project.clientName) patch.name = project.clientName;
    if (adminEmail && existing.adminEmail !== adminEmail) patch.adminEmail = adminEmail;
    if (Object.keys(patch).length) {
      patch.updatedAt = new Date();
      await Organization.updateOne({ projectId }, { $set: patch });
    }
    return { ...existing, ...patch } as OrgDoc;
  }

  const created = await Organization.create({
    orgId: projectId,
    projectId,
    name: project.clientName || "",
    adminEmail,
    plan: "custom",
    seats: DEFAULT_SEATS,
    createdBy: (actor || "").toLowerCase(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await writeAudit({ orgId: projectId, projectId, actorEmail: actor, action: "org.created", meta: { seats: DEFAULT_SEATS } });
  return {
    orgId: created.orgId as string,
    projectId: created.projectId as string,
    name: created.name as string,
    adminEmail: created.adminEmail as string,
    plan: created.plan as string,
    seats: created.seats as number,
  };
}
