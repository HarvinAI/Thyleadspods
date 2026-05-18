import bcrypt from "bcryptjs";
import UserModel from "@/lib/models/user";

const DEFAULT_PORTAL_PASSWORD = "client123";

function slug(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/^-+|-+$/g, "");
}

/**
 * Ensure a `role: "client"` user exists for the given project.
 * Returns the existing user when one is already linked, otherwise creates one.
 * The portal user's email follows the convention `portal-<slug>@thyleads.com`;
 * a project-id suffix is added on slug collisions.
 */
export async function ensureClientPortalUser(project: {
  id: string;
  clientName?: string;
  clientId?: string;
}): Promise<{ created: boolean; email: string } | null> {
  if (!project?.id || !project.clientName) return null;

  const existing = await UserModel.findOne({ projectId: project.id, role: "client" })
    .select("email")
    .lean<{ email?: string }>();
  if (existing?.email) {
    return { created: false, email: existing.email };
  }

  const base = slug(project.clientName) || slug(project.clientId || project.id) || "client";
  let email = `portal-${base}@thyleads.com`;
  const collide = await UserModel.findOne({ email }).select("_id").lean();
  if (collide) {
    const suffix = slug(project.clientId || project.id) || Date.now().toString(36);
    email = `portal-${base}-${suffix}@thyleads.com`;
  }

  const password = await bcrypt.hash(DEFAULT_PORTAL_PASSWORD, 10);
  await UserModel.create({
    name: project.clientName,
    email,
    password,
    role: "client",
    projectId: project.id,
    status: "approved",
    verified: true,
  });
  return { created: true, email };
}
