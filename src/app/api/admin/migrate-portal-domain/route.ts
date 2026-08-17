import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import Organization from "@/lib/models/organization";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { PORTAL_EMAIL_DOMAIN, ALT_PORTAL_EMAIL_DOMAIN } from "@/lib/client-portal-user";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ClientRow = {
  _id: { toString(): string };
  email: string;
  name?: string;
  projectId?: string;
  orgId?: string;
  orgRole?: string;
};

type Plan = { userId: string; projectId: string; clientName: string; from: string; to: string };
type Conflict = { from: string; to: string; reason: string };

function slug(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "").replace(/^-+|-+$/g, "");
}

// Moves the client portal logins between domains. `from`/`to` default to
// harvin.ai -> thyleads.com (the revert); pass them explicitly to go the other way.
//
// IMPORTANT: stage and prod share ONE database, so this is never environment-scoped
// — whatever it renames is what BOTH portals will show. Defaults to a dry run;
// `apply: true` writes, and the old username stops working the moment it does.
export async function POST(req: NextRequest) {
  let body: { actor?: string; apply?: boolean; from?: string; to?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const apply = body.apply === true;
  const fromDomain = String(body.from || ALT_PORTAL_EMAIL_DOMAIN).toLowerCase().replace(/^@/, "").trim();
  const toDomain = String(body.to || PORTAL_EMAIL_DOMAIN).toLowerCase().replace(/^@/, "").trim();
  if (!fromDomain || !toDomain || fromDomain === toDomain) {
    return NextResponse.json({ error: "'from' and 'to' must be different domains" }, { status: 400 });
  }

  await connectDB();

  let role = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!role) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    role = u?.role || "";
  }
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }

  const legacy = new RegExp(`@${fromDomain.replace(/\./g, "\\.")}$`, "i");

  // Invited team members keep their own real addresses — only the org admin (or
  // a legacy client with no orgRole) is the generated portal login.
  const clients = await UserModel.find({ role: "client", email: legacy })
    .select("_id email name projectId orgId orgRole")
    .lean<ClientRow[]>();

  const migratable = clients.filter((c) => c.orgRole !== "member");
  const skippedMembers = clients.filter((c) => c.orgRole === "member").map((c) => c.email);

  const plans: Plan[] = [];
  const conflicts: Conflict[] = [];

  for (const c of migratable) {
    const from = (c.email || "").toLowerCase();
    const to = from.replace(legacy, `@${toDomain}`);
    if (from === to) continue;

    const clash = await UserModel.findOne({ email: to, _id: { $ne: c._id } }).select("_id").lean<{ _id: unknown }>();
    if (clash) { conflicts.push({ from, to, reason: "target email already belongs to another account" }); continue; }

    const tombstoned = await DeletedSeedEmail.exists({ email: to });
    if (tombstoned) { conflicts.push({ from, to, reason: "target email is tombstoned (previously deleted)" }); continue; }

    plans.push({
      userId: c._id.toString(),
      projectId: c.projectId || "",
      clientName: c.name || "",
      from,
      to,
    });
  }

  // A tombstone stops a deleted login being auto-reprovisioned. Mirror it onto the
  // target domain or a deleted client would quietly come back under the new name.
  const projects = await Project.find({}).select("id clientName clientId").lean<{ id: string; clientName?: string; clientId?: string }[]>();
  const liveLocalParts = new Set(
    projects.map((p) => slug(p.clientName || "") || slug(p.clientId || "") || slug(p.id)).filter(Boolean),
  );
  const tombstones = await DeletedSeedEmail.find({ email: legacy }).select("email").lean<{ email: string }[]>();
  const tombstonesToMirror: string[] = [];
  for (const t of tombstones) {
    const local = (t.email || "").split("@")[0];
    if (!liveLocalParts.has(local)) continue;
    const mirrored = `${local}@${toDomain}`;
    if (await DeletedSeedEmail.exists({ email: mirrored })) continue;
    tombstonesToMirror.push(mirrored);
  }

  if (!apply) {
    return NextResponse.json({
      dryRun: true,
      from: fromDomain,
      to: toDomain,
      wouldMigrate: plans.length,
      plans,
      conflicts,
      skippedMembers,
      tombstonesToMirror,
    });
  }

  const migrated: Plan[] = [];
  const failures: Array<Plan & { error: string }> = [];

  for (const p of plans) {
    try {
      await UserModel.updateOne({ _id: p.userId }, { $set: { email: p.to } });
      if (p.projectId) {
        await Project.updateOne({ id: p.projectId, portalEmail: p.from }, { $set: { portalEmail: p.to } }).catch(() => undefined);
      }
      await Organization.updateMany({ adminEmail: p.from }, { $set: { adminEmail: p.to } }).catch(() => undefined);
      await UserModel.updateMany({ invitedBy: p.from }, { $set: { invitedBy: p.to } }).catch(() => undefined);
      migrated.push(p);
    } catch (e) {
      failures.push({ ...p, error: e instanceof Error ? e.message : "update failed" });
    }
  }

  for (const email of tombstonesToMirror) {
    await DeletedSeedEmail.updateOne({ email }, { $set: { email } }, { upsert: true }).catch(() => undefined);
  }

  // Drop the mirrors this endpoint previously created on the domain we are leaving:
  // a tombstone there is only a mirror if the same local part is also tombstoned on
  // the domain we are moving to. Anything else is left alone.
  const staleMirrors: string[] = [];
  for (const t of tombstones) {
    const local = (t.email || "").split("@")[0];
    if (!liveLocalParts.has(local)) continue;
    if (!(await DeletedSeedEmail.exists({ email: `${local}@${toDomain}` }))) continue;
    staleMirrors.push(t.email);
  }
  if (staleMirrors.length > 0) await DeletedSeedEmail.deleteMany({ email: { $in: staleMirrors } }).catch(() => undefined);

  return NextResponse.json({
    dryRun: false,
    from: fromDomain,
    to: toDomain,
    migrated: migrated.length,
    plans: migrated,
    failures,
    conflicts,
    skippedMembers,
    tombstonesMirrored: tombstonesToMirror.length,
    staleMirrorsRemoved: staleMirrors,
  });
}
