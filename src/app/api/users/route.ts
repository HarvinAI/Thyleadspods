import { NextRequest, NextResponse } from "next/server";
import { tabsForEnterpriseRole, type EnterpriseRole } from "@/lib/enterprise";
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

/**
 * The SDR removing one of their own account executives.
 *
 * An SDR adds AEs, so an SDR has to be able to take them off again — but only the ones
 * that are theirs, and only ever AEs. Returns the actor's company when the target is an AE
 * reporting to them, "" otherwise, so the caller treats it exactly like the admin case.
 */
async function sdrOwnsAe(actorEmail: string, target: { accountType?: string; entRole?: string; companyId?: string; reportsTo?: string; region?: string }): Promise<string> {
  const e = (actorEmail || "").toLowerCase().trim();
  if (!e) return "";
  const me = await UserModel.findOne({ email: e })
    .select("accountType entRole companyId region")
    .lean<{ accountType?: string; entRole?: string; companyId?: string; region?: string } | null>();
  if (!me || me.accountType !== "enterprise" || me.entRole !== "sdr") return "";
  if (target.accountType !== "enterprise" || target.entRole !== "ae") return "";
  if ((target.companyId || "") !== (me.companyId || "")) return "";
  const reports = String(target.reportsTo || "").toLowerCase().trim();
  if (reports) return reports === e ? me.companyId || "" : "";
  // Added before reportsTo existed: fall back to the patch they share.
  const a = String(me.region || "").trim().toLowerCase();
  const b = String(target.region || "").trim().toLowerCase();
  return a && a === b ? me.companyId || "" : "";
}

/**
 * The company an enterprise head may administer, or "" for anyone else.
 *
 * A company's own Super Admin runs its team — who is an admin of it, and who is still on
 * it at all. That is their business, not ours, and it is the same job our superadmin does
 * for the agency. What it is NOT is a licence over anybody else: this returns the one
 * companyId they belong to, and every write below is matched against it, so the reach
 * stops at their own tenant no matter what id is posted.
 */
async function entAdminCompany(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  const u = await UserModel.findOne({ email: e })
    .select("accountType entRole companyId")
    .lean<{ accountType?: string; entRole?: string; companyId?: string } | null>();
  if (!u || u.accountType !== "enterprise" || u.entRole !== "ent_admin") return "";
  return u.companyId || "";
}

