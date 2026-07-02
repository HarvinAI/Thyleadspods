import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Organization from "@/lib/models/organization";
import Project from "@/lib/models/project";
import AuditLog from "@/lib/models/audit-log";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";

async function staffRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

type UserDoc = {
  email?: string; name?: string; verified?: boolean; status?: string;
  clientAccess?: Record<string, string>; invitedBy?: string; invitedAt?: Date;
  lastLoginAt?: Date; createdAt?: Date; memberTarget?: number;
};

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await staffRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgId = (req.nextUrl.searchParams.get("orgId") || "").trim();
  if (!orgId) return NextResponse.json({ error: "orgId required" }, { status: 400 });

  const org = await Organization.findOne({ orgId }).lean<{ orgId: string; projectId: string; name: string; adminEmail: string; plan: string; seats: number; createdAt?: Date; createdBy?: string }>();
  if (!org) return NextResponse.json({ error: "Organization not found" }, { status: 404 });
  const projectId = org.projectId;

  const [adminDoc, memberDocs, project, auditDocs] = await Promise.all([
    UserModel.findOne({ orgId, role: "client", orgRole: "org_admin" }).select("email name verified status lastLoginAt createdAt").lean<UserDoc>(),
    UserModel.find({ orgId, orgRole: "member" }).sort({ invitedAt: -1, createdAt: -1 }).select("email name verified status clientAccess invitedBy invitedAt lastLoginAt createdAt memberTarget").lean<UserDoc[]>(),
    Project.findOne({ id: projectId }).select("clientName archived createdAt").lean<{ clientName?: string; archived?: boolean; createdAt?: Date }>(),
    AuditLog.find({ orgId }).sort({ at: -1 }).limit(300).lean<Array<{ action: string; actorEmail?: string; targetEmail?: string; meta?: unknown; at?: Date }>>(),
  ]);

  const members = memberDocs.map((d) => ({
    email: d.email || "",
    name: d.name || "",
    status: d.verified ? "active" : "invited",
    access: d.clientAccess?.[projectId] === "write" ? "write" : "read",
    target: Math.max(0, Number(d.memberTarget) || 0),
    invitedBy: d.invitedBy || "",
    invitedAt: d.invitedAt || null,
    lastLoginAt: d.lastLoginAt || null,
    createdAt: d.createdAt || null,
  }));

  const used = members.filter((m) => m.status !== "rejected").length;

  return NextResponse.json({
    org: {
      orgId: org.orgId,
      projectId,
      name: org.name || project?.clientName || "",
      plan: org.plan || "custom",
      seats: org.seats ?? 0,
      used,
      available: Math.max(0, (org.seats ?? 0) - used),
      createdAt: org.createdAt || null,
      createdBy: org.createdBy || "",
      archived: !!project?.archived,
      projectCreatedAt: project?.createdAt || null,
    },
    admin: adminDoc ? {
      email: adminDoc.email || org.adminEmail || "",
      name: adminDoc.name || "",
      status: adminDoc.verified ? "active" : "invited",
      lastLoginAt: adminDoc.lastLoginAt || null,
      createdAt: adminDoc.createdAt || null,
    } : { email: org.adminEmail || "", name: "", status: "invited", lastLoginAt: null, createdAt: null },
    members,
    audit: auditDocs.map((a) => ({
      action: a.action,
      actorEmail: a.actorEmail || "",
      targetEmail: a.targetEmail || "",
      meta: a.meta ?? null,
      at: a.at || null,
    })),
  });
}
