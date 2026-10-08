import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import ExecutionAudit from "@/lib/models/execution-audit";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { activeImpersonation } from "@/lib/tenancy";

export const dynamic = "force-dynamic";


const SWITCH_MINUTES = 120;

async function platformAdmin(email: string): Promise<{ email: string; role: string } | null> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return null;
  if (e === SUPERADMIN_EMAIL) return { email: e, role: "superadmin" };
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u && (u.role === "superadmin" || u.role === "admin") ? { email: e, role: u.role } : null;
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await platformAdmin(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();

  const companies = await EnterpriseCompany.find({}).sort({ createdAt: -1 }).lean<Array<{
    companyId: string; name: string; domain?: string; logoUrl?: string; ownerEmail?: string;
    seats?: number; createdAt?: Date;
  }>>();

  const rows = await Promise.all(companies.map(async (c) => {
    const [members, projects, admin] = await Promise.all([
      UserModel.countDocuments({ companyId: c.companyId, accountType: "enterprise" }),
      Project.countDocuments({ companyId: c.companyId }),
      UserModel.findOne({ companyId: c.companyId, entRole: "ent_admin" })
        .select("name email lastLoginAt").lean<{ name?: string; email?: string; lastLoginAt?: Date } | null>(),
    ]);
    return {
      companyId: c.companyId,
      name: c.name,
      domain: c.domain || "",
      logoUrl: c.logoUrl || "",
      seats: c.seats ?? 0,
      members,
      projects,
      admin: admin ? { name: admin.name || "", email: admin.email || "" } : null,
      lastLoginAt: admin?.lastLoginAt ? new Date(admin.lastLoginAt).toISOString() : null,
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : null,
    };
  }));

  return NextResponse.json({ ok: true, companies: rows, acting: await activeImpersonation(actor) });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const admin = await platformAdmin(actor);
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const companyId = String(body.companyId || "").trim();
  await connectDB();
  const company = await EnterpriseCompany.findOne({ companyId }).lean<{ companyId: string; name: string } | null>();
  if (!company) return NextResponse.json({ error: "No such company" }, { status: 404 });

  const role = body.role === "sdr" ? "sdr" : body.role === "ae" ? "ae" : "ent_admin";
  let as = "";
  if (role === "sdr" || role === "ae") {
    const wanted = String(body.asEmail || "").toLowerCase().trim();
    const member = await UserModel.findOne({
      companyId, accountType: "enterprise", entRole: role, ...(wanted ? { email: wanted } : {}),
    }).sort({ createdAt: 1 }).select("email").lean<{ email?: string } | null>();
    const label = role === "sdr" ? "SDR" : "AE";
    if (!member?.email) return NextResponse.json({ error: wanted ? `That ${label} is not in this company` : `This company has no ${label}s yet` }, { status: 404 });
    as = member.email;
  }

  const until = new Date(Date.now() + SWITCH_MINUTES * 60_000);
  await UserModel.updateOne({ email: actor }, {
    $set: { impersonatingCompanyId: companyId, impersonatingUntil: until, impersonatingRole: role, impersonatingAs: as },
  });

  await ExecutionAudit.create({
    harvinId: companyId, projectId: "", actorEmail: actor,
    action: "enterWorkspace", provider: "harvin", outcome: "verified",
    providerResponse: { companyId, companyName: company.name, until: until.toISOString() },
  }).catch(() => undefined);

  return NextResponse.json({
    ok: true,
    acting: { companyId, name: company.name, until: until.toISOString(), role, as },
    expiresInMinutes: SWITCH_MINUTES,
  });
}

export async function DELETE(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await platformAdmin(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await connectDB();
  const was = await activeImpersonation(actor);
  await UserModel.updateOne({ email: actor }, {
    $set: { impersonatingCompanyId: "", impersonatingUntil: null, impersonatingRole: "", impersonatingAs: "" },
  });
  if (was) {
    await ExecutionAudit.create({
      harvinId: was.companyId, projectId: "", actorEmail: actor,
      action: "leaveWorkspace", provider: "harvin", outcome: "verified",
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true, left: was?.companyId || null });
}
