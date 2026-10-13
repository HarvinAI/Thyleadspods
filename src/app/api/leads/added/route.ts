import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import AccountLeadLink from "@/lib/models/account-lead-link";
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
    AccountLeadLink.countDocuments({ projectId }),
    AccountLeadLink.find({ projectId })
      .sort({ addedAt: -1, createdAt: -1 })
      .limit(5000)
      .select("name email leadId accountDomain addedAt createdAt")
      .lean<{ name?: string; email?: string; leadId?: string; accountDomain?: string; addedAt?: Date | null; createdAt?: Date | null }[]>(),
  ]);

  const items = rows.map((r) => {
    const when = r.addedAt || r.createdAt || null;
    return {
      primary: r.name || r.email || r.leadId || "",
      secondary: r.email || r.accountDomain || "",
      addedAt: when ? new Date(when).toISOString() : null,
    };
  });

  return NextResponse.json({ count, items });
}
