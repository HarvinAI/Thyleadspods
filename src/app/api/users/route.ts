import { NextRequest, NextResponse } from "next/server";
import Project from "@/lib/models/project";
import { purgeProject } from "@/lib/purge-project";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { REMOVED_SEED_EMAILS, getSeedUser } from "@/lib/seed-users";
import { tenancyOf, companyScope, agencyPeopleFilter } from "@/lib/tenancy";

const REMOVED_EMAIL_SET = new Set(REMOVED_SEED_EMAILS.map((e) => e.toLowerCase()));

function isSuperadmin(email: string): boolean {
  return (email || "").toLowerCase() === SUPERADMIN_EMAIL;
}

async function actorRole(email: string): Promise<string> {
  if (isSuperadmin(email)) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  const u = await UserModel.findOne({ email: e })
    .select("role accountType entRole").lean<{ role?: string; accountType?: string; entRole?: string }>();
  if (!u) return "";
  // An enterprise workspace head administers their own people, so they need the same
  // capability here that an agency admin has — over their company only, which the
  // tenancy filter below enforces.
  if (u.accountType === "enterprise") return u.entRole === "ent_admin" ? "admin" : "pod";
  return u.role || "";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Never list another tenant's people. The agency's Members page was showing every
  // enterprise company's SDRs alongside its own staff.
  //
  // Each side needs a different rule. For the agency, "not an enterprise person" has to
  // cover the portal logins auto-provisioned onto enterprise SDR projects, which carry no
  // companyId of their own. Inside a company the mirror applies: those same strays carry
  // the companyId now and are duplicates of real members, not members themselves — the
  // team is the enterprise accounts.
  const tenancy = await tenancyOf(actor);
  const scope = tenancy.kind === "agency"
    ? await agencyPeopleFilter()
    : { ...companyScope(tenancy), accountType: "enterprise" };
  const docs = await UserModel.find(scope).sort({ createdAt: -1 }).lean();
  const tombDocs = await DeletedSeedEmail.find({}).select("email").lean<{ email?: string }[]>();
  const tombSet = new Set(tombDocs.map((d) => (d.email || "").toLowerCase()));
  const filteredDocs = docs.filter((u) => {
    const email = ((u as { email?: string }).email || "").toLowerCase();
    return !REMOVED_EMAIL_SET.has(email) && !tombSet.has(email);
  });
  const users = filteredDocs.map((u) => {
    const x = u as unknown as {
      _id: { toString(): string };
      name: string;
      email: string;
      role: string;
      podId?: string;
      status?: string;
      verified?: boolean;
      createdAt: Date;
      accountType?: string;
      entRole?: string;
    };
    return {
      id: String(x._id),
      name: x.name,
      email: x.email,
      role: x.role,
      podId: x.podId || "",
      status: x.status || "approved",
      verified: !!x.verified,
      createdAt: x.createdAt,
      // An enterprise account's standing comes from entRole. Its agency `role` is left at
      // the "pod" default so signing up never implies a grant on our side — but that
      // default is what every role label reads, which is how a company's own owner ended
      // up described as a "Member" of their workspace.
      accountType: x.accountType || "agency",
      entRole: x.entRole || "",
    };
  });
  // An SDR added from the team screen is a name and a territory — a person to track,
  // with no login until someone invites them. They are the team as much as anyone with a
  // password is, so the roster is listed alongside the accounts rather than being visible
  // only as a row in the projects table.
  if (tenancy.kind === "enterprise") {
    const known = new Set(users.map((u) => (u.email || "").toLowerCase()).filter(Boolean));
    const knownNames = new Set(users.map((u) => (u.name || "").trim().toLowerCase()).filter(Boolean));
    const roster = await Project.find({ companyId: tenancy.companyId })
      .select("id clientName clientId sdrEmail").lean<Array<{ id: string; clientName?: string; clientId?: string; sdrEmail?: string }>>();
    for (const r of roster) {
      const email = (r.sdrEmail || "").toLowerCase();
      const name = (r.clientName || "").trim();
      if (!name) continue;
      if (email && known.has(email)) continue;
      if (!email && knownNames.has(name.toLowerCase())) continue;
      users.push({
        id: "",
        name,
        email,
        role: "pod",
        podId: "",
        status: "approved",
        verified: false,
        createdAt: new Date(0),
        accountType: "enterprise",
        entRole: "sdr",
        // No account behind this row: it can be shown and read, never signed in as, and
        // the interface must not offer actions that assume a user document.
        rosterOnly: true,
        region: r.clientId || "",
      } as unknown as (typeof users)[number]);
    }
  }

  return NextResponse.json({ users });
}

