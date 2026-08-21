import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import ExecutionAudit from "@/lib/models/execution-audit";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { purgeProject } from "@/lib/purge-project";
import { activeImpersonation } from "@/lib/tenancy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Remove an enterprise company and everything under it.
 *
 * Its own route rather than DELETE on /companies, which already means "leave the
 * workspace I am inside" — one of those is a navigation and the other destroys a
 * customer's account, and they should not be a parameter apart.
 *
 * Superadmin only, not platform-admin: entering a company to help is a different level of
 * trust from ending it. The company's name has to be typed back, because there is no undo
 * and a company id in a URL is not a decision.
 *
 * GET reports what would go; POST does it.
 */

async function superadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role accountType").lean<{ role?: string; accountType?: string } | null>();
  // An enterprise account must never reach this, whatever role it carries.
  return u?.accountType !== "enterprise" && u?.role === "superadmin";
}

async function summarise(companyId: string) {
  await connectDB();
  const company = await EnterpriseCompany.findOne({ companyId })
    .lean<{ companyId: string; name: string; domain?: string } | null>();
  if (!company) return null;
  const [members, projects] = await Promise.all([
    UserModel.find({ companyId }).select("email name accountType").lean<Array<{ email?: string; name?: string; accountType?: string }>>(),
    Project.find({ companyId }).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
  ]);
  return { company, members, projects };
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const companyId = (req.nextUrl.searchParams.get("companyId") || "").trim();
  if (!(await superadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });

  const found = await summarise(companyId);
  if (!found) return NextResponse.json({ error: "Company not found" }, { status: 404 });
  return NextResponse.json({
    ok: true,
    name: found.company.name,
    domain: found.company.domain || "",
    members: found.members.length,
    projects: found.projects.length,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const companyId = String(body.companyId || "").trim();
  const confirmName = String(body.confirmName || "").trim();

  if (!(await superadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!companyId) return NextResponse.json({ error: "companyId required" }, { status: 400 });

  const found = await summarise(companyId);
  if (!found) return NextResponse.json({ error: "Company not found" }, { status: 404 });

  if (confirmName.toLowerCase() !== (found.company.name || "").trim().toLowerCase()) {
    return NextResponse.json({
      error: `Type the company name exactly ("${found.company.name}") to confirm.`,
      needsConfirmName: true,
      name: found.company.name,
    }, { status: 409 });
  }

  // Deleting the workspace you are standing inside would leave the session pointed at
  // something that no longer exists.
  const acting = await activeImpersonation(actor).catch(() => null);
  if (acting?.companyId === companyId) {
    return NextResponse.json({ error: "Exit this workspace before deleting it." }, { status: 409 });
  }

  // Each SDR project takes its accounts, leads, campaigns, meetings and threads with it.
  let purged = 0;
  for (const p of found.projects) {
    await purgeProject(p.id, actor).catch(() => null);
    purged += 1;
  }

  const memberEmails = found.members.map((m) => (m.email || "").toLowerCase()).filter(Boolean);
  // Only the company's own accounts. A stray portal login that ended up carrying this
  // companyId belongs to the agency's data and is left alone.
  await UserModel.deleteMany({ companyId, accountType: "enterprise" });
  await Project.deleteMany({ companyId });
  await EnterpriseCompany.deleteOne({ companyId });

  await ExecutionAudit.create({
    harvinId: companyId, projectId: "", actorEmail: actor,
    action: "deleteCompany", provider: "harvin", outcome: "verified",
    // The audit schema has no free-form field, so what was removed goes in the note.
    error: `${found.company.name} — ${memberEmails.length} member(s), ${purged} project(s)`,
  }).catch(() => undefined);

  return NextResponse.json({
    ok: true,
    deleted: found.company.name,
    members: memberEmails.length,
    projects: purged,
  });
}
