import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Organization from "@/lib/models/organization";
import { resolveOrgForActor } from "@/lib/agencies/org";

export const dynamic = "force-dynamic";

type MemberDoc = {
  email?: string;
  name?: string;
  verified?: boolean;
  status?: string;
  clientAccess?: Record<string, string>;
  invitedBy?: string;
  invitedAt?: Date;
  lastLoginAt?: Date;
  createdAt?: Date;
};

export async function GET(req: NextRequest) {
  await connectDB();
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const orgIdParam = req.nextUrl.searchParams.get("orgId") || undefined;
  const ctx = await resolveOrgForActor(actor, orgIdParam);
  if (!ctx) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const org = await Organization.findOne({ orgId: ctx.orgId }).lean<{ orgId: string; projectId: string; name: string; plan: string; seats: number }>();
  const seats = org?.seats ?? 0;

  const docs = await UserModel.find({ orgId: ctx.orgId, orgRole: "member" }).sort({ invitedAt: -1, createdAt: -1 }).lean<MemberDoc[]>();
  const members = docs.map((d) => ({
    email: d.email || "",
    name: d.name || "",
    status: d.verified ? "active" : "invited",
    access: (d.clientAccess?.[ctx.projectId] === "write") ? "write" : "read",
    invitedBy: d.invitedBy || "",
    invitedAt: d.invitedAt || null,
    lastLoginAt: d.lastLoginAt || null,
    createdAt: d.createdAt || null,
  }));

  const used = members.filter((m) => (m.status ? m.status !== "rejected" : true)).length;

  return NextResponse.json({
    org: {
      orgId: ctx.orgId,
      projectId: ctx.projectId,
      name: org?.name || "",
      plan: org?.plan || "custom",
      seats,
      used,
      available: Math.max(0, seats - used),
      isStaff: ctx.isStaff,
    },
    members,
  });
}
