import bcrypt from "bcryptjs";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import type { Types } from "mongoose";

const DEFAULT_PORTAL_PASSWORD = "client123";

// Client portal logins live on thyleads.com. /api/admin/migrate-portal-domain can
// move them between domains, but note stage and prod share ONE database — a rename
// there is visible in both, it cannot be scoped to an environment.
export const PORTAL_EMAIL_DOMAIN = "thyleads.com";
export const ALT_PORTAL_EMAIL_DOMAIN = "harvin.ai";

async function isTombstoned(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  return !!(await DeletedSeedEmail.exists({ email: e }));
}

function slug(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/^-+|-+$/g, "");
}

function desiredEmail(project: { id: string; clientName?: string; clientId?: string }): string {
  const base = slug(project.clientName || "") || slug(project.clientId || "") || slug(project.id) || "client";
  return `${base}@${PORTAL_EMAIL_DOMAIN}`;
}

type PortalUserRow = {
  _id: Types.ObjectId;
  email: string;
  role?: string;
  orgRole?: string;
  projectId?: string | null;
};

export async function ensureClientPortalUser(project: {
  id: string;
  clientName?: string;
  clientId?: string;
}, opts: { reviveTombstoned?: boolean } = {}): Promise<{ created: boolean; email: string } | null> {
  if (!project?.id || !project.clientName) return null;

  // An enterprise company's SDRs are modelled as projects so they can reuse the client
  // dashboard, but they are not clients and must not get a client portal login. Provisioning
  // one gave every SDR a second @thyleads.com account carrying no companyId, which then read
  // as an agency client everywhere — ABC Technologies' four SDRs on our own Members page.
  const owner = await Project.findOne({ id: project.id }).select("companyId").lean<{ companyId?: string } | null>();
  if (owner?.companyId) return null;

  // Only the Org Admin (or a legacy client without an orgRole) is the portal
  // login. Invited team members are also role:"client" on this project — they
  // must be excluded from the de-dupe or they'd be deleted as "duplicates".
  const linked = await UserModel.find({ projectId: project.id, role: "client", orgRole: { $ne: "member" } })
    .select("_id email role orgRole projectId")
    .lean<PortalUserRow[]>();

  if (linked.length > 0) {
    const sorted = [...linked].sort((a, b) => a._id.toString().localeCompare(b._id.toString()));
    const keep = sorted.find((u) => u.orgRole === "org_admin") || sorted[0];
    if (linked.length > 1) {
      const dupes = sorted.filter((u) => u._id.toString() !== keep._id.toString()).map((u) => u._id);
      if (dupes.length > 0) await UserModel.deleteMany({ _id: { $in: dupes } });
    }
    return { created: false, email: keep.email };
  }

  const desired = desiredEmail(project);

  // A superadmin-deleted client must stay deleted: never auto-reprovision a
  // login whose email was tombstoned. Deliberate re-creation (project POST/PATCH)
  // passes reviveTombstoned to clear the tombstone first so re-adding works.
  if (opts.reviveTombstoned) {
    await DeletedSeedEmail.deleteOne({ email: desired.toLowerCase() });
  } else if (await isTombstoned(desired)) {
    return null;
  }

  return await createPortalUser(project, desired);
}

async function createPortalUser(project: { id: string; clientName?: string; clientId?: string }, desired: string): Promise<{ created: true; email: string } | null> {
  let email = desired;
  const cleared = await tryClearCollision(desired, project.id, null);
  if (!cleared) {
    const suffix = slug(project.clientId || "") || slug(project.id) || Date.now().toString(36);
    email = desired.replace(`@${PORTAL_EMAIL_DOMAIN}`, `-${suffix}@${PORTAL_EMAIL_DOMAIN}`);
  }
  if (await isTombstoned(email)) return null;
  const password = await bcrypt.hash(DEFAULT_PORTAL_PASSWORD, 10);
  await UserModel.create({
    name: project.clientName,
    email,
    password,
    role: "client",
    projectId: project.id,
    orgId: project.id,
    orgRole: "org_admin",
    status: "approved",
    verified: true,
  });
  return { created: true, email };
}

/**
 * Try to free up `email` so the caller can claim it.
 * Returns `true` if the email is already free, or if a stale record can be
 * safely deleted. Returns `false` only when a real conflict remains.
 */
async function tryClearCollision(email: string, projectId: string, selfId: Types.ObjectId | null): Promise<boolean> {
  const filter: Record<string, unknown> = { email };
  if (selfId) filter._id = { $ne: selfId };
  const conflict = await UserModel.findOne(filter).select("_id role orgRole projectId").lean<PortalUserRow>();
  if (!conflict) return true;

  // Never delete an invited team member — they legitimately share the project.
  if (conflict.orgRole === "member") return false;

  const isClient = conflict.role === "client";
  const isOrphan = !conflict.projectId;
  const isSameProject = conflict.projectId === projectId;
  if (isClient && (isOrphan || isSameProject)) {
    await UserModel.deleteOne({ _id: conflict._id });
    return true;
  }
  return false;
}
