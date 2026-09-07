import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";

export const dynamic = "force-dynamic";

/**
 * The people inside one enterprise company.
 *
 * This is where an enterprise's users are looked at — not the Members page, which is the
 * agency's own staff and clients. Keeping the two apart is the whole point of the split:
 * a company's team is that company's business, and it is reached by opening the company.
 */

async function platformAdmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role accountType").lean<{ role?: string; accountType?: string } | null>();
  // A platform admin only — an enterprise user must never enumerate another tenant, or
  // their own team through an admin endpoint.
  return u?.accountType !== "enterprise" && (u?.role === "superadmin" || u?.role === "admin");
}

/** What each company role is called wherever a person is shown. */
const ENT_ROLE_LABEL: Record<string, string> = {
  ent_admin: "Head of SDR",
  sdr: "SDR",
  ae: "Account Executive",
};

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const companyId = (req.nextUrl.searchParams.get("companyId") || "").trim();
  if (!(await platformAdmin(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });

  await connectDB();
  const company = await EnterpriseCompany.findOne({ companyId })
    .lean<{ companyId: string; name: string; domain?: string; logoUrl?: string; ownerEmail?: string; seats?: number; plan?: string; createdAt?: Date } | null>();
  if (!company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

  const [members, projects] = await Promise.all([
    UserModel.find({ companyId, accountType: "enterprise", status: { $ne: "rejected" } })
      .select("name email entRole region monthlyTarget weeklyTarget verified status lastLoginAt createdAt twoFactorEnabled")
      .sort({ entRole: 1, name: 1 })
      .lean<Array<{
        name?: string; email?: string; entRole?: string; region?: string;
        monthlyTarget?: number; weeklyTarget?: number; verified?: boolean; status?: string;
        lastLoginAt?: Date; createdAt?: Date;
      }>>(),
    Project.find({ companyId }).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
  ]);

  const seats = company.seats ?? 0;
  return NextResponse.json({
    ok: true,
    company: {
      companyId: company.companyId,
      name: company.name,
      domain: company.domain || "",
      logoUrl: company.logoUrl || "",
      ownerEmail: company.ownerEmail || "",
      plan: company.plan || "enterprise",
      seats,
      used: members.length,
      available: Math.max(0, seats - members.length),
      createdAt: company.createdAt ? new Date(company.createdAt).toISOString() : null,
    },
    members: members.map((m) => ({
      name: m.name || "",
      email: (m.email || "").toLowerCase(),
      // What this person does in the company. The ternary here knew about two roles when
      // there are three, so every account executive was reported as a "Member".
      role: ENT_ROLE_LABEL[m.entRole || "sdr"] || "SDR",
      entRole: m.entRole || "sdr",
      region: m.region || "",
      monthlyTarget: Number(m.monthlyTarget) || 0,
      weeklyTarget: Number(m.weeklyTarget) || 0,
      // An invited member who has not set a password yet is a seat that is spoken for but
      // not in use, and reads very differently from an active one.
      pending: !m.verified,
      status: m.status || "approved",
      lastLoginAt: m.lastLoginAt ? new Date(m.lastLoginAt).toISOString() : null,
    })),
    projects: projects.map((p) => ({ id: p.id, name: p.clientName || p.id })),
  });
}

async function superadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role accountType").lean<{ role?: string; accountType?: string } | null>();
  return u?.accountType !== "enterprise" && u?.role === "superadmin";
}

/**
 * Change a company member's standing, or remove them.
 *
 * Reading a company's team is enough for a platform admin; changing it is not. Promoting
 * somebody to Super Admin hands them the whole company, and removing somebody takes away
 * a login the customer is paying a seat for — both are the superadmin's call.
 *
 * Removing a person deletes their login, NOT their workspace. Their meetings, leads and
 * campaigns are the company's record of work that happened, and losing that because
 * somebody left the team would be destroying the customer's data to tidy up a list. The
 * workspace stays and shows as a roster row with no login against it.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const companyId = String(body.companyId || "").trim();
  const email = String(body.email || "").toLowerCase().trim();
  const action = String(body.action || "").trim();

  if (!(await superadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!companyId || !email) return NextResponse.json({ error: "companyId and email required" }, { status: 400 });
  if (email === SUPERADMIN_EMAIL) return NextResponse.json({ error: "Cannot modify the primary superadmin account" }, { status: 403 });

  await connectDB();
  // Scoped to the company in the request, so an email from another tenant cannot be
  // reached by passing the wrong pair.
  const target = await UserModel.findOne({ email, companyId, accountType: "enterprise" })
    .select("email name entRole").lean<{ email?: string; name?: string; entRole?: string } | null>();
  if (!target) return NextResponse.json({ error: "This person is not a member of that company" }, { status: 404 });

  if (action === "role") {
    const entRole = String(body.entRole || "").trim();
    // "ae" belongs here. Leaving it out meant the drawer could not save an account
    // executive at all — and because the picker had no matching option either, every AE
    // was displayed as whatever sat first in the list.
    if (!["ent_admin", "sdr", "ae"].includes(entRole)) return NextResponse.json({ error: "Unknown role" }, { status: 400 });
    // A company with no admin has nobody who can invite, retarget or remove anyone — it
    // would need one of us to fix it from the outside.
    if (target.entRole === "ent_admin" && entRole !== "ent_admin") {
      const otherAdmins = await UserModel.countDocuments({
        companyId, accountType: "enterprise", entRole: "ent_admin", email: { $ne: email },
      });
      if (otherAdmins === 0) {
        return NextResponse.json({ error: "This is the company's only Super Admin — promote someone else first." }, { status: 409 });
      }
    }
    await UserModel.updateOne({ email, companyId }, { $set: { entRole } });
    return NextResponse.json({ ok: true, email, entRole });
  }

  if (action === "delete") {
    const otherMembers = await UserModel.countDocuments({ companyId, accountType: "enterprise", email: { $ne: email } });
    if (otherMembers === 0) {
      return NextResponse.json({
        error: "This is the company's last member — delete the company itself instead.",
      }, { status: 409 });
    }
    if (target.entRole === "ent_admin") {
      const otherAdmins = await UserModel.countDocuments({
        companyId, accountType: "enterprise", entRole: "ent_admin", email: { $ne: email },
      });
      if (otherAdmins === 0) {
        return NextResponse.json({ error: "This is the company's only Super Admin — promote someone else first." }, { status: 409 });
      }
    }
    // Blacklisted so the auto-provisioner does not put the account straight back.
    await DeletedSeedEmail.updateOne(
      { email },
      { $set: { email, deletedAt: new Date(), deletedBy: actor } },
      { upsert: true },
    );
    await UserModel.deleteOne({ email, companyId, accountType: "enterprise" });
    return NextResponse.json({ ok: true, deletedEmail: email });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
