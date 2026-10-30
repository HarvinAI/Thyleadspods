import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { tenancyOf } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 401 });
  await connectDB();
  const tenant = await tenancyOf(actor);
  const users = tenant.kind === "enterprise"
    ? await UserModel.find({ companyId: tenant.companyId, accountType: "enterprise" })
      .select("name email role entRole")
      .sort({ name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string; entRole?: string }>>()
    : await UserModel.find({ role: { $in: ["superadmin", "admin", "pod"] }, accountType: { $ne: "enterprise" } })
      .select("name email role")
      .sort({ name: 1 })
      .lean<Array<{ name?: string; email?: string; role?: string; entRole?: string }>>();
  const me = await UserModel.findOne({ email: actor }).select("_id").lean();
  if (!me) return NextResponse.json({ error: "Unknown account." }, { status: 403 });

  return NextResponse.json({
    members: users
      .filter((u) => u.email)
      .map((u) => ({
        email: (u.email || "").toLowerCase(),
        name: u.name || (u.email || "").split("@")[0],
        role: u.entRole || u.role || "",
      })),
  });
}
