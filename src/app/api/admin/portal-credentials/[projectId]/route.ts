import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import PortalCredentialSend from "@/lib/models/portal-credential-send";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const purgeUser = req.nextUrl.searchParams.get("purgeUser") === "1";

  await connectDB();
  let role = actor === SUPERADMIN_EMAIL ? "superadmin" : "";
  if (!role) {
    const u = await UserModel.findOne({ email: actor }).select("role").lean<{ role?: string }>();
    role = u?.role || "";
  }
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }
  await PortalCredentialSend.deleteMany({ projectId });
  await Project.updateOne({ id: projectId }, {
    $unset: {
      portalCredentialsSentAt: "",
      portalCredentialsSentTo: "",
      portalCredentialsSentBy: "",
    },
  });
  let userRemoved = false;
  if (purgeUser) {
    const res = await UserModel.deleteMany({ projectId, role: "client" });
    userRemoved = (res.deletedCount || 0) > 0;
  }

  return NextResponse.json({ ok: true, userRemoved });
}