/** Would removing this person leave their company with nobody who can administer it? */
async function isLastCompanyAdmin(companyId: string, email: string): Promise<boolean> {
  if (!companyId) return false;
  const others = await UserModel.countDocuments({
    companyId, accountType: "enterprise", entRole: "ent_admin", email: { $ne: (email || "").toLowerCase() },
  });
  return others === 0;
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

  // An SDR's "team" is the account executives they put on their own patch — not the
  // company roster. Showing them every SDR and the head of sales made this a directory of
  // colleagues they have no business administering, and offered a Remove button beside
  // people they must never be able to remove.
  //
  // reportsTo is written when the AE is invited, so it is the answer. Region is the
  // fallback for anyone added before that field existed.
  const me = await UserModel.findOne({ email: (actor || "").toLowerCase().trim() })
    .select("accountType entRole region email")
    .lean<{ accountType?: string; entRole?: string; region?: string; email?: string } | null>();
  // An AE has no team page, and the rule is that they never see one — but "no tab for it"
  // is not a boundary, it is the absence of a link. Asking the endpoint directly returned
  // the whole company roster. They get themselves.
  if (me?.accountType === "enterprise" && me.entRole === "ae") {
    Object.assign(scope, { email: me.email });
  }
  const isSdrActor = me?.accountType === "enterprise" && me.entRole === "sdr";
  if (isSdrActor) {
    // Either they added the AE, or the AE works their patch. Region is not a fallback for
    // a missing reportsTo — an AE the head of sales hired onto this SDR's territory is
    // still this SDR's AE, and requiring reportsTo to be empty hid exactly those.
    const mine: Record<string, unknown>[] = [{ reportsTo: me!.email }];
    const region = String(me!.region || "").trim();
    if (region) {
      mine.push({ region: new RegExp(`^\\s*${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") });
    }
    Object.assign(scope, { entRole: "ae", $or: mine });
  }
  const docs = await UserModel.find(scope).sort({ createdAt: -1 }).lean();
  const tombDocs = await DeletedSeedEmail.find({}).select("email").lean<{ email?: string }[]>();
  const tombSet = new Set(tombDocs.map((d) => (d.email || "").toLowerCase()));
  // Tombstones are the AGENCY's record that one of its own accounts was deleted and must
  // not be re-seeded. They have no authority over a customer's roster: a company inviting
  // somebody we once removed from our side is not resurrecting our account, it is hiring.
  // Applied to a tenant, this silently swallowed a member the SDR had just added — the
  // invite succeeded, the person existed, and the team page simply never showed them.
  const filteredDocs = tenancy.kind === "agency"
    ? docs.filter((u) => {
        const email = ((u as { email?: string }).email || "").toLowerCase();
        return !REMOVED_EMAIL_SET.has(email) && !tombSet.has(email);
      })
    : docs;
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
      accountType?: string;
      entRole?: string;
      reportsTo?: string;
      region?: string;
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
      // An enterprise account's standing comes from entRole. Its agency `role` is left at
      // the "pod" default so signing up never implies a grant on our side — but that
      // default is what every role label reads, which is how a company's own owner ended
      // up described as a "Member" of their workspace.
      accountType: x.accountType || "agency",
      entRole: x.entRole || "",
      // Who an AE works to, so the Team list can show and change it.
      reportsTo: x.reportsTo || "",
      region: x.region || "",
    };
  });
  // An SDR added from the team screen is a name and a territory — a person to track,
  // with no login until someone invites them. They are the team as much as anyone with a
  // password is, so the roster is listed alongside the accounts rather than being visible
  // only as a row in the projects table.
  // Not for an SDR: the roster is built from SDR projects, so appending it handed them
  // back the very rows the scope above removed — starting with themselves.
  const isAeActor = me?.accountType === "enterprise" && me.entRole === "ae";
  if (tenancy.kind === "enterprise" && !isSdrActor && !isAeActor) {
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
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const purgeClient = req.nextUrl.searchParams.get("purgeClient") === "1";
  const target = await UserModel.findById(id).lean<{ email?: string; name?: string; role?: string; projectId?: string; orgRole?: string; accountType?: string; companyId?: string; entRole?: string; reportsTo?: string; region?: string }>();
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  // Who this actor may remove: the head of a company removes anyone in it, an SDR removes
  // the AEs reporting to them. Resolved against the TARGET, so an SDR pointed at anybody
  // else falls straight through to the refusal below.
  const actorCompany = (await entAdminCompany(actor)) || (await sdrOwnsAe(actor, target));
  if (role !== "superadmin" && !actorCompany) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const targetEmail = (target.email || "").toLowerCase();
  if (targetEmail === SUPERADMIN_EMAIL) {
    return NextResponse.json({ error: "Cannot delete the primary superadmin account" }, { status: 403 });
  }

  // A company head removes their own people, and only theirs.
  if (role !== "superadmin") {
    if (target.accountType !== "enterprise" || (target.companyId || "") !== actorCompany) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (targetEmail === actor.toLowerCase()) {
      return NextResponse.json({ error: "You can't remove your own account." }, { status: 409 });
    }
  }
  // Losing the last Super Admin leaves a company nobody inside can administer — true
  // whoever is asking.
  if (target.accountType === "enterprise" && target.entRole === "ent_admin"
      && await isLastCompanyAdmin(target.companyId || "", targetEmail)) {
    return NextResponse.json({ error: "This is the company's only Super Admin — promote someone else first." }, { status: 409 });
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
  const actorCompany = await entAdminCompany(actor);
  if (role !== "superadmin" && !actorCompany) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const target = await UserModel.findById(id).lean<{ email?: string; accountType?: string; companyId?: string; entRole?: string }>();
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });
  const targetIsPrimary = (target.email || "").toLowerCase() === SUPERADMIN_EMAIL;
  if (targetIsPrimary && !isSuperadmin(actor)) {
    return NextResponse.json({ error: "Only the primary superadmin can modify this account" }, { status: 403 });
  }
  // A company head reaches their own company's enterprise accounts and nothing else.
  if (role !== "superadmin") {
    if (target.accountType !== "enterprise" || (target.companyId || "") !== actorCompany) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const update: Record<string, unknown> = {};

  // A company's own roles, which are the only ones that mean anything for an enterprise
  // account — its agency `role` stays "pod" so that owning a workspace never implies
  // standing on ours.
  if (typeof body.entRole === "string") {
    if (!["ent_admin", "sdr", "ae"].includes(body.entRole)) {
      return NextResponse.json({ error: "Unknown role" }, { status: 400 });
    }
    if (target.accountType !== "enterprise") {
      return NextResponse.json({ error: "That account is not part of a company" }, { status: 400 });
    }
    if ((target.email || "").toLowerCase() === actor.toLowerCase() && body.entRole !== "ent_admin") {
      return NextResponse.json({ error: "You can't remove your own Super Admin access." }, { status: 409 });
    }
    if (target.entRole === "ent_admin" && body.entRole !== "ent_admin"
        && await isLastCompanyAdmin(target.companyId || "", target.email || "")) {
      return NextResponse.json({ error: "This is the company's only Super Admin — promote someone else first." }, { status: 409 });
    }
    update.entRole = body.entRole;
    // The surface has to move with the standing, or somebody promoted out of AE keeps an
    // AE's tabs and somebody demoted into it keeps an SDR's.
    update.accessTabs = tabsForEnterpriseRole(body.entRole as EnterpriseRole);
  }
  /**
   * Which SDR an account executive works to.
   *
   * The head of sales decides this and nobody else: an SDR reassigning AEs between
   * themselves and a colleague would be moving other people's books around. reportsTo is
   * also what the SDR's own Team list is built from, so this is the control that decides
   * whose roster somebody appears on.
   *
   * "" detaches them, which leaves the AE reachable by region alone — the same fallback
   * used for anyone invited before this existed.
   */
  if (typeof body.reportsTo === "string") {
    if (!actorCompany && role !== "superadmin") {
      return NextResponse.json({ error: "Only the head of sales can assign account executives" }, { status: 403 });
    }
    if (target.accountType !== "enterprise" || target.entRole !== "ae") {
      return NextResponse.json({ error: "Only an account executive reports to an SDR" }, { status: 400 });
    }
    const to = body.reportsTo.toLowerCase().trim();
    if (to) {
      const sdr = await UserModel.findOne({ email: to })
        .select("companyId entRole accountType")
        .lean<{ companyId?: string; entRole?: string; accountType?: string } | null>();
      if (!sdr || sdr.accountType !== "enterprise" || (sdr.companyId || "") !== (target.companyId || "")) {
        return NextResponse.json({ error: "That SDR is not in this company" }, { status: 400 });
      }
      if (sdr.entRole !== "sdr" && sdr.entRole !== "ent_admin") {
        return NextResponse.json({ error: "An account executive reports to an SDR" }, { status: 400 });
      }
    }
    update.reportsTo = to;
  }

  // Agency role and pod are ours to assign — a company head administers their own people,
  // not their standing on our side of the product.
  if (typeof body.podId === "string" && role === "superadmin") {
    update.podId = body.podId;
    update.podIdOverridden = true;
  }
  if (role === "superadmin" && typeof body.role === "string" && ["superadmin", "admin", "pod", "client"].includes(body.role)) {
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

  const updated = await UserModel.findByIdAndUpdate(id, update, { new: true }).lean<{ email?: string; podId?: string; role?: string; entRole?: string }>();
  if (!updated) return NextResponse.json({ error: "User not found" }, { status: 404 });
  return NextResponse.json({ ok: true, user: { id, email: updated.email || "", podId: updated.podId || "", role: updated.role || "", entRole: updated.entRole || "" } });
}
