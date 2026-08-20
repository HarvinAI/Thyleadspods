import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

/**
 * Mark the client portal logins that were auto-provisioned onto enterprise SDR projects.
 *
 * Every project that looks like a client's gets a portal login, and an enterprise
 * company's SDR rows look exactly like that — so ABC Technologies' four SDRs each ended up
 * with a second @thyleads.com account carrying no companyId. Reading as agency clients,
 * they appeared on our own Members page.
 *
 * The provisioning guard in ensureClientPortalUser stops new ones. This stamps the ones
 * already written so every tenancy filter recognises them, rather than deleting accounts a
 * client might conceivably have been given. They stay out of the company's seat count,
 * which only counts accountType "enterprise".
 *
 * GET reports what it would do; POST does it.
 */

async function superadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u?.role === "superadmin";
}

type Stray = { email: string; name: string; role: string; projectId: string; companyId: string };

async function findStrays(): Promise<Stray[]> {
  await connectDB();
  const entProjects = await Project.find({ companyId: { $nin: [null, ""] } })
    .select("id companyId").lean<Array<{ id: string; companyId?: string }>>();
  if (entProjects.length === 0) return [];
  const byProject = new Map(entProjects.map((p) => [p.id, p.companyId || ""]));

  const users = await UserModel.find({
    projectId: { $in: Array.from(byProject.keys()) },
    $or: [{ companyId: "" }, { companyId: { $exists: false } }, { companyId: null }],
  }).select("email name role projectId").lean<Array<{ email?: string; name?: string; role?: string; projectId?: string }>>();

  return users.map((u) => ({
    email: (u.email || "").toLowerCase(),
    name: u.name || "",
    role: u.role || "",
    projectId: u.projectId || "",
    companyId: byProject.get(u.projectId || "") || "",
  }));
}

export async function GET(req: NextRequest) {
  if (!(await superadmin(req.nextUrl.searchParams.get("actor") || ""))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const strays = await findStrays();
  return NextResponse.json({ ok: true, wouldRepair: strays.length, strays });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!(await superadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const strays = await findStrays();
  let repaired = 0;
  for (const s of strays) {
    if (!s.companyId || !s.email) continue;
    await UserModel.updateOne({ email: s.email }, { $set: { companyId: s.companyId } });
    repaired += 1;
  }
  return NextResponse.json({ ok: true, repaired, strays });
}
