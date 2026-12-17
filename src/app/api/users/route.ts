import { NextRequest, NextResponse } from "next/server";
import { tabsForEnterpriseRole, type EnterpriseRole } from "@/lib/enterprise/enterprise";
import Project from "@/lib/models/project";
import { purgeProject } from "@/lib/purge-project";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { memberFootprint, handOverMember } from "@/lib/member-handover";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { REMOVED_SEED_EMAILS, getSeedUser } from "@/lib/thyleads/seed-users";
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
  if (u.accountType === "enterprise") return u.entRole === "ent_admin" ? "admin" : "pod";
  return u.role || "";
}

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
  const a = String(me.region || "").trim().toLowerCase();
  const b = String(target.region || "").trim().toLowerCase();
  return a && a === b ? me.companyId || "" : "";
}

async function entAdminCompany(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  const u = await UserModel.findOne({ email: e })
    .select("accountType entRole companyId")
    .lean<{ accountType?: string; entRole?: string; companyId?: string } | null>();
  if (!u || u.accountType !== "enterprise" || u.entRole !== "ent_admin") return "";
  return u.companyId || "";
}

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
  const [role, tenancy, me] = await Promise.all([
    actorRole(actor),
    tenancyOf(actor),
    UserModel.findOne({ email: (actor || "").toLowerCase().trim() })
      .select("accountType entRole region email")
      .lean<{ accountType?: string; entRole?: string; region?: string; email?: string } | null>(),
  ]);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const scope = tenancy.kind === "agency"
    ? await agencyPeopleFilter()
    : { ...companyScope(tenancy), accountType: "enterprise" };

  if (me?.accountType === "enterprise" && me.entRole === "ae") {
    Object.assign(scope, { email: me.email });
  }
  const isSdrActor = me?.accountType === "enterprise" && me.entRole === "sdr";
  if (isSdrActor) {
    const mine: Record<string, unknown>[] = [{ reportsTo: me!.email }];
    const region = String(me!.region || "").trim();
    if (region) {
      mine.push({ region: new RegExp(`^\\s*${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") });
    }
    Object.assign(scope, { entRole: "ae", $or: mine });
  }
  const [docs, tombDocs] = await Promise.all([
    UserModel.find(scope).sort({ createdAt: -1 }).lean(),
    tenancy.kind === "agency" ? DeletedSeedEmail.find({}).select("email").lean<{ email?: string }[]>() : Promise.resolve([] as { email?: string }[]),
  ]);
  const tombSet = new Set(tombDocs.map((d) => (d.email || "").toLowerCase()));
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
      reportsToAes?: string[];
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
      accountType: x.accountType || "agency",
      entRole: x.entRole || "",
      reportsTo: x.reportsTo || "",
      reportsToAes: Array.isArray(x.reportsToAes) ? x.reportsToAes : [],
      region: x.region || "",
    };
  });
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
  const actorCompany = (await entAdminCompany(actor)) || (await sdrOwnsAe(actor, target));
  if (role !== "superadmin" && !actorCompany) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const targetEmail = (target.email || "").toLowerCase();
  if (targetEmail === SUPERADMIN_EMAIL) {
    return NextResponse.json({ error: "Cannot delete the primary superadmin account" }, { status: 403 });
  }

  if (role !== "superadmin") {
    if (target.accountType !== "enterprise" || (target.companyId || "") !== actorCompany) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (targetEmail === actor.toLowerCase()) {
      return NextResponse.json({ error: "You can't remove your own account." }, { status: 409 });
    }
  }
  if (target.accountType === "enterprise" && target.entRole === "ent_admin"
      && await isLastCompanyAdmin(target.companyId || "", targetEmail)) {
    return NextResponse.json({ error: "This is the company's only Super Admin — promote someone else first." }, { status: 409 });
  }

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

  let handedOver: Record<string, number> | null = null;
  if (target.role !== "client") {
    const transferTo = (req.nextUrl.searchParams.get("transferTo") || "").trim();
    const from = { email: targetEmail, name: target.name || "" };
    if (!transferTo) {
      const footprint = await memberFootprint(from);
      if (footprint.total > 0) {
        return NextResponse.json({
          error: "Hand this member's work to someone before deleting them.",
          needsHandover: true,
          footprint,
        }, { status: 409 });
      }
    } else {
      const recipient = await UserModel.findById(transferTo)
        .select("email name role status accountType companyId")
        .lean<{ email?: string; name?: string; role?: string; status?: string; accountType?: string; companyId?: string } | null>()
        .catch(() => null);
      if (!recipient || transferTo === id || (recipient.email || "").toLowerCase() === targetEmail) {
        return NextResponse.json({ error: "Choose someone else to hand over to." }, { status: 400 });
      }
      if (recipient.role === "client" || recipient.status === "rejected" || recipient.status === "pending") {
        return NextResponse.json({ error: "That person can't take over this work." }, { status: 400 });
      }
      const sideOf = (u: { accountType?: string; companyId?: string }) => `${u.accountType === "enterprise" ? "enterprise" : "agency"}:${u.accountType === "enterprise" ? u.companyId || "" : ""}`;
      if (sideOf(recipient) !== sideOf(target)) {
        return NextResponse.json({ error: "Work can only be handed to someone in the same workspace." }, { status: 400 });
      }
      handedOver = await handOverMember(
        from,
        { email: (recipient.email || "").toLowerCase(), name: recipient.name || recipient.email || "" },
        { reassignMeetings: req.nextUrl.searchParams.get("keepMeetings") !== "1" },
      );
    }
  }

  if (targetEmail) {
    await DeletedSeedEmail.updateOne(
      { email: targetEmail },
      { $set: { email: targetEmail, deletedAt: new Date(), deletedBy: actor.toLowerCase() } },
      { upsert: true },
    );
  }

  await UserModel.findByIdAndDelete(id);

  return NextResponse.json({ ok: true, deletedEmail: target.email || "", purged, handedOver });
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
  if (role !== "superadmin") {
    if (target.accountType !== "enterprise" || (target.companyId || "") !== actorCompany) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const update: Record<string, unknown> = {};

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
    update.accessTabs = tabsForEnterpriseRole(body.entRole as EnterpriseRole);
  }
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

  if (typeof body.region === "string") {
    if (!actorCompany && role !== "superadmin") {
      return NextResponse.json({ error: "Only the head of sales can change territories" }, { status: 403 });
    }
    if (target.accountType !== "enterprise") return NextResponse.json({ error: "Territories are for team members" }, { status: 400 });
    update.region = body.region.trim().slice(0, 60);
  }

  if (Array.isArray(body.reportsToAes)) {
    if (!actorCompany && role !== "superadmin") {
      return NextResponse.json({ error: "Only the head of sales can choose which AEs an SDR reports to" }, { status: 403 });
    }
    if (target.accountType !== "enterprise" || target.entRole !== "sdr") {
      return NextResponse.json({ error: "Only an SDR reports to account executives" }, { status: 400 });
    }
    const wanted = Array.from(new Set((body.reportsToAes as unknown[]).map((e) => String(e || "").toLowerCase().trim()).filter(Boolean)));
    if (wanted.length === 0) {
      return NextResponse.json({ error: "Every SDR needs at least one account executive to report to" }, { status: 400 });
    }
    const aes = await UserModel.find({ email: { $in: wanted }, companyId: target.companyId || "", accountType: "enterprise", entRole: "ae" })
      .select("email").lean<Array<{ email: string }>>();
    if (aes.length !== wanted.length) {
      return NextResponse.json({ error: "Pick account executives from this company" }, { status: 400 });
    }
    update.reportsToAes = wanted;
  }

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
