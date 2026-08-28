import { NextRequest, NextResponse } from "next/server";
import { purgeProject } from "@/lib/purge-project";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { REMOVED_SEED_EMAILS, getSeedUser } from "@/lib/seed-users";

const REMOVED_EMAIL_SET = new Set(REMOVED_SEED_EMAILS.map((e) => e.toLowerCase()));

function isSuperadmin(email: string): boolean {
  return (email || "").toLowerCase() === SUPERADMIN_EMAIL;
}

async function actorRole(email: string): Promise<string> {
  if (isSuperadmin(email)) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const docs = await UserModel.find({}).sort({ createdAt: -1 }).lean();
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
      avatarUrl?: string;
      createdAt: Date;
    };
    return {
      id: String(x._id),
      name: x.name,
      email: x.email,
      role: x.role,
      avatarUrl: x.avatarUrl || "",
      podId: x.podId || "",
      status: x.status || "approved",
      verified: !!x.verified,
      createdAt: x.createdAt,
    };
  });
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
  /**
   * A member's photo.
   *
   * Held on the account rather than in a file store because it is one small square that
   * every screen wants and nothing else ever reads — a downscaled data URI costs a few
   * tens of KB on a document we already fetch, against a new collection and a serving
   * route for the same picture. Bounded so it stays that trade and never becomes a way to
   * put a megabyte into a user record.
   */
  if (typeof body.avatarUrl === "string") {
    const url = body.avatarUrl.trim();
    const ok = url === ""
      || /^https:\/\//i.test(url)
      || (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(url) && url.length <= 300_000);
    if (!ok) return NextResponse.json({ error: "Photo must be an https link or a small image." }, { status: 400 });
    update.avatarUrl = url;
  }

  if (Object.keys(update).length === 0) return NextResponse.json({ error: "no fields to update" }, { status: 400 });

  const updated = await UserModel.findByIdAndUpdate(id, update, { new: true }).lean<{ email?: string; podId?: string; role?: string }>();
  if (!updated) return NextResponse.json({ error: "User not found" }, { status: 404 });
  return NextResponse.json({ ok: true, user: { id, email: updated.email || "", podId: updated.podId || "", role: updated.role || "" } });
}
