import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";

export const dynamic = "force-dynamic";

/**
 * The people a call can be attributed to.
 *
 * Our own staff, not the calling platform's users — the platform has one seat and no idea
 * who is sitting at it. Clients are excluded: a client login is somebody the agency works
 * for, never somebody who made an outbound call on its behalf.
 */
export async function GET() {
  await connectDB();
  const users = await UserModel.find({ role: { $in: ["superadmin", "admin", "pod"] } })
    .select("name email role")
    .sort({ name: 1 })
    .lean<Array<{ name?: string; email?: string; role?: string }>>();

  return NextResponse.json({
    members: users
      .filter((u) => u.email)
      .map((u) => ({
        email: (u.email || "").toLowerCase(),
        name: u.name || (u.email || "").split("@")[0],
        role: u.role || "",
      })),
  });
}
