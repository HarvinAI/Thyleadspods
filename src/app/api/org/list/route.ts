import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import Organization from "@/lib/models/organization";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { ensureOrganization, orgUsedSeats } from "@/lib/org";

export const dynamic = "force-dynamic";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Backfill: every client login should have an Organization.
  const clients = await UserModel.find({ role: "client" }).select("email projectId name").lean<{ email?: string; projectId?: string; name?: string }[]>();
  const projectIds = Array.from(new Set(clients.map((c) => c.projectId).filter((p): p is string => !!p)));
  const projects = await Project.find({ id: { $in: projectIds } }).select("id clientName clientId archived").lean<{ id: string; clientName?: string; clientId?: string; archived?: boolean }[]>();
  const projById = new Map(projects.map((p) => [p.id, p]));

  for (const c of clients) {
    if (!c.projectId) continue;
    const p = projById.get(c.projectId);
    await ensureOrganization({ id: c.projectId, clientName: p?.clientName || c.name, clientId: p?.clientId, adminEmail: c.email }, actor).catch(() => null);
  }

  const orgs = await Organization.find({}).sort({ createdAt: -1 }).lean<Array<{ orgId: string; projectId: string; name: string; adminEmail: string; plan: string; seats: number; createdAt?: Date }>>();

  const rows = await Promise.all(orgs.map(async (o) => {
    const used = await orgUsedSeats(o.orgId);
    const p = projById.get(o.projectId);
    return {
      orgId: o.orgId,
      projectId: o.projectId,
      name: o.name || p?.clientName || "",
      adminEmail: o.adminEmail || "",
      plan: o.plan || "custom",
      seats: o.seats ?? 0,
      used,
      available: Math.max(0, (o.seats ?? 0) - used),
      archived: !!p?.archived,
      createdAt: o.createdAt || null,
    };
  }));

  return NextResponse.json({ organizations: rows });
}