export async function DELETE(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const id = req.nextUrl.searchParams.get("id") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const purgeClient = req.nextUrl.searchParams.get("purgeClient") === "1";
  const target = await UserModel.findById(id).lean<{ email?: string; name?: string; role?: string; projectId?: string; orgRole?: string }>();
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  const targetEmail = (target.email || "").toLowerCase();
  if (targetEmail === SUPERADMIN_EMAIL) {
    return NextResponse.json({ error: "Cannot delete the primary superadmin account" }, { status: 403 });
  }

  // Removing a PERSON is not the same as removing a CLIENT.
  //
  // A client portal can have several users — the owner plus invited viewers — and taking
  // one away (someone who left) must never wipe the client. But deleting the account that
  // IS the client only removed its login: the project, its accounts, leads, campaigns and
  // meetings all stayed, so the client went on appearing everywhere and the delete looked
  // like it had silently failed.
  //
  // So: an invited viewer is just deleted. The client's own login takes the client with
  // it — and only when the caller asked for that explicitly, because it is not reversible.
  const isClientOwner =
    target.role === "client" &&
    !!target.projectId &&
    (target as { orgRole?: string }).orgRole !== "member";

  let purged: unknown = null;
  if (isClientOwner && target.projectId) {
    const others = await UserModel.countDocuments({
      projectId: target.projectId, role: "client", orgRole: { $ne: "member" }, _id: { $ne: id },
    });
    if (others === 0) {
      if (!purgeClient) {
        // Tell the caller what deleting this would really mean, and change nothing.
        return NextResponse.json({
          error: "This account is the client itself, not a team member.",
          needsClientPurge: true,
          projectId: target.projectId,
          clientName: target.name || target.email || "",
        }, { status: 409 });
      }
      purged = await purgeProject(target.projectId, actor.toLowerCase()).catch(() => null);
    }
  }

  // Past every guard: from here the account really is being removed, so the email is
  // blacklisted to stop the auto-provisioner putting it straight back.
  if (targetEmail) {
    await DeletedSeedEmail.updateOne(
      { email: targetEmail },
      { $set: { email: targetEmail, deletedAt: new Date(), deletedBy: actor.toLowerCase() } },
      { upsert: true },
    );
  }

  await UserModel.findByIdAndDelete(id);

  return NextResponse.json({ ok: true, deletedEmail: target.email || "", purged });
}

export async function PATCH(req: NextRequest) {
  await connectDB();
  const body = await req.json();
  const actor = String(body.actor || "");
  const id = String(body.id || "");
  const role = await actorRole(actor);
  if (role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const target = await UserModel.findById(id).lean<{ email?: string }>();
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  const targetIsPrimary = (target.email || "").toLowerCase() === SUPERADMIN_EMAIL;
  if (targetIsPrimary && !isSuperadmin(actor)) {
    return NextResponse.json({ error: "Only the primary superadmin can modify this account" }, { status: 403 });
  }

  const update: Record<string, unknown> = {};
  if (typeof body.podId === "string") {
    update.podId = body.podId;
    update.podIdOverridden = true;
  }
  if (typeof body.role === "string" && ["superadmin", "admin", "pod", "client"].includes(body.role)) {
    update.role = body.role;
    update.roleOverridden = true;

    if (body.role === "pod" && typeof body.podId !== "string") {
      const seed = target?.email ? getSeedUser(target.email) : undefined;
      if (seed?.podId) {
        update.podId = seed.podId;
        update.podIdOverridden = false;
      }
    }
  }
  if (Object.keys(update).length === 0) return NextResponse.json({ error: "no fields to update" }, { status: 400 });

  const updated = await UserModel.findByIdAndUpdate(id, update, { new: true }).lean<{ email?: string; podId?: string; role?: string }>();
  if (!updated) return NextResponse.json({ error: "User not found" }, { status: 404 });
  return NextResponse.json({ ok: true, user: { id, email: updated.email || "", podId: updated.podId || "", role: updated.role || "" } });
}
