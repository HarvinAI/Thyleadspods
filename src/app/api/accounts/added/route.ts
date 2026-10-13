import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { isDemoProject } from "@/lib/thyleads/demo-data";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin" && role !== "pod") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  if (isDemoProject(projectId)) {
    return NextResponse.json({ count: 0, items: [] });
  }

  await connectDB();
  const [count, rows] = await Promise.all([
    ProjectAccount.countDocuments({ projectId }),
    ProjectAccount.find({ projectId })
      .sort({ createdAt: -1 })
      .limit(3000)
      .select("company domain createdAt")
      .lean<{ company?: string; domain?: string; createdAt?: Date | null }[]>(),
  ]);

  const items = rows.map((r) => ({
    primary: r.company || r.domain || "",
    secondary: r.company && r.domain ? r.domain : "",
    addedAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
  }));

  return NextResponse.json({ count, items });
}
