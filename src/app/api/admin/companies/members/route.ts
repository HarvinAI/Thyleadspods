import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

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
      // Standing, in the product's own vocabulary — not a job title.
      role: m.entRole === "ent_admin" ? "Super Admin" : "Member",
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
