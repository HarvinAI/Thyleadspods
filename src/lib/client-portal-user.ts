import bcrypt from "bcryptjs";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import type { Types } from "mongoose";

const DEFAULT_PORTAL_PASSWORD = "client123";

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
  return `${base}@thyleads.com`;
}

type PortalUserRow = {
  _id: Types.ObjectId;
  email: string;
  role?: string;
  orgRole?: string;
  projectId?: string | null;
};

/**
 * Ensure a `role: "client"` user exists for the given project with the
 * canonical email `<clientNameSlug>@thyleads.com` (e.g. `wise@thyleads.com`).
 *
 * The function aggressively claims the clean email:
 *   - Duplicate portal users for the same project are de-duped.
 *   - Stale orphan rows (no projectId, or already linked to this project) that
 *     hold the desired email get deleted before the rename.
 *   - Only a real cross-project conflict (another project's portal user OR an
 *     admin/pod with the same handle) falls back to a `-{idSlug}` suffix.
 */
export async function ensureClientPortalUser(project: {
  id: string;
  clientName?: string;
  clientId?: string;
}, opts: { reviveTombstoned?: boolean } = {}): Promise<{ created: boolean; email: string } | null> {
  if (!project?.id || !project.clientName) return null;

  const desired = desiredEmail(project);

  // A superadmin-deleted client must stay deleted: never auto-reprovision a
  // login whose email was tombstoned. Deliberate re-creation (project POST/PATCH)
  // passes reviveTombstoned to clear the tombstone first so re-adding works.
  if (opts.reviveTombstoned) {
    await DeletedSeedEmail.deleteOne({ email: desired.toLowerCase() });
  } else if (await isTombstoned(desired)) {
    return null;
  }

  // Only the Org Admin (or a legacy client without an orgRole) is the portal
  // login. Invited team members are also role:"client" on this project — they
  // must be excluded from the de-dupe or they'd be deleted as "duplicates".
  const linked = await UserModel.find({ projectId: project.id, role: "client", orgRole: { $ne: "member" } })
    .select("_id email role orgRole projectId")
    .lean<PortalUserRow[]>();

  if (linked.length === 0) {
    return await createPortalUser(project, desired);
  }

  const keep: PortalUserRow = linked.find((u) => u.email === desired) || linked[0];
  if (linked.length > 1) {
    const dupes = linked.filter((u) => u._id.toString() !== keep._id.toString()).map((u) => u._id);
    if (dupes.length > 0) await UserModel.deleteMany({ _id: { $in: dupes } });
  }

  if (keep.email === desired) {
    return { created: false, email: desired };
  }

  const cleared = await tryClearCollision(desired, project.id, keep._id);
  if (cleared) {
    await UserModel.updateOne({ _id: keep._id }, { $set: { email: desired } });
    return { created: false, email: desired };
  }

  const suffix = slug(project.clientId || "") || slug(project.id) || Date.now().toString(36);
  const fallback = desired.replace("@thyleads.com", `-${suffix}@thyleads.com`);
  if (keep.email !== fallback) {
    const fallbackCollide = await UserModel.findOne({ email: fallback, _id: { $ne: keep._id } }).lean();
    if (!fallbackCollide) {
      await UserModel.updateOne({ _id: keep._id }, { $set: { email: fallback } });
      return { created: false, email: fallback };
    }
  }
  return { created: false, email: keep.email };
}

async function createPortalUser(project: { id: string; clientName?: string; clientId?: string }, desired: string): Promise<{ created: true; email: string } | null> {
  let email = desired;
  const cleared = await tryClearCollision(desired, project.id, null);
  if (!cleared) {
    const suffix = slug(project.clientId || "") || slug(project.id) || Date.now().toString(36);
    email = desired.replace("@thyleads.com", `-${suffix}@thyleads.com`);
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
